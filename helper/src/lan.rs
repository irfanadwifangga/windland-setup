//! Where a phone finds a dev server of this PC, for the launcher's QR codes ("qr :3000").
//!
//!   windland launcher lan <port>   { ok, addresses: [{ ip, kind }], reach }
//!
//! `kind` is "hotspot" (this PC shares its own connection), "wifi" or "ethernet". A PC can have
//! more than one address that works, and only the person knows which network the phone is on,
//! so all of them go to the launcher. `reach` says who can open the port (see ports.rs): a
//! server that listens on localhost only is no use to a phone.

use std::net::Ipv4Addr;

use serde::Serialize;

use crate::{output, ports};

/// What Windows tells about one address of a network adapter that is connected.
#[derive(Debug, Clone)]
struct Adapter {
    ip: Ipv4Addr,
    wifi: bool,
    /// Whether it leads anywhere: a router has been found on it.
    gateway: bool,
    /// Windows prefers the lowest.
    metric: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Address {
    pub ip: Ipv4Addr,
    pub kind: &'static str,
}

// ---------------------------------------------------------------------------------------------
// Pure parts (tested)

/// The addresses a phone may reach, the likeliest first. Wi-Fi without a router is this PC's own
/// hotspot; a cable without one is a virtual switch (WSL, Hyper-V, VirtualBox), which no phone is on.
fn addresses(mut adapters: Vec<Adapter>) -> Vec<Address> {
    adapters.retain(|adapter| adapter.ip.is_private() && (adapter.gateway || adapter.wifi));
    adapters.sort_by_key(|adapter| (adapter.gateway, adapter.metric));
    adapters
        .iter()
        .map(|adapter| {
            let kind = match (adapter.wifi, adapter.gateway) {
                (true, false) => "hotspot",
                (true, true) => "wifi",
                (false, _) => "ethernet",
            };
            Address { ip: adapter.ip, kind }
        })
        .collect()
}

// ---------------------------------------------------------------------------------------------
// I/O

pub fn print(port: &str) {
    let Ok(port) = port.parse::<u16>() else { return output::print_error("bad port") };
    println!("{}", serde_json::json!({ "ok": true, "addresses": here(), "reach": ports::reach_now(port) }));
}

/// Where a phone finds this PC now.
pub fn here() -> Vec<Address> {
    addresses(adapters())
}

/// Every IPv4 address of a cable or Wi-Fi adapter that is connected; empty when Windows gives none.
fn adapters() -> Vec<Adapter> {
    use windows_sys::Win32::Foundation::{ERROR_BUFFER_OVERFLOW, ERROR_SUCCESS};
    use windows_sys::Win32::NetworkManagement::IpHelper::{
        GAA_FLAG_INCLUDE_GATEWAYS, GAA_FLAG_SKIP_ANYCAST, GAA_FLAG_SKIP_DNS_SERVER, GAA_FLAG_SKIP_MULTICAST, GetAdaptersAddresses,
        IF_TYPE_ETHERNET_CSMACD, IF_TYPE_IEEE80211, IP_ADAPTER_ADDRESSES_LH,
    };
    use windows_sys::Win32::NetworkManagement::Ndis::IfOperStatusUp;
    use windows_sys::Win32::Networking::WinSock::{AF_INET, SOCKADDR_IN};

    let flags = GAA_FLAG_INCLUDE_GATEWAYS | GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_DNS_SERVER | GAA_FLAG_SKIP_MULTICAST;
    // Windows says how much room it needs when there is too little; an adapter can appear in between.
    let mut size: u32 = 16 * 1024;
    let mut buffer: Vec<u64> = Vec::new();
    let mut status = ERROR_BUFFER_OVERFLOW;
    for _ in 0..3 {
        if status != ERROR_BUFFER_OVERFLOW {
            break;
        }
        buffer = vec![0; (size as usize).div_ceil(8)]; // u64: the structs in it need that alignment
        // SAFETY: the buffer is at least `size` bytes, and nothing else uses it.
        status = unsafe { GetAdaptersAddresses(u32::from(AF_INET), flags, std::ptr::null(), buffer.as_mut_ptr().cast(), &mut size) };
    }
    if status != ERROR_SUCCESS {
        return Vec::new();
    }

    let mut list = Vec::new();
    let mut next: *const IP_ADAPTER_ADDRESSES_LH = buffer.as_ptr().cast();
    // SAFETY: Windows filled the buffer with linked lists that end in null and point into the
    // buffer, which outlives the loop. Asked for AF_INET, every address is a SOCKADDR_IN.
    while let Some(adapter) = unsafe { next.as_ref() } {
        next = adapter.Next;
        let wifi = adapter.IfType == IF_TYPE_IEEE80211;
        if adapter.OperStatus != IfOperStatusUp || !(wifi || adapter.IfType == IF_TYPE_ETHERNET_CSMACD) {
            continue;
        }
        let mut unicast = adapter.FirstUnicastAddress.cast_const();
        while let Some(entry) = unsafe { unicast.as_ref() } {
            unicast = entry.Next;
            let Some(socket) = (unsafe { entry.Address.lpSockaddr.cast::<SOCKADDR_IN>().as_ref() }) else { continue };
            // In network order in memory, so its bytes are the address as it is written.
            let ip = Ipv4Addr::from(unsafe { socket.sin_addr.S_un.S_addr }.to_ne_bytes());
            list.push(Adapter { ip, wifi, gateway: !adapter.FirstGatewayAddress.is_null(), metric: adapter.Ipv4Metric });
        }
    }
    list
}

#[cfg(test)]
mod tests {
    use super::*;

    fn adapter(ip: [u8; 4], wifi: bool, gateway: bool, metric: u32) -> Adapter {
        Adapter { ip: ip.into(), wifi, gateway, metric }
    }

    #[test]
    fn finds_what_a_phone_can_reach() {
        let found = addresses(vec![
            adapter([192, 168, 1, 20], false, true, 25),   // the cable
            adapter([192, 168, 1, 31], true, true, 5),     // Wi-Fi, which Windows prefers here
            adapter([169, 254, 178, 8], true, true, 1),    // Wi-Fi without a network: no real address
            adapter([172, 28, 16, 1], false, false, 1),    // a virtual switch (WSL, Hyper-V)
            adapter([192, 168, 137, 1], true, false, 50),  // this PC's hotspot
            adapter([8, 8, 4, 4], false, true, 1),         // the internet, not a local network
        ]);
        let found: Vec<_> = found.iter().map(|address| (address.ip.to_string(), address.kind)).collect();
        // The hotspot first: who turns it on does so for the phone.
        assert_eq!(found, [("192.168.137.1".to_string(), "hotspot"), ("192.168.1.31".into(), "wifi"), ("192.168.1.20".into(), "ethernet")]);
    }

    #[test]
    fn reads_the_adapters_of_this_pc() {
        // Nothing to compare with, but it must not crash, and every address must be usable in a link.
        for address in addresses(adapters()) {
            assert!(address.ip.is_private());
        }
    }
}
