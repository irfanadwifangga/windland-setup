//! Quiet mode switched on by hand: alt+shift+q (GlazeWM) or the moon chip in the bar.
//! The bar also turns quiet mode on by itself (fullscreen app, Pomodoro focus); this file only
//! keeps the switch, in %LOCALAPPDATA%\windland\quiet.json, so a shortcut and the bar share it.
//!
//!   windland quiet                     { ok, manual }
//!   windland quiet on|off|toggle       the same, after the change
//!   windland quiet watch               one line now, then one per change (for the bar)

use serde::{Deserialize, Serialize};

use crate::{notifications, output, store};

const FILE: &str = "quiet.json";

#[derive(Default, Serialize, Deserialize)]
struct State {
    manual: bool,
}

pub fn run(args: &[&str]) {
    match args {
        [] => println!("{}", json()),
        ["on"] => set(true),
        ["off"] => set(false),
        ["toggle"] => set(!store::read::<State>(FILE).manual),
        ["watch"] => {
            // The folder must exist before it can be watched.
            if let Some(folder) = store::path(FILE).parent() {
                let _ = std::fs::create_dir_all(folder);
            }
            notifications::watch_files(&[store::path(FILE)], json);
        }
        _ => output::print_error("unknown action"),
    }
}

fn set(manual: bool) {
    match store::write(FILE, &State { manual }) {
        Ok(()) => println!("{}", json()),
        Err(error) => output::print_error(&error.to_string()),
    }
}

fn json() -> String {
    serde_json::json!({ "ok": true, "manual": store::read::<State>(FILE).manual }).to_string()
}
