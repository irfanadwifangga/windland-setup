//! Which window comes before which. Pure: windows in, an answer out.

use crate::glazewm::{Node, Rect};

/// The ids of the windows on every workspace, the one used last first.
#[derive(Debug, Default)]
pub struct Recent(Vec<String>);

impl Recent {
    /// As GlazeWM has it, for what happened before we were there.
    pub fn of(monitors: &[Node]) -> Self {
        let workspaces = monitors.iter().flat_map(|monitor| &monitor.children);
        Recent(workspaces.flat_map(Node::windows_by_focus).map(|window| window.id.clone()).collect())
    }

    pub fn used(&mut self, id: &str) {
        self.0.retain(|other| other != id);
        self.0.insert(0, id.to_string());
    }

    /// Says whether it was the one used last.
    pub fn closed(&mut self, id: &str) -> bool {
        let was_last = self.0.first().is_some_and(|last| last == id);
        self.0.retain(|other| other != id);
        was_last
    }

    /// The ones that were never used go last.
    pub fn sort<'a>(&self, mut windows: Vec<&'a Node>) -> Vec<&'a Node> {
        windows.sort_by_key(|window| self.0.iter().position(|id| *id == window.id).unwrap_or(usize::MAX));
        windows
    }
}

/// What a window does to the ones behind it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Tile,
    /// Floating, and it hides everything.
    Full,
    /// Floating in front: a calculator, a dialog, WezTerm.
    Small,
    /// Minimized, or a real fullscreen.
    Other,
}

fn kind(window: &Node, full: Rect) -> Kind {
    match window.state() {
        "tiling" => Kind::Tile,
        "floating" if window.rect().covers(full) => Kind::Full,
        "floating" => Kind::Small,
        _ => Kind::Other,
    }
}

/// After a floating window has closed: the tile that was used before it, if GlazeWM went on with
/// another floating window (`chosen`) instead. `windows`: the one used last first.
pub fn tile_before<'a>(windows: &[&'a Node], chosen: &str) -> Option<&'a Node> {
    let is_floating = windows.iter().any(|window| window.id == chosen && window.state() == "floating");
    let last = windows.iter().find(|window| matches!(window.state(), "tiling" | "floating" | "fullscreen"))?;
    (is_floating && last.state() == "tiling").then_some(last)
}

/// HWNDs, the one used last first.
#[derive(Debug, Default, PartialEq)]
pub struct Layers {
    /// The window that has the focus, a small one.
    pub front: isize,
    /// The tiles that you were looking at; none when a full window was in front of them.
    pub tiles: Vec<isize>,
    /// The full windows.
    pub full: Vec<isize>,
    /// Every other floating window, full or not.
    pub floating: Vec<isize>,
}

/// What belongs behind what now that the small window `front` is in front. None when GlazeWM's order is
/// right: behind another sort of window, and without other floating ones. `others`: the rest of its
/// workspace, the one used last first.
pub fn layers(front: &Node, others: &[&Node], full: Rect) -> Option<Layers> {
    if kind(front, full) != Kind::Small || !others.iter().any(|window| window.state() == "floating") {
        return None;
    }
    let of = |wanted: &[Kind]| others.iter().filter(|window| wanted.contains(&kind(window, full))).map(|window| window.handle).collect::<Vec<_>>();
    let was_tiles = others.iter().map(|window| kind(window, full)).find(|kind| matches!(kind, Kind::Tile | Kind::Full)) == Some(Kind::Tile);
    Some(Layers {
        front: front.handle,
        tiles: if was_tiles { of(&[Kind::Tile]) } else { Vec::new() },
        full: of(&[Kind::Full]),
        floating: of(&[Kind::Full, Kind::Small]),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::glazewm::WindowState;

    const FULL: Rect = Rect { x: 8, y: 56, width: 1904, height: 1016 };
    const SMALL: Rect = Rect { x: 500, y: 300, width: 400, height: 500 };

    fn window(handle: isize, state: &str, Rect { x, y, width, height }: Rect) -> Node {
        let state = Some(WindowState { kind: state.into() });
        Node { id: format!("w{handle}"), kind: "window".into(), handle, state, x, y, width, height, ..Default::default() }
    }

    #[test]
    fn remembers_what_was_used_last() {
        let (a, b, c) = (window(1, "tiling", FULL), window(2, "tiling", FULL), window(3, "tiling", FULL));
        let mut recent = Recent::default();
        recent.used("w1");
        recent.used("w2");
        recent.used("w1");
        let sorted: Vec<isize> = recent.sort(vec![&c, &b, &a]).iter().map(|window| window.handle).collect();
        assert_eq!(sorted, [1, 2, 3]);
        assert!(!recent.closed("w2"));
        assert!(recent.closed("w1"));
    }

    #[test]
    fn a_small_window_leaves_full_ones_behind_the_tiles() {
        let calculator = window(1, "floating", SMALL);
        let (left, right) = (window(2, "tiling", Rect { width: 948, ..FULL }), window(3, "tiling", Rect { x: 964, width: 948, ..FULL }));
        let (browser, chat) = (window(4, "floating", FULL), window(5, "floating", FULL));
        let (notes, mail) = (window(6, "floating", SMALL), window(7, "minimized", FULL));

        let layers = layers(&calculator, &[&notes, &right, &browser, &left, &mail, &chat], FULL).unwrap();
        assert_eq!(layers, Layers { front: 1, tiles: vec![3, 2], full: vec![4, 5], floating: vec![6, 4, 5] });
    }

    #[test]
    fn a_small_window_stays_on_the_full_one_it_was_opened_on() {
        let (calculator, tile, browser) = (window(1, "floating", SMALL), window(2, "tiling", FULL), window(4, "floating", FULL));
        let layers = layers(&calculator, &[&browser, &tile], FULL).unwrap();
        assert!(layers.tiles.is_empty());
        assert_eq!(layers.full, [4]);
    }

    #[test]
    fn glazewms_order_is_right_for_tiles_and_full_windows() {
        let (tile, browser) = (window(2, "tiling", FULL), window(4, "floating", FULL));
        assert_eq!(layers(&tile, &[&browser], FULL), None);
        assert_eq!(layers(&browser, &[&tile], FULL), None);
        assert_eq!(layers(&window(1, "floating", SMALL), &[&tile], FULL), None);
    }

    #[test]
    fn goes_back_to_the_tiles_under_a_window_that_has_closed() {
        let (tile, browser, chat) = (window(2, "tiling", FULL), window(4, "floating", FULL), window(5, "floating", FULL));
        let minimized = window(6, "minimized", FULL);
        let next = tile_before(&[&minimized, &tile, &browser, &chat], "w4").map(|window| window.handle);
        assert_eq!(next, Some(2));
        // The one it chose is what you used before, or as good as that.
        assert!(tile_before(&[&browser, &tile], "w4").is_none());
        assert!(tile_before(&[&chat, &browser], "w4").is_none());
    }

    #[test]
    fn stays_with_the_tiles_when_one_of_them_has_closed() {
        let (left, browser) = (window(2, "tiling", FULL), window(4, "floating", FULL));
        assert!(tile_before(&[&browser, &left], "w2").is_none());
    }
}
