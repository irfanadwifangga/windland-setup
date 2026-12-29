//! `windland layout save|restore|list|delete [name]`: remember which workspace each app's
//! windows are on (and where floating ones sit), and put them back later, e.g. after a restart
//! or after windows got shuffled around. Layouts live in layouts.json in the state folder.
//!
//! Windows are matched by app (process + window class), exact title first, then any window of
//! that app. Not restored: the order and sizes of tiled windows inside a workspace (GlazeWM
//! decides those), and apps that are not open.
//!
//! Structure as in zoom/retile: `snapshot` and `plan` are pure and tested, `run` does the I/O.

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};

use crate::glazewm::{Client, Error, Node, Rect};
use crate::{store, zoom};

const FILE: &str = "layouts.json";
const DEFAULT_NAME: &str = "default";

/// One window as it was when saved.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Saved {
    pub process: String,
    pub class: String,
    pub title: String,
    pub workspace: String,
    /// "tiling", "floating", "fullscreen" or "minimized"; only the first two are restored.
    pub state: String,
    pub rect: Rect,
}

pub type Layout = Vec<Saved>;
/// name -> layout, in the order they were first saved.
pub type Layouts = IndexMap<String, Layout>;

/// One window that needs commands to get back to its saved place.
#[derive(Debug, PartialEq)]
pub struct Step {
    pub window_id: String,
    pub note: String,
    pub commands: Vec<String>,
}

/// Every window on every workspace, as it is now.
pub fn snapshot(workspaces: &[Node]) -> Layout {
    let mut layout = Vec::new();
    for workspace in workspaces {
        let name = workspace.name.clone().unwrap_or_default();
        for window in workspace.windows() {
            layout.push(Saved {
                process: window.process_name.clone().unwrap_or_default(),
                class: window.class_name.clone().unwrap_or_default(),
                title: window.title.clone().unwrap_or_default(),
                workspace: name.clone(),
                state: window.state().to_string(),
                rect: window.rect(),
            });
        }
    }
    layout
}

/// `current`: each open window with the name of the workspace it is on now.
pub fn plan(current: &[(&Node, &str)], layout: &Layout) -> Vec<Step> {
    let same_app = |window: &Node, saved: &Saved| {
        window.process_name.as_deref().unwrap_or_default() == saved.process
            && window.class_name.as_deref().unwrap_or_default() == saved.class
    };

    // Pair saved entries with open windows: exact titles first, so two browser windows go back
    // to their own workspaces; then whatever window of that app is left.
    let mut used = vec![false; current.len()];
    let mut pairs: Vec<(usize, &Saved)> = Vec::new();
    let mut unmatched: Vec<&Saved> = Vec::new();
    for saved in layout {
        let exact = (0..current.len())
            .find(|&i| !used[i] && same_app(current[i].0, saved) && current[i].0.title.as_deref() == Some(&saved.title));
        match exact {
            Some(i) => {
                used[i] = true;
                pairs.push((i, saved));
            }
            None => unmatched.push(saved),
        }
    }
    for saved in unmatched {
        if let Some(i) = (0..current.len()).find(|&i| !used[i] && same_app(current[i].0, saved)) {
            used[i] = true;
            pairs.push((i, saved));
        }
    }
    pairs.sort_by_key(|(i, _)| *i); // follow the order of the open windows, not of the file

    let mut steps = Vec::new();
    for (i, saved) in pairs {
        let (window, workspace) = current[i];
        let mut commands = Vec::new();
        if workspace != saved.workspace && !saved.workspace.is_empty() {
            commands.push(format!("move --workspace {}", saved.workspace));
        }
        match saved.state.as_str() {
            "floating" => {
                if window.state() != "floating" {
                    commands.push("set-floating --centered=false".into());
                }
                if window.rect() != saved.rect {
                    commands.extend(zoom::size_and_position(saved.rect));
                }
            }
            "tiling" if window.state() != "tiling" => commands.push("set-tiling".into()),
            _ => {}
        }
        if !commands.is_empty() {
            steps.push(Step { window_id: window.id.clone(), note: window.label(), commands });
        }
    }
    steps
}

