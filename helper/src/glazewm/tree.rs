//! The shape of GlazeWM's answers: a tree of monitors > workspaces > (split containers) > windows.
//! Only the fields windland uses are declared; serde ignores the rest.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Node {
    pub id: String,
    /// "monitor", "workspace", "split", "window", ... (`type` is a keyword in Rust)
    #[serde(rename = "type")]
    pub kind: String,
    /// Workspaces only: "1", "2", ... as in config.yaml.
    pub name: Option<String>,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub scale_factor: Option<f64>,
    pub process_name: Option<String>,
    pub class_name: Option<String>,
    pub title: Option<String>,
    pub has_focus: bool,
    pub state: Option<WindowState>,
    pub children: Vec<Node>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct WindowState {
    /// "tiling", "floating", "fullscreen", "minimized"
    #[serde(rename = "type")]
    pub kind: String,
}

impl Node {
    pub fn rect(&self) -> Rect {
        Rect { x: self.x, y: self.y, width: self.width, height: self.height }
    }

    pub fn is_window(&self) -> bool {
        self.kind == "window"
    }

    /// The window state ("tiling", "floating", ...), or "" for non-windows.
    pub fn state(&self) -> &str {
        self.state.as_ref().map_or("", |state| state.kind.as_str())
    }

    /// True if this node or anything below it has this id.
    pub fn contains(&self, id: &str) -> bool {
        self.id == id || self.children.iter().any(|child| child.contains(id))
    }

    /// Every window under this node (windows can sit inside split containers).
    pub fn windows(&self) -> Vec<&Node> {
        if self.is_window() {
            return vec![self];
        }
        self.children.iter().flat_map(|child| child.windows()).collect()
    }

    /// "WezTerm (1a2b3c4d)", for log lines.
    pub fn label(&self) -> String {
        let short: String = self.id.chars().take(8).collect();
        format!("{} ({short})", self.process_name.as_deref().unwrap_or("?"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn window(id: &str) -> Node {
        Node { id: id.into(), kind: "window".into(), ..Default::default() }
    }

    #[test]
    fn reads_glazewm_json() {
        // trimmed from a real `glazewm query focused` answer
        let json = r#"{"type":"window","id":"1437","width":1920,"height":1080,"x":0,"y":0,
            "state":{"type":"fullscreen","maximized":false},"processName":"RobloxPlayerBeta",
            "handle":3082646,"hasFocus":true}"#;
        let node: Node = serde_json::from_str(json).unwrap();
        assert!(node.is_window());
        assert_eq!(node.state(), "fullscreen");
        assert_eq!(node.rect(), Rect { x: 0, y: 0, width: 1920, height: 1080 });
        assert!(node.children.is_empty());
    }

    #[test]
    fn finds_windows_inside_splits() {
        let split = Node { kind: "split".into(), children: vec![window("b"), window("c")], ..Default::default() };
        let workspace = Node { kind: "workspace".into(), children: vec![window("a"), split], ..Default::default() };

        let ids: Vec<&str> = workspace.windows().iter().map(|w| w.id.as_str()).collect();
        assert_eq!(ids, ["a", "b", "c"]);
        assert!(workspace.contains("c"));
        assert!(!workspace.contains("d"));
    }
}
