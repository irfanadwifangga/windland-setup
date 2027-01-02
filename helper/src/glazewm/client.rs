//! A tiny blocking client for GlazeWM's IPC (a WebSocket on localhost:6123).
//!
//! GlazeWM answers each text message with JSON that echoes the message it answers:
//!   -> "query focused"
//!   <- {"messageType":"client_response","clientMessage":"query focused","data":{...},"error":null}
//!
//! Blocking (std::net + tungstenite), not async: zoom and retile send a handful of messages one
//! after another and exit, so an async runtime (tokio) would only add start-up time.

use std::fmt;
use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;

use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::Value;
use tungstenite::{Message, WebSocket};

const ADDRESS: &str = "localhost:6123";
/// Never hang as a hidden process if GlazeWM does not answer (the Bun script used 3 s too).
const TIMEOUT: Duration = Duration::from_secs(3);

pub struct Client {
    socket: WebSocket<TcpStream>,
}

/// Everything that can go wrong talking to GlazeWM. One enum per module is a common Rust
/// pattern: callers can match on the kind, and `?` converts the library errors via `From`.
#[derive(Debug)]
pub enum Error {
    /// GlazeWM is not running, or not listening yet.
    Connect(std::io::Error),
    WebSocket(tungstenite::Error),
    /// GlazeWM answered something we could not read.
    Json(serde_json::Error),
    /// GlazeWM read the message and refused it, e.g. an unknown window id.
    GlazeWm(String),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Connect(error) => write!(f, "cannot reach GlazeWM IPC on {ADDRESS}: {error}"),
            Error::WebSocket(error) => write!(f, "GlazeWM IPC: {error}"),
            Error::Json(error) => write!(f, "unexpected answer from GlazeWM: {error}"),
            Error::GlazeWm(message) => write!(f, "GlazeWM: {message}"),
        }
    }
}

impl std::error::Error for Error {}

impl From<std::io::Error> for Error {
    fn from(error: std::io::Error) -> Self {
        Error::Connect(error)
    }
}

impl From<tungstenite::Error> for Error {
    fn from(error: tungstenite::Error) -> Self {
        Error::WebSocket(error)
    }
}