pub fn run(args: &[&str]) -> Result<(), Error> {
    let dry_run = args.contains(&"--dry-run");
    let words: Vec<&str> = args.iter().copied().filter(|a| *a != "--dry-run").collect();
    let name = words.get(1).copied().unwrap_or(DEFAULT_NAME);
    let mut layouts: Layouts = store::read(FILE);

    match words.first().copied() {
        Some("list") => {
            if layouts.is_empty() {
                println!("No layouts saved yet. Save one with: windland layout save [name]");
            }
            for (name, layout) in &layouts {
                println!("{name}: {} window(s)", layout.len());
            }
        }
        Some("delete") => match layouts.shift_remove(name) {
            Some(_) => {
                write(&layouts);
                println!("Deleted layout {name}.");
            }
            None => println!("No layout named {name}."),
        },
        Some("save") => {
            let layout = snapshot(&workspaces(&mut Client::connect()?)?);
            println!("Saved {} window(s) as layout {name}.", layout.len());
            layouts.insert(name.to_string(), layout);
            write(&layouts);
        }
        Some("restore") => {
            let Some(layout) = layouts.get(name) else {
                println!("No layout named {name}. See: windland layout list");
                std::process::exit(1);
            };
            let mut client = Client::connect()?;
            let workspaces = workspaces(&mut client)?;
            let current: Vec<(&Node, &str)> = workspaces
                .iter()
                .flat_map(|ws| ws.windows().into_iter().map(move |w| (w, ws.name.as_deref().unwrap_or_default())))
                .collect();
            let steps = plan(&current, layout);
            if steps.is_empty() {
                println!("Everything is already where layout {name} has it.");
            }
            for step in &steps {
                println!("{}", step.note);
                for command in &step.commands {
                    if dry_run {
                        println!("    {command}");
                    } else if let Err(error) = client.command(&step.window_id, command) {
                        // One window failing (closed meanwhile) must not stop the others.
                        println!("    {command} failed: {error}");
                        crate::log::error(&format!("{command}: {error}"));
                    }
                }
            }
        }
        _ => {
            println!("Usage: windland layout save|restore|list|delete [name] [--dry-run]");
            std::process::exit(1);
        }
    }
    Ok(())
}

fn workspaces(client: &mut Client) -> Result<Vec<Node>, Error> {
    #[derive(Deserialize)]
    struct Workspaces {
        workspaces: Vec<Node>,
    }
    let Workspaces { workspaces } = client.query("workspaces")?;
    Ok(workspaces)
}

fn write(layouts: &Layouts) {
    if let Err(error) = store::write(FILE, layouts) {
        eprintln!("layout: could not save {FILE}: {error}");
        crate::log::error(&format!("could not save {FILE}: {error}"));
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn window(id: &str, process: &str, title: &str, state: &str, x: i32) -> Node {
        let json = serde_json::json!({
            "id": id, "type": "window", "processName": process, "className": "C", "title": title,
            "state": { "type": state }, "x": x, "y": 0, "width": 100, "height": 100,
        });
        serde_json::from_value(json).unwrap()
    }

    fn workspace(name: &str, children: Vec<Node>) -> Node {
        let json = serde_json::json!({ "id": format!("ws{name}"), "type": "workspace", "name": name });
        Node { children, ..serde_json::from_value(json).unwrap() }
    }

    #[test]
    fn snapshot_records_workspace_and_state() {
        let layout = snapshot(&[workspace("2", vec![window("a", "Discord", "Chat", "floating", 5)])]);
        assert_eq!(
            layout,
            [Saved {
                process: "Discord".into(),
                class: "C".into(),
                title: "Chat".into(),
                workspace: "2".into(),
                state: "floating".into(),
                rect: Rect { x: 5, y: 0, width: 100, height: 100 },
            }]
        );
    }

    #[test]
    fn moves_a_window_back_to_its_workspace() {
        let discord = window("a", "Discord", "Chat", "tiling", 0);
        let saved = snapshot(&[workspace("3", vec![discord.clone()])]);
        let steps = plan(&[(&discord, "1")], &saved);
        assert_eq!(steps, [Step { window_id: "a".into(), note: discord.label(), commands: vec!["move --workspace 3".into()] }]);
    }

    #[test]
    fn floats_and_places_a_window_that_was_floating() {
        let saved = snapshot(&[workspace("1", vec![window("old", "App", "T", "floating", 300)])]);
        let now = window("new", "App", "T", "tiling", 0);
        let steps = plan(&[(&now, "1")], &saved);
        assert_eq!(
            steps[0].commands,
            ["set-floating --centered=false", "size --width 100px --height 100px", "position --x-pos 300 --y-pos 0"]
        );
    }

    #[test]
    fn matching_titles_win_over_order() {
        // Two browser windows: the one titled "Mail" goes to 2, "Docs" to 4, whatever order
        // they are open in now.
        let saved = snapshot(&[
            workspace("2", vec![window("x", "chrome", "Mail", "tiling", 0)]),
            workspace("4", vec![window("y", "chrome", "Docs", "tiling", 0)]),
        ]);
        let docs = window("1", "chrome", "Docs", "tiling", 0);
        let mail = window("2", "chrome", "Mail", "tiling", 0);
        let steps = plan(&[(&docs, "1"), (&mail, "1")], &saved);
        assert_eq!(steps[0].commands, ["move --workspace 4"]);
        assert_eq!(steps[1].commands, ["move --workspace 2"]);
    }

    #[test]
    fn falls_back_to_any_window_of_the_app_and_skips_the_rest() {
        let saved = snapshot(&[workspace("5", vec![window("x", "Spotify", "Song A", "tiling", 0)])]);
        let spotify = window("1", "Spotify", "Song B", "tiling", 0);
        let other = window("2", "Notepad", "x", "tiling", 0);
        let steps = plan(&[(&spotify, "1"), (&other, "1")], &saved);
        assert_eq!(steps.len(), 1);
        assert_eq!(steps[0].window_id, "1");
    }

    #[test]
    fn nothing_to_do_when_already_in_place() {
        let w = window("a", "App", "T", "tiling", 0);
        let saved = snapshot(&[workspace("1", vec![w.clone()])]);
        assert!(plan(&[(&w, "1")], &saved).is_empty());
    }
}
