//! How windows open and what stays in front, next to what GlazeWM does itself.
//!
//!   windland windows watch    runs as long as the bar, which starts it
//!
//! - An app opens full: alone, filling the screen below the bar. alt+v tiles it, and tiles only
//!   share the screen with other tiles. alt+f makes it small (zoom.rs). Small windows, dialogs and
//!   the apps with a `set-floating` rule in config.yaml open as they are. This needs
//!   `initial_state: "floating"` there; with "tiling" every app opens as a tile.
//! - To GlazeWM a full window is a floating one, and it brings all floating windows to the front
//!   together. So a calculator or a dialog would pull full windows over the tiles that you were
//!   looking at: they go back behind them (order.rs).
//! - After a floating window has closed, GlazeWM goes on with another floating one. When tiles are what
//!   you were looking at before, they come back instead.

use std::collections::HashSet;
use std::sync::mpsc::{Receiver, Sender, TryRecvError, channel};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::glazewm::{Client, Error, FloatingRules, Node, Rect};
use crate::zoom::{self, Origin, ZoomState, Zoomed};
use crate::{lifetime, output, settings, store};
use order::{Layers, Recent};

mod order;
mod system;

const FILE: &str = "windows.json";
const EVENTS: &str = "window_managed window_unmanaged focus_changed";
/// GlazeWM is not there, or has just stopped.
const TRY_AGAIN: Duration = Duration::from_secs(2);
/// GlazeWM puts windows in front twice, 10 ms apart, and a busy app follows later still.
const KEEP_ORDER: Duration = Duration::from_millis(200);
const LOOK_EVERY: Duration = Duration::from_millis(3);
/// The focus moves on right after a window has closed.
const CLOSED_JUST_NOW: Duration = Duration::from_millis(300);
/// Some apps put their window where it was the last time, just after they have shown it.
const LOOK_AGAIN: Duration = Duration::from_millis(400);
/// Windows that can be made bigger but are no apps: dialogs, and Explorer's "Copying 12 files".
const DIALOGS: [&str; 2] = ["#32770", "OperationStatusWindow"];

pub fn run(args: &[&str]) {
    match args {
        ["watch"] => watch(),
        _ => output::print_error("usage: windland windows watch"),
    }
}

#[derive(Debug)]
enum Event {
    /// GlazeWM is there: look at everything that is open.
    Connected,
    Opened(Node),
    Closed(String),
    Focused(Node),
}

/// The windows that were seen before, so that one you made small does not open full again when
/// the bar restarts.
#[derive(Debug, Default, Serialize, Deserialize)]
struct State {
    seen: HashSet<String>,
}

fn watch() {
    println!("{}", json!({ "ok": true }));
    lifetime::exit_with_parent();
    // Every screen has a bar, and each bar starts one of these. The next one takes over.
    system::wait_for_turn();

    let (tell, events) = channel();
    std::thread::spawn(move || listen(&tell));
    let mut desk = Desk { client: None, rules: FloatingRules::default(), state: store::read(FILE), recent: Recent::default(), closed: None, again: None };
    let mut layers: Option<(Layers, Instant)> = None;
    while let Some(event) = next(&events, layers.is_some(), desk.again.as_ref().map(|again| again.at)) {
        if let Some(event) = event {
            layers = desk.handle(event).map(|layers| (layers, Instant::now() + KEEP_ORDER));
        }
        if let Some((order, until)) = &layers {
            system::keep(order);
            if Instant::now() > *until {
                layers = None;
            }
        }
        desk.look_again();
    }
}

/// The next event; `Some(None)`: there is something else to do. None: no more will come.
fn next(events: &Receiver<Event>, is_busy: bool, at: Option<Instant>) -> Option<Option<Event>> {
    if is_busy {
        return match events.try_recv() {
            Ok(event) => Some(Some(event)),
            Err(TryRecvError::Empty) => {
                std::thread::sleep(LOOK_EVERY);
                Some(None)
            }
            Err(TryRecvError::Disconnected) => None,
        };
    }
    match at {
        Some(at) => Some(events.recv_timeout(at.saturating_duration_since(Instant::now())).ok()),
        None => events.recv().ok().map(Some),
    }
}

