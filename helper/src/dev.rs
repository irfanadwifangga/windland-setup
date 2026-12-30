//! Dev servers that are running, for the launcher ("dev").
//!
//!   windland launcher dev                   { ok, servers: [{ pid, port, process, name, where }] }
//!   windland launcher dev open <pid> <port> opens http://localhost:<port> in the browser
//!
//! A dev server here is any process that listens on a TCP port and was started from a project:
//! its working folder is under a project folder (the same ones the launcher's repos come
//! from) or holds a project file. That catches Bun, Vite, Next, cargo run or dotnet alike,
//! without a list of program names. The working folder is read from the process itself (its
//! PEB), so it works for every server, however it was started.

use std::collections::HashMap;
use std::path::Path;

use serde::Serialize;

use crate::{output, ports, recent};

/// Files that make a folder a project.
const PROJECT_FILES: [&str; 7] = ["package.json", "Cargo.toml", "pyproject.toml", "go.mod", "deno.json", "composer.json", "Gemfile"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Server {
    pub pid: u32,
    pub port: u16,
    pub process: String,
    pub name: String,
    #[serde(rename = "where")]
    pub place: String,
}

// ---------------------------------------------------------------------------------------------
// Pure parts (tested)

/// `path` is `root` or inside it. Windows paths: no case, either slash.
pub fn is_under(path: &str, root: &str) -> bool {
    let tidy = |text: &str| text.replace('/', "\\").trim_end_matches('\\').to_lowercase();
    let (path, root) = (tidy(path), tidy(root));
    !root.is_empty() && (path == root || path.starts_with(&format!("{root}\\")))
}

/// A working folder from the PEB: "D:\Project\app\" -> "D:\Project\app" (a drive keeps its slash).
pub fn tidy_dir(dir: &str) -> String {
    let trimmed = dir.trim_end_matches('\\');
    if trimmed.len() == 2 && trimmed.ends_with(':') { format!("{trimmed}\\") } else { trimmed.to_string() }
}

// ---------------------------------------------------------------------------------------------
// I/O

pub fn run(args: &[&str]) {
    match args {
        [] => println!("{}", serde_json::json!({ "ok": true, "servers": servers() })),
        ["open", pid, port] => open(pid, port),
        _ => output::print_error("usage: windland launcher dev [open <pid> <port>]"),
    }
}

fn open(pid: &str, port: &str) {
    let (Ok(pid), Ok(port)) = (pid.parse::<u32>(), port.parse::<u16>()) else { return output::print_error("bad pid or port") };
    // Only a server that is still in the list: the launcher cannot open any port it likes.
    if !servers().iter().any(|server| server.pid == pid && server.port == port) {
        return output::print_error("that server is no longer running");
    }
    match crate::browser::open(&format!("http://localhost:{port}")) {
        Ok(_) => println!("{}", serde_json::json!({ "ok": true, "port": port })),
        Err(error) => output::print_error(&error),
    }
}

pub fn servers() -> Vec<Server> {
    let roots: Vec<String> = recent::roots().iter().map(|root| root.to_string_lossy().into_owned()).collect();
    let mut dirs: HashMap<u32, Option<String>> = HashMap::new();
    let mut list = Vec::new();
    for listener in ports::listeners() {
        let dir = dirs.entry(listener.pid).or_insert_with(|| peb::current_dir(listener.pid).map(|dir| tidy_dir(&dir)));
        let Some(dir) = dir.as_deref() else { continue };
        let path = Path::new(dir);
        let is_project = roots.iter().any(|root| is_under(dir, root)) || PROJECT_FILES.iter().any(|file| path.join(file).is_file());
        if !is_project {
            continue;
        }
        list.push(Server {
            pid: listener.pid,
            port: listener.port,
            process: listener.process,
            name: path.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_else(|| dir.to_string()),
            place: recent::place(path),
        });
    }
    list
}

/// Reads a process's working folder from its PEB (process environment block).
mod peb {
    use std::ffi::c_void;

    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::Diagnostics::Debug::ReadProcessMemory;
    use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_VM_READ};

    /// PROCESS_BASIC_INFORMATION, 64-bit layout.
    #[repr(C)]
    #[derive(Default)]
    struct BasicInformation {
        exit_status: isize,
        peb: usize,
        affinity: usize,
        base_priority: isize,
        pid: usize,
        parent: usize,
    }

    // Offsets in the 64-bit PEB and RTL_USER_PROCESS_PARAMETERS. Not in the public headers in
    // full, but fixed since Windows XP x64.
    const PEB_PARAMETERS: usize = 0x20;
    const PARAMETERS_DIR_LENGTH: usize = 0x38; // CurrentDirectory.DosPath.Length (bytes)
    const PARAMETERS_DIR_BUFFER: usize = 0x40; // CurrentDirectory.DosPath.Buffer

    #[link(name = "ntdll")]
    unsafe extern "system" {
        fn NtQueryInformationProcess(process: HANDLE, class: u32, info: *mut c_void, length: u32, returned: *mut u32) -> i32;
    }

    fn read<T: Copy>(process: HANDLE, address: usize) -> Option<T> {
        let mut value = std::mem::MaybeUninit::<T>::uninit();
        let mut done = 0usize;
        // SAFETY: the buffer is exactly one T; ReadProcessMemory reports how much it wrote.
        let ok = unsafe { ReadProcessMemory(process, address as *const c_void, value.as_mut_ptr().cast(), size_of::<T>(), &mut done) };
        // SAFETY: all size_of::<T>() bytes were written, and T is plain data (Copy).
        (ok != 0 && done == size_of::<T>()).then(|| unsafe { value.assume_init() })
    }

    fn query(process: HANDLE) -> Option<String> {
        let mut info = BasicInformation::default();
        let mut returned = 0u32;
        // SAFETY: class 0 (ProcessBasicInformation) fills exactly this struct.
        let status = unsafe {
            NtQueryInformationProcess(process, 0, (&mut info as *mut BasicInformation).cast(), size_of::<BasicInformation>() as u32, &mut returned)
        };
        if status != 0 || info.peb == 0 {
            return None;
        }
        let parameters: usize = read(process, info.peb + PEB_PARAMETERS)?;
        let length: u16 = read(process, parameters + PARAMETERS_DIR_LENGTH)?;
        let buffer: usize = read(process, parameters + PARAMETERS_DIR_BUFFER)?;
        if length == 0 || buffer == 0 {
            return None;
        }
        let mut chars = vec![0u16; length as usize / 2];
        let mut done = 0usize;
        // SAFETY: chars holds `length` bytes.
        let ok = unsafe { ReadProcessMemory(process, buffer as *const c_void, chars.as_mut_ptr().cast(), length as usize, &mut done) };
        (ok != 0 && done == length as usize).then(|| String::from_utf16_lossy(&chars))
    }

    pub fn current_dir(pid: u32) -> Option<String> {
        if cfg!(not(target_pointer_width = "64")) {
            return None;
        }
        // SAFETY: the handle is closed again; a failed open returns null.
        let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, 0, pid) };
        if process.is_null() {
            return None;
        }
        let dir = query(process);
        // SAFETY: opened above and not used after this.
        unsafe { CloseHandle(process) };
        dir
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folders_inside_a_project_folder() {
        assert!(is_under(r"D:\Project\side-project\kaseto", r"D:\Project"));
        assert!(is_under(r"d:/project/a", r"D:\Project\"));
        assert!(is_under(r"D:\Project", r"D:\Project"));
        assert!(!is_under(r"D:\Projects-old\a", r"D:\Project"));
        assert!(!is_under(r"C:\Windows", ""));
    }

    #[test]
    fn working_folders_lose_their_last_slash() {
        assert_eq!(tidy_dir(r"D:\Project\app\"), r"D:\Project\app");
        assert_eq!(tidy_dir(r"C:\"), r"C:\");
    }
}
