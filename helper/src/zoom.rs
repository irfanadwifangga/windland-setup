//! alt+f: show the focused window alone, filling the screen below the Zebar bar.
//! Press again to undo: a window zoomed from tiling goes back to tiling, one zoomed from
//! floating (launchers, PC Manager, ...) goes back to its old floating size and place.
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

/// `margins` come from settings.json (defaults: 8 around, 56 at the top for the bar).
pub fn plan(window: &Node, monitor: &Node, saved: Option<&Zoomed>, margins: settings::Zoom) -> Plan {
    let floating = window.state() == "floating";

    if let (Some(saved), true) = (saved, floating) {
        // Undo.
        let commands = match saved.from {
            Origin::Tiling => vec!["set-tiling".to_string()],
            Origin::Floating => size_and_position(saved.rect),
        };
        return Plan { commands, remember: None };
    }

    // Zoom. Margins are in logical pixels, the monitor in physical ones (125% scaling etc.).
    let scale = monitor.scale_factor.unwrap_or(1.0);
    let px = |value: i32| (value as f64 * scale).round() as i32;
    let settings::Zoom { gap, top } = margins;
    let target = Rect {
        x: monitor.x + px(gap),
        y: monitor.y + px(top),
        width: monitor.width - px(gap * 2),
        height: monitor.height - px(top + gap),
    };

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
pub fn trim(state: &mut ZoomState) {
    let extra = state.len().saturating_sub(KEEP);
    state.drain(..extra);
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

    let mut state: ZoomState = store::read(FILE);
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
        Some(zoomed) => {
            state.shift_remove(&focused.id); // re-insert at the end = newest
            state.insert(focused.id.clone(), zoomed);
        }
        None => {
            state.shift_remove(&focused.id);
        }
    }
    trim(&mut state);
    // A failed write only loses the undo info; the zoom itself already happened.
    if let Err(error) = store::write(FILE, &state) {
        eprintln!("zoom: could not save {FILE}: {error}");
        crate::log::error(&format!("could not save {FILE}: {error}"));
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