fn listen(tell: &Sender<Event>) {
    loop {
        // An error means that GlazeWM is not there (any more).
        let _ = pass_on_events(tell);
        std::thread::sleep(TRY_AGAIN);
    }
}

fn pass_on_events(tell: &Sender<Event>) -> Result<(), Error> {
    let mut events = Client::connect()?.subscribe(EVENTS)?;
    let _ = tell.send(Event::Connected);
    loop {
        if let Some(event) = read(events.next()?) {
            let _ = tell.send(event);
        }
    }
}

fn read(event: Value) -> Option<Event> {
    #[derive(Deserialize)]
    #[serde(tag = "eventType", rename_all = "snake_case", rename_all_fields = "camelCase")]
    enum Sent {
        WindowManaged { managed_window: Node },
        WindowUnmanaged { unmanaged_id: String },
        FocusChanged { focused_container: Node },
    }
    Some(match serde_json::from_value(event).ok()? {
        Sent::WindowManaged { managed_window } => Event::Opened(managed_window),
        Sent::WindowUnmanaged { unmanaged_id } => Event::Closed(unmanaged_id),
        Sent::FocusChanged { focused_container } => Event::Focused(focused_container),
    })
}

/// A window that has just been made full.
struct Again {
    id: String,
    at: Instant,
}

struct Desk {
    client: Option<Client>,
    rules: FloatingRules,
    state: State,
    recent: Recent,
    /// The window that was used last has closed.
    closed: Option<Instant>,
    again: Option<Again>,
}

impl Desk {
    /// Some: what has to stay behind what for a moment.
    fn handle(&mut self, event: Event) -> Option<Layers> {
        match event {
            Event::Connected => {
                self.rules = FloatingRules::load();
                let monitors = self.monitors()?;
                self.recent = Recent::of(&monitors);
                let open: HashSet<&str> = monitors.iter().flat_map(Node::windows).map(|window| window.id.as_str()).collect();
                self.state.seen.retain(|id| open.contains(id.as_str()));
                for window in monitors.iter().flat_map(Node::windows) {
                    self.welcome(window, &monitors);
                }
                None
            }
            Event::Opened(window) => {
                let monitors = self.monitors()?;
                self.welcome(&window, &monitors);
                None
            }
            Event::Closed(id) => {
                self.closed = self.recent.closed(&id).then(Instant::now);
                if self.state.seen.remove(&id) {
                    self.save();
                }
                None
            }
            Event::Focused(window) => self.focused(&window),
        }
    }

    fn focused(&mut self, window: &Node) -> Option<Layers> {
        let closed = self.closed.take().is_some_and(|at| at.elapsed() < CLOSED_JUST_NOW);
        if !window.is_window() {
            return None; // an empty workspace
        }
        let monitors = self.monitors()?;
        let monitor = monitors.iter().find(|monitor| monitor.contains(&window.id))?;
        let workspace = monitor.children.iter().find(|workspace| workspace.contains(&window.id))?;
        let windows = self.recent.sort(workspace.windows());
        if closed && let Some(tile) = order::tile_before(&windows, &window.id) {
            let focus = format!("focus --container-id {}", tile.id);
            self.ask(|client| client.run(&focus));
            return None; // that is the next event
        }
        self.recent.used(&window.id);

        // As it is now: the event may be older than what was changed since.
        let window = windows.into_iter().find(|other| other.id == window.id)?;
        if self.welcome(window, &monitors) {
            return None;
        }
        let others: Vec<&Node> = self.recent.sort(workspace.windows()).into_iter().filter(|other| other.id != window.id).collect();
        let mut layers = order::layers(window, &others, full(monitor))?;
        if layers.full.contains(&system::root_owner(window.handle)) {
            layers.tiles.clear(); // a dialog and its app belong together
        }
        Some(layers)
    }

