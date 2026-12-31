//! What Zebar hands down to the helper stops here.
//!
//! Zebar starts the helper with everything it left open for inheritance, its local server port (6124)
//! among it. A program the helper starts would get all of that as well, and hold it for as long as it
//! runs. An editor opened from the launcher did: after a reload the new Zebar could not get the port, and
//! the bar stayed empty. `main` calls this first, so no other part of the helper has to think about it.

use windows_sys::Win32::Foundation::{GetHandleInformation, HANDLE, HANDLE_FLAG_INHERIT, SetHandleInformation};
use windows_sys::Win32::System::Threading::{GetCurrentProcess, GetProcessHandleCount};

/// Far above any handle Zebar has; only matters when the count below is wrong.
const HIGHEST: usize = 0x4_0000;

/// Keeps every handle we were started with from the programs we start. The helper can still use them, and
/// a child still gets its input and output: std::process::Command makes copies of those.
pub fn keep_from_children() {
    let mut count = 0;
    // SAFETY: this reads and changes flags in our own handle table; for a number that is no handle the
    // calls just fail.
    unsafe {
        if GetProcessHandleCount(GetCurrentProcess(), &mut count) == 0 {
            count = u32::MAX;
        }
        // Handles are multiples of 4, and an inherited one keeps the number it had in Zebar.
        for number in (4..HIGHEST).step_by(4) {
            if count == 0 {
                break;
            }
            let handle = number as HANDLE;
            let mut flags = 0;
            if GetHandleInformation(handle, &mut flags) == 0 {
                continue;
            }
            count -= 1;
            if flags & HANDLE_FLAG_INHERIT != 0 {
                SetHandleInformation(handle, HANDLE_FLAG_INHERIT, 0);
            }
        }
    }
}

/// For tests: a port that is open for inheritance like Zebar's, and whether it is free again.
#[cfg(test)]
pub mod testing {
    use std::net::{SocketAddr, TcpListener};
    use std::os::windows::io::AsRawSocket;
    use std::time::{Duration, Instant};

    use windows_sys::Win32::Foundation::{HANDLE_FLAG_INHERIT, SetHandleInformation};

    pub fn inheritable_port() -> TcpListener {
        let port = TcpListener::bind("127.0.0.1:0").unwrap();
        // SAFETY: the socket is open; this only changes a flag.
        assert!(unsafe { SetHandleInformation(port.as_raw_socket() as _, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT) } != 0);
        port
    }

    /// Waits up to 3 seconds: short programs of other tests may hold the port for a moment.
    pub fn is_free_again(address: SocketAddr) -> bool {
        let end = Instant::now() + Duration::from_secs(3);
        while TcpListener::bind(address).is_err() {
            if Instant::now() > end {
                return false;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use std::process::{Command, Stdio};

    use super::testing::{inheritable_port, is_free_again};

    /// Runs itself once more as "the helper", which starts a program that stays open for 8 seconds. A process
    /// of its own, because the call changes every handle of the process it runs in.
    #[test]
    fn a_program_we_start_does_not_get_zebars_port() {
        const AS_HELPER: &str = "WINDLAND_TEST_AS_HELPER";
        if std::env::var_os(AS_HELPER).is_some() {
            super::keep_from_children();
            let stays_open = Command::new("ping").args(["-n", "9", "127.0.0.1"]).stdin(Stdio::null()).stdout(Stdio::null()).spawn();
            assert!(stays_open.is_ok());
            assert!(Command::new("cmd").args(["/c", "echo a child can still print"]).status().unwrap().success());
            return;
        }

        let port = inheritable_port();
        let address = port.local_addr().unwrap();
        // A file, not a pipe: waiting for the end of a pipe would wait for the program that stays open.
        let printed = std::env::temp_dir().join(format!("windland-handles-{}.txt", std::process::id()));
        let helper = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "handles::tests::a_program_we_start_does_not_get_zebars_port", "--nocapture"])
            .env(AS_HELPER, "1")
            .stdout(std::fs::File::create(&printed).unwrap())
            .status()
            .unwrap();
        drop(port); // Zebar is gone, the program is still running

        let text = std::fs::read_to_string(&printed).unwrap();
        let _ = std::fs::remove_file(&printed);
        assert!(helper.success() && text.contains("a child can still print"), "{text}");
        assert!(is_free_again(address), "a program the helper started still holds {address}");
    }
}
