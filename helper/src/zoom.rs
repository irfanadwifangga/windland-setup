//! alt+f: show the focused window alone, filling the screen below the Zebar bar.
//! Press again to undo: a window zoomed from tiling goes back to tiling, one zoomed from
//! floating (launchers, PC Manager, ...) goes back to its old floating size and place. An app
//! opens like this already (windows.rs), so there the first press makes it small.
//! alt+shift+v (retile) undoes all zooms at once.
//!
//! Why not GlazeWM's maximized fullscreen: it uses the Windows work area, and WinRust's bottom
//! bar resets the work area to the whole screen, so a maximized window covers the bar.
//!
//! Structure: `plan` is pure (data in, commands out) and tested; `run` does the I/O around it.

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};

use crate::glazewm::{Client, Error, Node, Rect};
use crate::settings;
use crate::store;

pub const FILE: &str = "zoom.json";
/// Window ids are random and closed windows are never reported, so keep only the newest few.
const KEEP: usize = 50;
/// How much of the full width and height a window gets that has no smaller size to go back to.
const SMALLER: f64 = 0.7;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Origin {
    Tiling,
    Floating,
}

/// Where a zoomed window came from, so it can be put back.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Zoomed {
    pub from: Origin,
    pub rect: Rect,
}

/// window id -> how it was before the zoom. IndexMap keeps insertion order, so the oldest
/// entries are the first ones (a plain HashMap has no order to trim by).
pub type ZoomState = IndexMap<String, Zoomed>;

/// What to do with the focused window.
#[derive(Debug, PartialEq)]
pub struct Plan {
    pub commands: Vec<String>,
    /// Some = remember this zoom, None = forget the window (it was un-zoomed).
    pub remember: Option<Zoomed>,
}

/// The place of a full window: all of the monitor but the margins, which come from settings.json
/// (defaults: 8 around, 56 at the top for the bar).
pub fn full(monitor: &Node, margins: settings::Zoom) -> Rect {
    // Margins are in logical pixels, the monitor in physical ones (125% scaling etc.).
    let scale = monitor.scale_factor.unwrap_or(1.0);
    let px = |value: i32| (value as f64 * scale).round() as i32;
    let settings::Zoom { gap, top } = margins;
    Rect {
        x: monitor.x + px(gap),
        y: monitor.y + px(top),
        width: monitor.width - px(gap * 2),
        height: monitor.height - px(top + gap),
    }
}

/// Smaller than `full`, in its middle.
fn smaller(full: Rect) -> Rect {
    let part = |length: i32| (f64::from(length) * SMALLER).round() as i32;
    let (width, height) = (part(full.width), part(full.height));
    Rect { x: full.x + (full.width - width) / 2, y: full.y + (full.height - height) / 2, width, height }
}

pub fn plan(window: &Node, monitor: &Node, saved: Option<&Zoomed>, margins: settings::Zoom) -> Plan {
    let floating = window.state() == "floating";
    let target = full(monitor, margins);

    if let (Some(saved), true) = (saved, floating) {
        // Undo.
        let commands = match saved.from {
            Origin::Tiling => vec!["set-tiling".to_string()],
            Origin::Floating if saved.rect.covers(target) => size_and_position(smaller(target)),
            Origin::Floating => size_and_position(saved.rect),
        };
        return Plan { commands, remember: None };
    }
    if floating && window.rect() == target {
        return Plan { commands: size_and_position(smaller(target)), remember: None };
    }

    let mut commands = Vec::new();
    if !floating {
        commands.push("set-floating --centered=false".to_string());
    }
    commands.extend(size_and_position(target));

    let from = if floating { Origin::Floating } else { Origin::Tiling };
    Plan { commands, remember: Some(Zoomed { from, rect: window.rect() }) }
}

pub fn size_and_position(rect: Rect) -> Vec<String> {
    vec![
        format!("size --width {}px --height {}px", rect.width, rect.height),
        format!("position --x-pos {} --y-pos {}", rect.x, rect.y),
    ]
}

/// Drops the oldest entries beyond KEEP.
fn trim(state: &mut ZoomState) {
    let extra = state.len().saturating_sub(KEEP);
    state.drain(..extra);
}

/// For the next alt+f on this window.
pub fn remember(window_id: &str, zoomed: Zoomed) {
    let mut state: ZoomState = store::read(FILE);
    state.shift_remove(window_id); // re-insert at the end = newest
    state.insert(window_id.to_string(), zoomed);
    trim(&mut state);
    save(&state);
}

/// A failed write only loses the undo info; the zoom itself already happened.
fn save(state: &ZoomState) {
    if let Err(error) = store::write(FILE, state) {
        eprintln!("zoom: could not save {FILE}: {error}");
        crate::log::error(&format!("could not save {FILE}: {error}"));
    }
}

