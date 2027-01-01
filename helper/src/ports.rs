//! Ports in use, for the launcher: which process listens on which TCP port, and stopping it.
//!
//! `windland launcher ports`           -> { ok, ports: [{ port, pid, process, address }] }
//! `windland launcher kill <pid> <port>` -> stops the process, if it still listens on that port
//!
//! Made for a dev server that hangs on to its port (Next, Vite, Bun). The pid is checked again
//! right before the kill, so a pid that Windows reused for another program is left alone, and
//! Windows' own processes are never stopped.

use serde::Serialize;

use crate::output;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Listener {
    pub port: u16,
    pub pid: u32,
    pub process: String,
    pub address: String,
}

/// Windows processes that must keep running, whatever port they hold.
/// Windland's own parts are here too: stopping them from the launcher would only break it.
const PROTECTED: [&str; 15] = [
    "system", "svchost.exe", "lsass.exe", "wininit.exe", "services.exe", "csrss.exe", "smss.exe", "winlogon.exe",
    "spoolsv.exe", "explorer.exe", "dwm.exe", "msmpeng.exe", "zebar.exe", "glazewm.exe", "windland.exe",
];

// ---------------------------------------------------------------------------------------------
// Pure parts (tested)

/// The tables keep the port in network byte order in the low 16 bits.
pub fn port_from_table(value: u32) -> u16 {
    u16::from_be(value as u16)
}

/// IPv4 address from the table (network order in memory).
pub fn ipv4(value: u32) -> String {
    let [a, b, c, d] = value.to_le_bytes();
    format!("{a}.{b}.{c}.{d}")
}

pub fn is_protected(process: &str, pid: u32) -> bool {
    pid <= 4 || PROTECTED.contains(&process.to_lowercase().as_str())
}

/// Who can open a port.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Reach {
    /// Other devices on the network too, if Windows Firewall lets them.
    Network,
    /// The server takes connections from this PC only (127.0.0.1 or ::1).
    ThisPc,
    /// Nothing listens on it.
    Nobody,
}

pub fn reach(listeners: &[Listener], port: u16) -> Reach {
    let on_port: Vec<_> = listeners.iter().filter(|listener| listener.port == port).collect();
    let is_loopback = |address: &str| address.parse::<std::net::IpAddr>().is_ok_and(|ip| ip.is_loopback());
    if on_port.is_empty() {
        Reach::Nobody
    } else if on_port.iter().all(|listener| is_loopback(&listener.address)) {
        Reach::ThisPc
    } else {
        Reach::Network
    }
}

/// One row per port and process (a server often listens on IPv4 and IPv6), by port.
pub fn tidy(mut list: Vec<Listener>) -> Vec<Listener> {
    list.sort_by(|a, b| a.port.cmp(&b.port).then(a.pid.cmp(&b.pid)).then(a.address.cmp(&b.address)));
    list.dedup_by(|b, a| a.port == b.port && a.pid == b.pid);
    list
}

// ---------------------------------------------------------------------------------------------
// I/O

pub fn print() {
    println!("{}", serde_json::json!({ "ok": true, "ports": listeners() }));
}

/// Ports in use, one row per port and process, without Windows' own processes. A process whose
/// name cannot be read runs as another user or as a service: it could not be stopped from here
/// anyway, so it is left out.
pub fn listeners() -> Vec<Listener> {
    tidy(table::listeners())
        .into_iter()
        .filter(|l| !is_protected(&l.process, l.pid) && !l.process.starts_with("pid "))
        .collect()
}

/// `reach` for the port as it is now.
pub fn reach_now(port: u16) -> Reach {
    reach(&table::listeners(), port)
}

/// Who listens on this port, whoever it is. The name is "pid 123" when that process is gone: a port
/// outlives its process while a program it started still holds it.
pub fn owner(port: u16) -> Option<Listener> {
    table::listeners().into_iter().find(|listener| listener.port == port)
}

pub fn kill(pid: &str, port: &str) {
    let (Ok(pid), Ok(port)) = (pid.parse::<u32>(), port.parse::<u16>()) else { return output::print_error("bad pid or port") };
    let Some(listener) = table::listeners().into_iter().find(|l| l.pid == pid && l.port == port) else {
        return output::print_error("that process no longer listens on this port");
    };
    if is_protected(&listener.process, pid) {
        return output::print_error("a Windows process, not stopped");
    }
    if table::terminate(pid) {
        println!("{}", serde_json::json!({ "ok": true, "process": listener.process, "port": port }));
    } else {
        output::print_error("could not stop the process (it may run as administrator)");
    }
}

/// Stops a process (used by `launcher killapp` too). False when Windows refused.
pub fn terminate(pid: u32) -> bool {
    table::terminate(pid)
}