impl From<serde_json::Error> for Error {
    fn from(error: serde_json::Error) -> Self {
        Error::Json(error)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Reply {
    message_type: String,
    client_message: Option<String>,
    #[serde(default)]
    data: Value,
    error: Option<String>,
}

impl Client {
    pub fn connect() -> Result<Self, Error> {
        Self::connect_to(ADDRESS)
    }

    /// Separate from `connect` so tests can point it at a fake GlazeWM.
    pub fn connect_to(address: &str) -> Result<Self, Error> {
        let stream = open_tcp(address)?;
        stream.set_read_timeout(Some(TIMEOUT))?;
        stream.set_write_timeout(Some(TIMEOUT))?;
        let url = format!("ws://{address}");
        let (socket, _response) = tungstenite::client(url.as_str(), stream).map_err(|error| match error {
            tungstenite::HandshakeError::Failure(error) => Error::WebSocket(error),
            tungstenite::HandshakeError::Interrupted(_) => Error::GlazeWm("handshake interrupted".into()),
        })?;
        Ok(Client { socket })
    }

    /// `query("focused")` sends "query focused" and returns its `data`, already typed.
    pub fn query<T: DeserializeOwned>(&mut self, what: &str) -> Result<T, Error> {
        let data = self.send(&format!("query {what}"))?;
        Ok(serde_json::from_value(data)?)
    }

    /// Runs a GlazeWM command on one window: `command("1a2b…", "set-tiling")`.
    pub fn command(&mut self, window_id: &str, command: &str) -> Result<(), Error> {
        self.send(&format!("command --id {window_id} {command}"))?;
        Ok(())
    }

    /// Runs a GlazeWM command that is not about one window: `run("wm-toggle-pause")`.
    pub fn run(&mut self, command: &str) -> Result<(), Error> {
        self.send(&format!("command {command}"))?;
        Ok(())
    }

    /// Turns this connection into a stream of events: `subscribe("focus_changed window_managed")`.
    /// From here on it waits for as long as it takes, so nothing else can be asked with it.
    pub fn subscribe(mut self, events: &str) -> Result<Events, Error> {
        self.send(&format!("sub --events {events}"))?;
        self.socket.get_ref().set_read_timeout(None)?;
        Ok(Events(self.socket))
    }

    fn send(&mut self, message: &str) -> Result<Value, Error> {
        self.socket.send(Message::text(message))?;
        loop {
            // Skip anything that is not the answer to this message (events, pings).
            let Message::Text(text) = self.socket.read()? else { continue };
            let reply: Reply = serde_json::from_str(text.as_str())?;
            if reply.message_type != "client_response" || reply.client_message.as_deref() != Some(message) {
                continue;
            }
            return match reply.error {
                Some(error) => Err(Error::GlazeWm(error)),
                None => Ok(reply.data),
            };
        }
    }
}

/// What happens in GlazeWM, until it exits.
pub struct Events(WebSocket<TcpStream>);

impl Events {
    /// Waits for the next one: `{ "eventType": "focus_changed", "focusedContainer": {...} }`.
    pub fn next(&mut self) -> Result<Value, Error> {
        loop {
            let Message::Text(text) = self.0.read()? else { continue };
            let reply: Reply = serde_json::from_str(text.as_str())?;
            if reply.message_type == "event_subscription" && !reply.data.is_null() {
                return Ok(reply.data);
            }
        }
    }
}

/// `localhost` can resolve to both ::1 and 127.0.0.1; try each with a timeout.
/// IPv4 first: GlazeWM listens on 127.0.0.1 only, and on Windows a refused connection is not
/// reported at once but after ~2 s of retries, which made every alt+f wait 2 s on ::1.
fn open_tcp(address: &str) -> Result<TcpStream, std::io::Error> {
    let mut last_error = std::io::Error::other("no address");
    let mut addresses: Vec<_> = address.to_socket_addrs()?.collect();
    addresses.sort_by_key(|socket_address| !socket_address.is_ipv4()); // false (IPv4) sorts first
    for socket_address in addresses {
        match TcpStream::connect_timeout(&socket_address, TIMEOUT) {
            Ok(stream) => return Ok(stream),
            Err(error) => last_error = error,
        }
    }
    Err(last_error)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;
    use std::thread;

    /// A fake GlazeWM on a random local port: answers every message with `answer(message)`.
    fn fake_glazewm(answer: fn(&str) -> String) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap().to_string();
        thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            let mut socket = tungstenite::accept(stream).unwrap();
            while let Ok(Message::Text(text)) = socket.read() {
                // an event first, to prove the client skips it
                let event = r#"{"messageType":"event_subscription","data":{}}"#;
                socket.send(Message::text(event)).unwrap();
                socket.send(Message::text(answer(text.as_str()))).unwrap();
            }
        });
        address
    }

    #[test]
    fn returns_data_of_the_matching_reply() {
        let address = fake_glazewm(|message| {
            format!(r#"{{"messageType":"client_response","clientMessage":"{message}","data":{{"n":1}},"error":null}}"#)
        });
        let mut client = Client::connect_to(&address).unwrap();
        let data: Value = client.query("focused").unwrap();
        assert_eq!(data["n"], 1);
    }

    #[test]
    fn turns_glazewm_errors_into_err() {
        let address = fake_glazewm(|message| {
            format!(r#"{{"messageType":"client_response","clientMessage":"{message}","data":null,"error":"No window"}}"#)
        });
        let mut client = Client::connect_to(&address).unwrap();
        let result = client.command("abc", "set-tiling");
        assert!(matches!(result, Err(Error::GlazeWm(message)) if message == "No window"));
    }

    #[test]
    fn listens_to_events() {
        let address = fake_glazewm(|message| {
            assert_eq!(message, "sub --events focus_changed");
            format!(r#"{{"messageType":"client_response","clientMessage":"{message}","data":{{"subscriptionId":"1"}},"error":null}}"#)
        });
        let listener = Client::connect_to(&address).unwrap();
        let mut events = listener.subscribe("focus_changed").unwrap();
        // The fake one sends its event before each answer, and then nothing.
        events.0.send(Message::text("sub --events focus_changed")).unwrap();
        assert_eq!(events.next().unwrap(), serde_json::json!({}));
    }

    #[test]
    fn fails_fast_without_glazewm() {
        // bind then drop: nothing listens on this port any more
        let address = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().to_string();
        assert!(matches!(Client::connect_to(&address), Err(Error::Connect(_))));
    }
}
