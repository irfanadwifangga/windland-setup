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

impl Rect {
    /// Whether it hides most of `area`: also one that was made a little smaller by hand.
    pub fn covers(&self, area: Rect) -> bool {
        let width = (self.x + self.width).min(area.x + area.width) - self.x.max(area.x);
        let height = (self.y + self.height).min(area.y + area.height) - self.y.max(area.y);
        let hidden = i64::from(width.max(0)) * i64::from(height.max(0));
        hidden * 10 >= i64::from(area.width) * i64::from(area.height) * 8
    }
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
    /// Windows only: its HWND.
    pub handle: isize,
    pub has_focus: bool,
    pub state: Option<WindowState>,
    pub children: Vec<Node>,
    /// Ids of the children, the one used last first.
    pub child_focus_order: Vec<String>,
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

    /// The same, the one used last first.
    pub fn windows_by_focus(&self) -> Vec<&Node> {
        if self.is_window() {
            return vec![self];
        }
        let place = |child: &Node| self.child_focus_order.iter().position(|id| *id == child.id).unwrap_or(usize::MAX);
        let mut children: Vec<&Node> = self.children.iter().collect();
        children.sort_by_key(|child| place(child));
        children.iter().flat_map(|child| child.windows_by_focus()).collect()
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

    #[test]
    fn sorts_windows_by_when_they_were_used() {
        let split = Node {
            id: "s".into(),
            kind: "split".into(),
            children: vec![window("b"), window("c")],
            child_focus_order: vec!["c".into(), "b".into()],
            ..Default::default()
        };
        let workspace = Node {
            kind: "workspace".into(),
            children: vec![window("a"), split],
            child_focus_order: vec!["s".into(), "a".into()],
            ..Default::default()
        };
        let ids: Vec<&str> = workspace.windows_by_focus().iter().map(|w| w.id.as_str()).collect();
        assert_eq!(ids, ["c", "b", "a"]);
    }

    #[test]
    fn knows_what_covers_an_area() {
        let area = Rect { x: 8, y: 56, width: 1904, height: 1016 };
        assert!(area.covers(area));
        assert!(Rect { x: 100, y: 56, width: 1700, height: 1000 }.covers(area));
        assert!(!Rect { x: 300, y: 200, width: 1238, height: 834 }.covers(area));
        assert!(!Rect { x: 8 + 1920, ..area }.covers(area), "on the next monitor");
    }
}