pub fn run(dry_run: bool) -> Result<(), Error> {
    let mut client = Client::connect()?;

    #[derive(Deserialize)]
    struct Focused {
        focused: Node,
    }
    let Focused { focused } = client.query("focused")?;
    if !focused.is_window() {
        return Ok(()); // an empty workspace has focus: nothing to zoom
    }

    #[derive(Deserialize)]
    struct Monitors {
        monitors: Vec<Node>,
    }
    let Monitors { monitors } = client.query("monitors")?;
    let Some(monitor) = monitors.iter().find(|m| m.contains(&focused.id)).or(monitors.first()) else {
        return Ok(());
    };

    let state: ZoomState = store::read(FILE);
    let plan = plan(&focused, monitor, state.get(&focused.id), settings::load().zoom);

    for command in &plan.commands {
        if dry_run {
            println!("{}: {command}", focused.label());
        } else {
            client.command(&focused.id, command)?;
        }
    }
    if dry_run {
        return Ok(());
    }

    match plan.remember {
        Some(zoomed) => remember(&focused.id, zoomed),
        None => {
            let mut state = state;
            state.shift_remove(&focused.id);
            save(&state);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn window(state: &str, rect: Rect) -> Node {
        let json = serde_json::json!({
            "id": "w1", "type": "window", "state": { "type": state },
            "x": rect.x, "y": rect.y, "width": rect.width, "height": rect.height,
        });
        serde_json::from_value(json).unwrap()
    }

    fn monitor(scale: f64) -> Node {
        let json = serde_json::json!({
            "id": "m1", "type": "monitor", "x": 0, "y": 0, "width": 1920, "height": 1080,
            "scaleFactor": scale,
        });
        serde_json::from_value(json).unwrap()
    }

    const SMALL: Rect = Rect { x: 100, y: 200, width: 800, height: 600 };

    #[test]
    fn zooms_a_tiled_window() {
        let plan = plan(&window("tiling", SMALL), &monitor(1.0), None, settings::Zoom::default());
        assert_eq!(
            plan.commands,
            [
                "set-floating --centered=false",
                "size --width 1904px --height 1016px",
                "position --x-pos 8 --y-pos 56",
            ]
        );
        assert_eq!(plan.remember, Some(Zoomed { from: Origin::Tiling, rect: SMALL }));
    }

    #[test]
    fn scales_margins_on_hidpi_monitors() {
        let plan = plan(&window("tiling", SMALL), &monitor(1.25), None, settings::Zoom::default());
        // 8 * 1.25 = 10, 56 * 1.25 = 70, (56 + 8) * 1.25 = 80
        assert_eq!(plan.commands[1], "size --width 1900px --height 1000px");
        assert_eq!(plan.commands[2], "position --x-pos 10 --y-pos 70");
    }

    #[test]
    fn zooms_a_floating_window_without_set_floating() {
        let plan = plan(&window("floating", SMALL), &monitor(1.0), None, settings::Zoom::default());
        assert_eq!(plan.commands.len(), 2);
        assert_eq!(plan.remember.unwrap().from, Origin::Floating);
    }

    #[test]
    fn undoes_back_to_tiling() {
        let saved = Zoomed { from: Origin::Tiling, rect: SMALL };
        let plan = plan(&window("floating", SMALL), &monitor(1.0), Some(&saved), settings::Zoom::default());
        assert_eq!(plan, Plan { commands: vec!["set-tiling".into()], remember: None });
    }

    #[test]
    fn undoes_back_to_old_floating_place() {
        let saved = Zoomed { from: Origin::Floating, rect: SMALL };
        let plan = plan(&window("floating", SMALL), &monitor(1.0), Some(&saved), settings::Zoom::default());
        assert_eq!(plan.commands, size_and_position(SMALL));
    }

    const FULL: Rect = Rect { x: 8, y: 56, width: 1904, height: 1016 };
    /// 70% of it, in its middle.
    const SMALLER_COMMANDS: [&str; 2] = ["size --width 1333px --height 711px", "position --x-pos 293 --y-pos 208"];

    #[test]
    fn an_app_that_was_almost_full_gets_smaller_anyway() {
        // opened maximized: GlazeWM makes that 10px less than the workspace
        let almost = Rect { x: 13, y: 61, width: 1894, height: 1006 };
        let saved = Zoomed { from: Origin::Floating, rect: almost };
        let plan = plan(&window("floating", FULL), &monitor(1.0), Some(&saved), settings::Zoom::default());
        assert_eq!(plan, Plan { commands: SMALLER_COMMANDS.map(String::from).to_vec(), remember: None });
    }

    #[test]
    fn a_full_window_without_an_old_size_gets_smaller() {
        let plan = plan(&window("floating", FULL), &monitor(1.0), None, settings::Zoom::default());
        assert_eq!(plan, Plan { commands: SMALLER_COMMANDS.map(String::from).to_vec(), remember: None });
    }

    #[test]
    fn zooms_again_if_the_window_was_tiled_meanwhile() {
        // saved info exists, but the window is tiling now (e.g. alt+v by hand): zoom, not undo
        let saved = Zoomed { from: Origin::Floating, rect: SMALL };
        let plan = plan(&window("tiling", SMALL), &monitor(1.0), Some(&saved), settings::Zoom::default());
        assert_eq!(plan.commands[0], "set-floating --centered=false");
    }

    #[test]
    fn uses_margins_from_settings() {
        let margins = settings::Zoom { gap: 0, top: 40 };
        let plan = plan(&window("tiling", SMALL), &monitor(1.0), None, margins);
        assert_eq!(plan.commands[1], "size --width 1920px --height 1040px");
        assert_eq!(plan.commands[2], "position --x-pos 0 --y-pos 40");
    }

    #[test]
    fn keeps_only_the_newest_entries() {
        let mut state = ZoomState::new();
        for i in 0..60 {
            state.insert(i.to_string(), Zoomed { from: Origin::Tiling, rect: SMALL });
        }
        trim(&mut state);
        assert_eq!(state.len(), 50);
        assert_eq!(state.keys().next().unwrap(), "10");
    }

    #[test]
    fn reads_the_bun_state_file() {
        let json = r#"{"abc":{"from":"tiling","rect":{"x":1,"y":2,"width":3,"height":4}}}"#;
        let state: ZoomState = serde_json::from_str(json).unwrap();
        assert_eq!(state["abc"].rect.height, 4);
    }
}
