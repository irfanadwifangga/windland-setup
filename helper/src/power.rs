//! Lock, sleep, restart and shut down, for the launcher.
//!
//!   windland power lock | sleep | restart | shutdown     { ok }
//!
//! Restart and shut down are the ones of the Start menu: a program with unsaved work can still
//! say so and hold them up.

use std::io::{Error, Result};

use windows_sys::Win32::System::Power::SetSuspendState;
use windows_sys::Win32::System::Shutdown::LockWorkStation;

use crate::output;

pub fn run(args: &[&str]) {
    let result = match args {
        ["lock"] => lock(),
        ["sleep"] => sleep(),
        ["restart"] => shut_down("/r"),
        ["shutdown"] => shut_down("/s"),
        _ => return output::print_error("usage: windland power lock|sleep|restart|shutdown"),
    };
    match result {
        Ok(()) => println!("{}", serde_json::json!({ "ok": true })),
        Err(error) => output::print_error(&error.to_string()),
    }
}

fn lock() -> Result<()> {
    // SAFETY: takes nothing and returns whether it worked.
    if unsafe { LockWorkStation() } == 0 { Err(Error::last_os_error()) } else { Ok(()) }
}

fn sleep() -> Result<()> {
    // Sleep instead of hibernating, without forcing programs, and alarms may still wake the PC.
    // SAFETY: three flags; returns whether it worked, once the PC is awake again.
    if unsafe { SetSuspendState(0, 0, 0) } == 0 { Err(Error::last_os_error()) } else { Ok(()) }
}

fn shut_down(how: &str) -> Result<()> {
    let windows = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
    std::process::Command::new(format!(r"{windows}\System32\shutdown.exe")).args(at_once(how)).spawn().map(|_| ())
}

/// A delay of 0 matters: with any other one Windows also closes programs by force.
fn at_once(how: &str) -> [&str; 3] {
    [how, "/t", "0"]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn programs_may_ask_to_save_first() {
        for how in ["/r", "/s"] {
            let args = at_once(how);
            assert_eq!(args, [how, "/t", "0"]);
            assert!(!args.contains(&"/f"));
        }
    }
}