mod table {
    use std::ffi::c_void;

    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::NetworkManagement::IpHelper::{
        GetExtendedTcpTable, MIB_TCP6ROW_OWNER_PID, MIB_TCPROW_OWNER_PID, TCP_TABLE_OWNER_PID_LISTENER,
    };
    use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_TERMINATE, TerminateProcess};

    use super::{Listener, ipv4, port_from_table};

    const AF_INET: u32 = 2;
    const AF_INET6: u32 = 23;

    /// The raw table for one address family: a u32 count, then the rows.
    fn raw(family: u32) -> Option<Vec<u8>> {
        let mut size = 0u32;
        // SAFETY: first call only asks for the size; the second fills a buffer of that size
        // (u64 words, so the rows are aligned).
        unsafe {
            GetExtendedTcpTable(std::ptr::null_mut(), &mut size, 0, family, TCP_TABLE_OWNER_PID_LISTENER, 0);
            let mut buffer = vec![0u64; (size as usize).div_ceil(8) + 1];
            let status = GetExtendedTcpTable(buffer.as_mut_ptr().cast::<c_void>(), &mut size, 0, family, TCP_TABLE_OWNER_PID_LISTENER, 0);
            if status != 0 {
                return None;
            }
            let bytes = std::slice::from_raw_parts(buffer.as_ptr().cast::<u8>(), size as usize).to_vec();
            Some(bytes)
        }
    }

    fn rows<T: Copy>(bytes: &[u8]) -> Vec<T> {
        if bytes.len() < 4 {
            return Vec::new();
        }
        let count = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) as usize;
        // The rows start after the count, aligned to the row type.
        let start = size_of::<u32>().next_multiple_of(align_of::<T>());
        (0..count)
            .filter_map(|i| {
                let at = start + i * size_of::<T>();
                let slice = bytes.get(at..at + size_of::<T>())?;
                // SAFETY: the slice is exactly one row; read_unaligned copes with any alignment.
                Some(unsafe { std::ptr::read_unaligned(slice.as_ptr().cast::<T>()) })
            })
            .collect()
    }

    fn process(pid: u32) -> String {
        crate::volume::process_name(pid)
            .and_then(|path| path.rsplit(['\\', '/']).next().map(str::to_string))
            .unwrap_or_else(|| if pid == 4 { "System".into() } else { format!("pid {pid}") })
    }

    pub fn listeners() -> Vec<Listener> {
        let mut list = Vec::new();
        if let Some(bytes) = raw(AF_INET) {
            for row in rows::<MIB_TCPROW_OWNER_PID>(&bytes) {
                list.push(Listener { port: port_from_table(row.dwLocalPort), pid: row.dwOwningPid, process: process(row.dwOwningPid), address: ipv4(row.dwLocalAddr) });
            }
        }
        if let Some(bytes) = raw(AF_INET6) {
            for row in rows::<MIB_TCP6ROW_OWNER_PID>(&bytes) {
                let address = std::net::Ipv6Addr::from(row.ucLocalAddr).to_string();
                list.push(Listener { port: port_from_table(row.dwLocalPort), pid: row.dwOwningPid, process: process(row.dwOwningPid), address });
            }
        }
        list
    }

    pub fn terminate(pid: u32) -> bool {
        // SAFETY: the handle is closed again; a failed open returns null.
        unsafe {
            let handle = OpenProcess(PROCESS_TERMINATE, 0, pid);
            if handle.is_null() {
                return false;
            }
            let ok = TerminateProcess(handle, 1) != 0;
            CloseHandle(handle);
            ok
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_ports_and_addresses_from_the_table() {
        // Port 3000 = 0x0BB8, stored big-endian in the low 16 bits.
        assert_eq!(port_from_table(0xB80B), 3000);
        assert_eq!(ipv4(u32::from_le_bytes([127, 0, 0, 1])), "127.0.0.1");
    }

    #[test]
    fn finds_who_listens() {
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let found = owner(server.local_addr().unwrap().port()).unwrap();
        assert_eq!(found.pid, std::process::id());
    }

    #[test]
    fn windows_processes_are_protected() {
        assert!(is_protected("svchost.exe", 1200));
        assert!(is_protected("anything", 4));
        assert!(!is_protected("node.exe", 9000));
    }

    #[test]
    fn one_row_per_port_and_process() {
        let row = |port, pid, address: &str| Listener { port, pid, process: "node.exe".into(), address: address.into() };
        let list = tidy(vec![row(5173, 7, "::1"), row(3000, 9, "0.0.0.0"), row(5173, 7, "127.0.0.1")]);
        assert_eq!(list.iter().map(|l| l.port).collect::<Vec<_>>(), [3000, 5173]);
    }

    #[test]
    fn tells_who_can_open_a_port() {
        let row = |port, address: &str| Listener { port, pid: 7, process: "node.exe".into(), address: address.into() };
        let list = [row(5173, "127.0.0.1"), row(5173, "::1"), row(3000, "::"), row(8080, "127.0.0.1"), row(8080, "192.168.1.20")];
        assert_eq!(reach(&list, 5173), Reach::ThisPc);
        assert_eq!(reach(&list, 3000), Reach::Network);
        assert_eq!(reach(&list, 8080), Reach::Network);
        assert_eq!(reach(&list, 4321), Reach::Nobody);
    }
}