    /// The first time that a window is there to see: an app opens full. Says whether it did.
    fn welcome(&mut self, window: &Node, monitors: &[Node]) -> bool {
        // One that starts minimized gets its turn when it is opened.
        if window.state() == "minimized" || !self.state.seen.insert(window.id.clone()) {
            return false;
        }
        self.save();
        let Some(monitor) = monitors.iter().find(|monitor| monitor.contains(&window.id)) else { return false };
        let full = full(monitor);
        if window.state() != "floating" || window.rect() == full || self.rules.floats_by_rule(window) || !is_app(window) {
            return false;
        }
        zoom::remember(&window.id, Zoomed { from: Origin::Floating, rect: window.rect() });
        self.fill(&window.id, full);
        self.again = Some(Again { id: window.id.clone(), at: Instant::now() + LOOK_AGAIN });
        true
    }

    fn fill(&mut self, id: &str, full: Rect) {
        for command in zoom::size_and_position(full) {
            self.ask(|client| client.command(id, &command));
        }
    }

    /// An app that has put its window back where it was gets full once more, unless you have made
    /// it small meanwhile.
    fn look_again(&mut self) {
        let Some(Again { id, .. }) = self.again.take_if(|again| again.at <= Instant::now()) else { return };
        let Some(monitors) = self.monitors() else { return };
        let Some(monitor) = monitors.iter().find(|monitor| monitor.contains(&id)) else { return };
        let is_small = monitor.windows().iter().any(|window| window.id == id && window.state() == "floating" && window.rect() != full(monitor));
        if is_small && store::read::<ZoomState>(zoom::FILE).contains_key(&id) {
            self.fill(&id, full(monitor));
        }
    }

    fn monitors(&mut self) -> Option<Vec<Node>> {
        #[derive(Deserialize)]
        struct Monitors {
            monitors: Vec<Node>,
        }
        self.ask(|client| client.query::<Monitors>("monitors")).map(|answer| answer.monitors)
    }

    /// Over one connection for as long as it lasts.
    fn ask<T>(&mut self, question: impl FnOnce(&mut Client) -> Result<T, Error>) -> Option<T> {
        if self.client.is_none() {
            self.client = Client::connect().ok();
        }
        match question(self.client.as_mut()?) {
            Ok(answer) => Some(answer),
            // It was understood, but for example the window is gone.
            Err(Error::GlazeWm(_)) => None,
            Err(_) => {
                self.client = None;
                None
            }
        }
    }

    fn save(&self) {
        let _ = store::write(FILE, &self.state); // the worst: a small window gets full again
    }
}

fn full(monitor: &Node) -> Rect {
    zoom::full(monitor, settings::load().zoom)
}

/// An app's own window, and no dialog or a window with a fixed size.
pub fn is_app(window: &Node) -> bool {
    !DIALOGS.contains(&window.class_name.as_deref().unwrap_or_default()) && system::can_fill_the_screen(window.handle)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_glazewm_sends() {
        let window = json!({ "type": "window", "id": "w1", "handle": 4711, "state": { "type": "floating" } });
        let opened = read(json!({ "eventType": "window_managed", "managedWindow": window }));
        assert!(matches!(opened, Some(Event::Opened(window)) if window.handle == 4711 && window.state() == "floating"));
        let closed = read(json!({ "eventType": "window_unmanaged", "unmanagedId": "w1", "unmanagedHandle": 4711 }));
        assert!(matches!(closed, Some(Event::Closed(id)) if id == "w1"));
        let focused = read(json!({ "eventType": "focus_changed", "focusedContainer": { "type": "workspace", "id": "1" } }));
        assert!(matches!(focused, Some(Event::Focused(node)) if !node.is_window()));
        assert!(read(json!({ "eventType": "something_new" })).is_none());
    }
}
