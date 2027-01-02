//! alt+shift+v: tile every app on the focused workspace, full or small, except the ones that
//! float because of a window rule (WezTerm, Steam, ... see window_rules in config.yaml) and
//! dialogs. Press again to put them back.
//! Run by hand (`windland retile --dry-run`) to see what it would do.

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};

use crate::glazewm::{Client, Error, FloatingRules, Node, Rect};
use crate::zoom::{self, ZoomState, Zoomed};
use crate::{store, windows};

const FILE: &str = "retiled.json";

/// What the last press tiled, so the next press can float it again.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Retiled {
    pub rect: Rect,
    /// The window was zoomed (alt+f) before: restore that too, so alt+f still undoes it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub zoom: Option<Zoomed>,
}

pub type RetiledState = IndexMap<String, Retiled>;

/// One line of the plan: which window, what we say about it, what we send.
#[derive(Debug, PartialEq)]
pub struct Step {
    pub window_id: String,
    pub note: String,
    pub commands: Vec<String>,
}

/// Decides everything and updates both state maps; sends nothing. `is_app`: and no dialog.
pub fn plan(
    windows: &[&Node],
    rules: &FloatingRules,
    is_app: impl Fn(&Node) -> bool,
    zoomed: &mut ZoomState,
    retiled: &mut RetiledState,
) -> Vec<Step> {
    let mut steps = Vec::new();
    let mut to_tile: Vec<&Node> = Vec::new();
    for window in windows.iter().copied().filter(|w| w.state() == "floating") {
        let why = match (rules.floats_by_rule(window), is_app(window)) {
            (true, _) => "rule",
            (false, false) => "dialog",
            _ => {
                to_tile.push(window);
                continue;
            }
        };
        steps.push(Step { window_id: window.id.clone(), note: format!("keep floating ({why})  {}", window.label()), commands: vec![] });
    }

    if !to_tile.is_empty() {
        // First press: tile them, remember where they were.
        retiled.clear();
        for window in to_tile {
            let zoom = zoomed.shift_remove(&window.id);
            retiled.insert(window.id.clone(), Retiled { rect: window.rect(), zoom });
            steps.push(Step {
                window_id: window.id.clone(),
                note: format!("tile  {}", window.label()),
                commands: vec!["set-tiling".into()],
            });
        }
        return steps;
    }

    // Nothing left to tile: undo the last press for windows here that are still tiled.
    for window in windows {
        if window.state() != "tiling" {
            continue;
        }
        let Some(saved) = retiled.shift_remove(&window.id) else { continue };
        let mut commands = vec!["set-floating --centered=false".to_string()];
        commands.extend(zoom::size_and_position(saved.rect));
        if let Some(zoom) = saved.zoom {
            zoomed.insert(window.id.clone(), zoom);
        }
        steps.push(Step { window_id: window.id.clone(), note: format!("float again  {}", window.label()), commands });
    }
    steps
}

pub fn run(dry_run: bool) -> Result<(), Error> {
    let mut client = Client::connect()?;

    #[derive(Deserialize)]
    struct Workspaces {
        workspaces: Vec<Node>,
    }
    let Workspaces { workspaces } = client.query("workspaces")?;
    let Some(workspace) = workspaces.iter().find(|w| w.has_focus).or(workspaces.first()) else {
        return Ok(());
    };

    let rules = FloatingRules::load();
    let mut zoomed: ZoomState = store::read(zoom::FILE);
    let mut retiled: RetiledState = store::read(FILE);
    let steps = plan(&workspace.windows(), &rules, windows::is_app, &mut zoomed, &mut retiled);

    if dry_run {
        println!("{} floating rule(s) in config.yaml", rules.len());
    }
    for step in &steps {
        println!("{}", step.note);
        for command in &step.commands {
            if dry_run {
                println!("    {command}");
            } else if let Err(error) = client.command(&step.window_id, command) {
                // One window failing (closed meanwhile) must not stop the others.
                println!("    {command} failed: {error}");
            }
        }
    }
    if dry_run {
        return Ok(());
    }

    for (file, result) in [(FILE, store::write(FILE, &retiled)), (zoom::FILE, store::write(zoom::FILE, &zoomed))] {
        if let Err(error) = result {
            eprintln!("retile: could not save {file}: {error}");
            crate::log::error(&format!("could not save {file}: {error}"));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::zoom::Origin;

    fn window(id: &str, process: &str, state: &str) -> Node {
        let json = serde_json::json!({
            "id": id, "type": "window", "processName": process, "state": { "type": state },
            "x": 10, "y": 20, "width": 300, "height": 400,
        });
        serde_json::from_value(json).unwrap()
    }

    fn rules() -> FloatingRules {
        FloatingRules::parse(
            r#"
window_rules:
  - commands: ["set-floating --centered"]
    match:
      - window_process: { equals: "wezterm-gui" }
"#,
        )
    }

    const RECT: Rect = Rect { x: 10, y: 20, width: 300, height: 400 };

    #[test]
    fn first_press_tiles_the_apps() {
        let (teams, wez, code) = (window("t", "ms-teams", "floating"), window("w", "wezterm-gui", "floating"), window("c", "Code", "tiling"));
        let mut zoomed = ZoomState::new();
        zoomed.insert("t".into(), Zoomed { from: Origin::Tiling, rect: RECT });
        let mut retiled = RetiledState::new();

        let save_as = window("s", "Code", "floating");
        let steps = plan(&[&teams, &wez, &code, &save_as], &rules(), |window| window.id != "s", &mut zoomed, &mut retiled);

        let tiled: Vec<&str> = steps.iter().filter(|s| !s.commands.is_empty()).map(|s| s.window_id.as_str()).collect();
        assert_eq!(tiled, ["t"]);
        assert!(steps.iter().any(|s| s.note.starts_with("keep floating (rule)")));
        assert!(steps.iter().any(|s| s.note.starts_with("keep floating (dialog)")));
        // the zoom moved from zoom state into retile state
        assert!(zoomed.is_empty());
        assert!(retiled["t"].zoom.is_some());
    }

    #[test]
    fn second_press_floats_them_back() {
        let teams = window("t", "ms-teams", "tiling");
        let mut zoomed = ZoomState::new();
        let mut retiled = RetiledState::new();
        let zoom = Zoomed { from: Origin::Tiling, rect: RECT };
        retiled.insert("t".into(), Retiled { rect: RECT, zoom: Some(zoom.clone()) });

        let steps = plan(&[&teams], &rules(), |_| true, &mut zoomed, &mut retiled);

        assert_eq!(steps.len(), 1);
        assert_eq!(steps[0].commands[0], "set-floating --centered=false");
        assert_eq!(steps[0].commands[1], "size --width 300px --height 400px");
        assert!(retiled.is_empty());
        assert_eq!(zoomed["t"], zoom); // alt+f undoes the zoom again
    }

    #[test]
    fn nothing_to_do_on_a_plain_tiled_workspace() {
        let code = window("c", "Code", "tiling");
        let steps = plan(&[&code], &rules(), |_| true, &mut ZoomState::new(), &mut RetiledState::new());
        assert!(steps.is_empty());
    }
}
