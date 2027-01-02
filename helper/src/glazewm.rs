//! Everything that talks to GlazeWM or reads its config file.
//! Shared by `zoom`, `retile` and `keys`, which is why it is its own module
//! (rule of thumb in this repo: a shared module only once 2+ features need it).

mod client;
mod rules;
mod tree;

pub use client::{Client, Error};
pub use rules::FloatingRules;
pub use tree::{Node, Rect};
#[cfg(test)]
pub use tree::WindowState;

/// Where GlazeWM's config.yaml lives, in the same lookup order as the old Bun scripts:
/// WINDLAND_GLAZEWM_CONFIG (tests), GLAZEWM_CONFIG_PATH (set by install.ps1), then the default.
pub fn config_path() -> String {
    std::env::var("WINDLAND_GLAZEWM_CONFIG")
        .or_else(|_| std::env::var("GLAZEWM_CONFIG_PATH"))
        .unwrap_or_else(|_| {
            let home = std::env::var("USERPROFILE").unwrap_or_default();
            format!(r"{home}\.glzr\glazewm\config.yaml")
        })
}
