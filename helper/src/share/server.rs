//! Hands files to a phone, or takes them from one: a small web server for the local network that
//! only exists while the QR code is of use (see share.rs).
//!
//!   GET /<token>               the page the phone sees
//!   GET /<token>/f/<n>         file n, to save
//!   GET /<token>/v/<n>         file n, to play or look at on the page
//!   PUT /<token>/u?name=...    takes a file in, as the body
//!
//! What keeps it safe:
//! - Without the token (128 random bits, in the QR code only) there is nothing: no page, no name.
//!   Too many wrong ones end the session.
//! - A session gives files or takes them, never both. The phone asks for files by number, so no
//!   path ever comes from the network; the name of a file it sends is cleaned (names.rs).
//! - Files that come in never replace another one and are never opened. Windows is told that they
//!   come from the internet, so it checks a program before it runs.
//! - It answers addresses of the local network only, and only under its own address: a web page
//!   somewhere else cannot reach it through the phone's or the PC's browser.
//! - Every connection has limits: how many, how long it may say nothing, how much it may send.
//!
//! It is plain HTTP. On a network you share with others, they could read along.

use std::collections::HashMap;
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::net::{IpAddr, TcpListener, TcpStream};
use std::os::windows::io::AsRawSocket;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicUsize, Ordering};
use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, UNIX_EPOCH};

use serde::Serialize;
use windows_sys::Win32::Networking::WinSock::{POLLRDNORM, WSAPOLLFD, WSAPoll};

use super::http::{self, Method, Range, Refused, Request};
use super::names;
use super::pages::{self, Kind, Lang};

const MAX_CONNECTIONS: usize = 16;
/// Wrong tokens before it gives up.
const MAX_WRONG: u32 = 30;
/// For the request itself: a browser sends it in one go.
const PATIENCE: Duration = Duration::from_secs(10);
/// For a file: a phone asks "save this?" first, and pauses with its screen off.
const STALL: Duration = Duration::from_secs(120);
const TELL_EVERY: Duration = Duration::from_millis(250);
/// While nothing comes in: whether the session has ended.
const LOOK_EVERY: Duration = Duration::from_millis(200);
const CHUNK: usize = 64 * 1024;

/// A file to hand over.
pub struct File {
    pub path: PathBuf,
    pub name: String,
}

pub struct Limits {
    pub file_bytes: u64,
    pub files: u32,
}

pub enum Offer {
    /// The phone may fetch these.
    Files(Vec<File>),
    /// The phone may put files in this folder.
    Inbox { folder: PathBuf, limits: Limits },
}

/// What the card on the PC shows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "lowercase")]
pub enum Event {
    /// A phone has the page open.
    Opened,
    Playing { name: String },
    Moving { name: String, done: u64, total: u64 },
    /// `was`: its name on the way, when that one was already taken here.
    Done {
        name: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        was: Option<String>,
    },
    Failed { name: String },
    /// Somebody tried addresses.
    Blocked,
}

pub struct Session {
    token: String,
    offer: Offer,
    page: String,
    tell: Sender<Event>,
    /// The open connections, to cut them off at the end.
    streams: Mutex<HashMap<u64, TcpStream>>,
    connections: AtomicUsize,
    moving: AtomicUsize,
    wrong: AtomicU32,
    taken: AtomicU32,
    stopped: AtomicBool,
    last: Mutex<Instant>,
}

impl Session {
    pub fn new(token: String, offer: Offer, lang: Lang, tell: Sender<Event>) -> Arc<Self> {
        let page = match &offer {
            Offer::Files(files) => {
                let sizes = files.iter().map(|file| (file.name.as_str(), std::fs::metadata(&file.path).map_or(0, |meta| meta.len())));
                pages::files(&token, sizes, lang)
            }
            Offer::Inbox { .. } => pages::inbox(&token, lang),
        };
        Arc::new(Self {
            token,
            offer,
            page,
            tell,
            streams: Mutex::default(),
            connections: AtomicUsize::new(0),
            moving: AtomicUsize::new(0),
            wrong: AtomicU32::new(0),
            taken: AtomicU32::new(0),
            stopped: AtomicBool::new(false),
            last: Mutex::new(Instant::now()),
        })
    }

    /// Answers on this address until the session is stopped.
    pub fn listen(self: &Arc<Self>, listener: TcpListener) {
        let session = Arc::clone(self);
        std::thread::spawn(move || {
            for (number, stream) in (0u64..).zip(listener.incoming()) {
                if session.is_stopped() {
                    return;
                }
                let Ok(stream) = stream else { continue };
                let Ok(at) = stream.local_addr() else { continue };
                let connection = Counted::new(&session, |session| &session.connections);
                if session.connections.load(Ordering::SeqCst) > MAX_CONNECTIONS {
                    continue; // closes it
                }
                // Two addresses have a port each, so this is a number of its own.
                let number = u64::from(at.port()) << 32 | number;
                std::thread::spawn(move || connection.session.serve(stream, number));
            }
        });
    }

    /// Cuts every connection off, and answers no new ones. A phone that says nothing while it sends
    /// a file does not notice that: see `FromPhone`.
    pub fn stop(&self) {
        self.stopped.store(true, Ordering::SeqCst);
        for stream in lock(&self.streams).values() {
            let _ = stream.shutdown(std::net::Shutdown::Both);
        }
    }

    pub fn is_stopped(&self) -> bool {
        self.stopped.load(Ordering::SeqCst)
    }

    /// Whether a file is on its way.
    pub fn is_moving(&self) -> bool {
        self.moving.load(Ordering::SeqCst) > 0
    }

    /// Nothing is on its way, and the phone has not asked for anything for this long.
    pub fn is_idle(&self, limit: Duration) -> bool {
        self.quiet_for().is_some_and(|quiet| quiet > limit)
    }

    /// How long the phone has asked for nothing, or None while a file is on its way.
    pub fn quiet_for(&self) -> Option<Duration> {
        (!self.is_moving()).then(|| lock(&self.last).elapsed())
    }

    fn touch(&self) {
        *lock(&self.last) = Instant::now();
    }

    fn tell(&self, event: Event) {
        let _ = self.tell.send(event); // nobody listens any more: the session is ending
    }

    fn serve(self: &Arc<Self>, mut stream: TcpStream, number: u64) {
        let (Ok(peer), Ok(here), Ok(same)) = (stream.peer_addr(), stream.local_addr(), stream.try_clone()) else { return };
        if !is_nearby(peer.ip()) {
            return;
        }
        lock(&self.streams).insert(number, same);
        if self.is_stopped() {
            self.stop(); // it came in just before the others were cut off
        }
        let _ = stream.set_nodelay(true);
        let _ = stream.set_write_timeout(Some(STALL));
        let answered = read_head(&mut stream).and_then(|(head, body)| {
            let request = http::parse(&head)?;
            self.answer(&mut stream, &request, &body, &here.to_string())
        });
        let (done, patience) = match answered {
            Ok(done) => (done, PATIENCE),
            Err(Refused(status)) => {
                let _ = respond(&mut stream, status, &[], b"");
                (None, PATIENCE / 5)
            }
        };
        let is_read = hang_up(stream, patience);
        lock(&self.streams).remove(&number);
        if let Some(event) = done.filter(|_| is_read) {
            self.tell(event);
        }
    }

    /// The event it returns counts once the phone has everything.
    fn answer(self: &Arc<Self>, stream: &mut TcpStream, request: &Request, body: &[u8], here: &str) -> Result<Option<Event>, Refused> {
        if request.header("host") != Some(here) {
            return Err(Refused(400));
        }
        let mut path = request.path[1..].split('/');
        let token = path.next().unwrap_or_default();
        if self.is_stopped() || !is_same(token, &self.token) {
            self.count_wrong(token);
            return Err(Refused(404));
        }
        self.touch();
        match (&self.offer, request.method, &path.collect::<Vec<_>>()[..]) {
            (_, Method::Get | Method::Head, [] | [""]) => {
                let policy = pages::policy(&self.token);
                let headers = [("Content-Type", "text/html; charset=utf-8"), ("Content-Security-Policy", policy.as_str())];
                let content = if request.method == Method::Head { &[] } else { self.page.as_bytes() };
                respond(stream, 200, &headers, content).map_err(|_| Refused(500))?;
                Ok((request.method == Method::Get).then_some(Event::Opened))
            }
            (Offer::Files(files), Method::Get | Method::Head, [how @ ("f" | "v"), number]) => {
                let file = number.parse::<usize>().ok().and_then(|number| files.get(number)).ok_or(Refused(404))?;
                self.give(stream, request, file, *how == "f")
            }
            (Offer::Inbox { folder, limits }, Method::Put, ["u"]) => self.take(stream, request, body, here, folder, limits),
            (_, Method::Put, _) => Err(Refused(405)),
            _ => Err(Refused(404)),
        }
    }

    /// Browsers ask for icons by themselves, so only something the size of a token is a guess.
    fn count_wrong(&self, token: &str) {
        if token.len() == self.token.len() && self.wrong.fetch_add(1, Ordering::SeqCst) + 1 == MAX_WRONG {
            self.stop();
            self.tell(Event::Blocked);
        }
    }

    fn give(self: &Arc<Self>, stream: &mut TcpStream, request: &Request, file: &File, to_save: bool) -> Result<Option<Event>, Refused> {
        let kind = pages::viewable(&file.name);
        if !to_save && kind.is_none() {
            return Err(Refused(404));
        }
        let mut source = std::fs::File::open(&file.path).map_err(|_| Refused(404))?;
        let meta = source.metadata().map_err(|_| Refused(404))?;
        let size = meta.len();
        let changed = meta.modified().ok().and_then(|time| time.duration_since(UNIX_EPOCH).ok()).map_or(0, |time| time.as_millis());
        let tag = format!("\"{size:x}-{changed:x}\"");
        let is_known = request.header("if-range").is_none_or(|known| known == tag);
        let (status, first, length) = match http::range(request.header("range").filter(|_| is_known), size) {
            Range::Whole => (200, 0, size),
            Range::Part { first, last } => (206, first, last - first + 1),
            Range::Impossible => {
                let _ = respond(stream, 416, &[("Content-Range", &format!("bytes */{size}"))], b"");
                return Ok(None);
            }
        };

        let length_text = length.to_string();
        let part = format!("bytes {first}-{}/{size}", (first + length).saturating_sub(1));
        let save_as = if to_save { http::attachment(&file.name) } else { "inline".into() };
        let mut headers = vec![
            ("Content-Type", kind.map_or("application/octet-stream", |(_, kind)| kind)),
            ("Content-Length", &length_text),
            ("Content-Disposition", &save_as),
            ("Accept-Ranges", "bytes"),
            ("ETag", &tag),
        ];
        if status == 206 {
            headers.push(("Content-Range", &part));
        }
        write_head(stream, status, &headers).map_err(|_| Refused(500))?;
        if request.method == Method::Head {
            return Ok(None);
        }

        let _moving = Counted::new(self, |session| &session.moving);
        if !to_save && !matches!(kind, Some((Kind::Picture, _))) {
            self.tell(Event::Playing { name: file.name.clone() });
        }
        let mut meter = Meter::new(self, &file.name, first, size, to_save);
        let sent = source.seek(SeekFrom::Start(first)).and_then(|_| meter.copy(&mut source.take(length), stream, length));
        // Gone halfway: phones drop a download to start it again in their download manager.
        if sent.is_err() {
            let _ = stream.shutdown(std::net::Shutdown::Both);
            return Ok(None);
        }
        Ok((to_save && first + length == size).then(|| Event::Done { name: file.name.clone(), was: None }))
    }

    fn take(self: &Arc<Self>, stream: &mut TcpStream, request: &Request, body: &[u8], here: &str, folder: &Path, limits: &Limits) -> Result<Option<Event>, Refused> {
        if request.header("origin").is_some_and(|origin| origin != format!("http://{here}")) {
            return Err(Refused(403));
        }
        let total = request.content_length()?.ok_or(Refused(411))?;
        let sent_name = request.query.strip_prefix("name=").and_then(http::decode).ok_or(Refused(400))?;
        if total > limits.file_bytes {
            return Err(Refused(413));
        }
        if self.taken.fetch_add(1, Ordering::SeqCst) >= limits.files {
            return Err(Refused(403));
        }
        if request.header("expect").is_some_and(|value| value.eq_ignore_ascii_case("100-continue")) {
            stream.write_all(b"HTTP/1.1 100 Continue\r\n\r\n").map_err(|_| Refused(500))?;
        }

        let name = names::clean(&sent_name);
        let _moving = Counted::new(self, |session| &session.moving);
        let stored = Part::create(folder, &name).and_then(|(part, mut target)| {
            let early = &body[..body.len().min(usize::try_from(total).unwrap_or(usize::MAX))];
            let rest = total - early.len() as u64;
            Meter::new(self, &name, 0, total, true).copy(&mut early.chain(FromPhone { stream, session: self }.take(rest)), &mut target, total)?;
            drop(target);
            part.finish(folder, &name)
        });
        let Ok(stored) = stored else {
            self.tell(Event::Failed { name });
            return Err(Refused(500));
        };
        let answer = serde_json::json!({ "ok": true, "name": stored }).to_string();
        // The file is here, whether the phone hears about it or not.
        let _ = respond(stream, 200, &[("Content-Type", "application/json")], answer.as_bytes());
        self.tell(Event::Done { was: (stored != name).then_some(name), name: stored });
        Ok(None)
    }
}

/// Counts one up, and down again when it goes.
struct Counted {
    session: Arc<Session>,
    counter: fn(&Session) -> &AtomicUsize,
}

impl Counted {
    fn new(session: &Arc<Session>, counter: fn(&Session) -> &AtomicUsize) -> Self {
        counter(session).fetch_add(1, Ordering::SeqCst);
        Self { session: Arc::clone(session), counter }
    }
}

impl Drop for Counted {
    fn drop(&mut self) {
        (self.counter)(&self.session).fetch_sub(1, Ordering::SeqCst);
    }
}

/// What the phone sends, until the session ends. Cutting a connection off does not wake a read on it
/// that has begun, so nothing is read before there is something, and the end is looked for meanwhile.
struct FromPhone<'a> {
    stream: &'a mut TcpStream,
    session: &'a Session,
}

impl Read for FromPhone<'_> {
    fn read(&mut self, chunk: &mut [u8]) -> io::Result<usize> {
        let started = Instant::now();
        loop {
            let is_ready = is_ready(self.stream, LOOK_EVERY);
            if self.session.is_stopped() {
                return Err(io::ErrorKind::ConnectionAborted.into());
            }
            if is_ready {
                return self.stream.read(chunk);
            }
            if started.elapsed() > STALL {
                return Err(io::ErrorKind::TimedOut.into());
            }
        }
    }
}

/// Whether there is something to read, now or within this time. An error counts too: the read says
/// which one it is.
fn is_ready(stream: &TcpStream, patience: Duration) -> bool {
    let mut look = WSAPOLLFD { fd: stream.as_raw_socket() as usize, events: POLLRDNORM, revents: 0 };
    // SAFETY: there is one of them, and it lives until it returns.
    unsafe { WSAPoll(&mut look, 1, patience.as_millis() as i32) != 0 }
}

/// Copies a file and says now and then how far it is.
struct Meter<'a> {
    session: &'a Session,
    name: &'a str,
    done: u64,
    total: u64,
    /// Playing is not told piece by piece: a player jumps around.
    tells: bool,
    told: Option<Instant>,
}

impl<'a> Meter<'a> {
    fn new(session: &'a Session, name: &'a str, done: u64, total: u64, tells: bool) -> Self {
        Self { session, name, done, total, tells, told: None }
    }

    fn tell(&mut self) {
        if self.tells && self.told.is_none_or(|time| time.elapsed() >= TELL_EVERY) {
            self.told = Some(Instant::now());
            self.session.tell(Event::Moving { name: self.name.into(), done: self.done, total: self.total });
        }
    }

    /// Exactly `length` bytes, or an error.
    fn copy(&mut self, from: &mut dyn Read, to: &mut dyn Write, length: u64) -> io::Result<()> {
        let mut chunk = vec![0u8; CHUNK];
        let mut left = length;
        self.tell();
        while left > 0 {
            if self.session.is_stopped() {
                return Err(io::ErrorKind::Interrupted.into());
            }
            let count = from.read(&mut chunk)?;
            if count == 0 {
                return Err(io::ErrorKind::UnexpectedEof.into());
            }
            to.write_all(&chunk[..count])?;
            left -= count as u64;
            self.done += count as u64;
            self.session.touch();
            self.tell();
        }
        Ok(())
    }
}

/// A file that is still coming in, as "name.ext.part"; it goes away again unless it is finished.
struct Part {
    path: PathBuf,
}

impl Part {
    fn create(folder: &Path, name: &str) -> io::Result<(Self, std::fs::File)> {
        first_free(folder, &format!("{name}.part"), |path| std::fs::File::create_new(path)).map(|(path, file)| (Self { path }, file))
    }

    /// Gives it its name, or the next free one. Returns that.
    fn finish(self, folder: &Path, name: &str) -> io::Result<String> {
        // A second name for the same file fails when that name is taken, where a rename would
        // replace what is there. Only a drive that cannot do that (a USB stick) is looked at first.
        let (path, ()) = first_free(folder, name, |path| match std::fs::hard_link(&self.path, path) {
            Err(error) if error.kind() != io::ErrorKind::AlreadyExists && !path.exists() => std::fs::rename(&self.path, path),
            Err(_) => Err(io::ErrorKind::AlreadyExists.into()),
            linked => linked,
        })?;
        mark_as_download(&path);
        Ok(path.file_name().unwrap_or_default().to_string_lossy().into_owned())
    }
}

impl Drop for Part {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

/// Tries name.ext, "name (2).ext", ... until `make` finds one that is not taken.
fn first_free<T>(folder: &Path, name: &str, mut make: impl FnMut(&Path) -> io::Result<T>) -> io::Result<(PathBuf, T)> {
    for n in 1..10_000 {
        let path = folder.join(names::numbered(name, n));
        match make(&path) {
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            made => return made.map(|made| (path, made)),
        }
    }
    Err(io::ErrorKind::AlreadyExists.into())
}

/// What browsers do too: Windows then asks before it runs a program from there.
fn mark_as_download(path: &Path) {
    if cfg!(windows) {
        let mut stream = path.as_os_str().to_os_string();
        stream.push(":Zone.Identifier");
        let _ = std::fs::write(stream, "[ZoneTransfer]\r\nZoneId=3\r\n"); // not on every kind of drive
    }
}

fn lock<T>(shared: &Mutex<T>) -> MutexGuard<'_, T> {
    shared.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The local network, or this PC.
fn is_nearby(ip: IpAddr) -> bool {
    matches!(ip, IpAddr::V4(ip) if ip.is_private() || ip.is_loopback())
}

/// Takes as long for a wrong first letter as for a wrong last one.
fn is_same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |differences, (a, b)| differences | (a ^ b)) == 0
}

/// The request up to its empty line, and what of its body came along.
fn read_head(stream: &mut TcpStream) -> Result<(Vec<u8>, Vec<u8>), Refused> {
    let deadline = Instant::now() + PATIENCE;
    let mut got = Vec::new();
    let mut chunk = [0u8; 2048];
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() || stream.set_read_timeout(Some(left)).is_err() {
            return Err(Refused(408));
        }
        let count = stream.read(&mut chunk).map_err(|_| Refused(408))?;
        if count == 0 {
            return Err(Refused(400));
        }
        got.extend_from_slice(&chunk[..count]);
        if let Some(at) = got.windows(4).position(|four| four == b"\r\n\r\n") {
            let body = got.split_off(at + 4);
            return if got.len() > http::MAX_HEAD { Err(Refused(431)) } else { Ok((got, body)) };
        }
        if got.len() > http::MAX_HEAD {
            return Err(Refused(431));
        }
    }
}

fn write_head(stream: &mut TcpStream, status: u16, headers: &[(&str, &str)]) -> io::Result<()> {
    let mut head = format!(
        "HTTP/1.1 {status} {}\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n",
        reason(status)
    );
    for (name, value) in headers {
        head.push_str(&format!("{name}: {value}\r\n"));
    }
    head.push_str("\r\n");
    stream.write_all(head.as_bytes())
}

fn respond(stream: &mut TcpStream, status: u16, headers: &[(&str, &str)], content: &[u8]) -> io::Result<()> {
    let length = content.len().to_string();
    write_head(stream, status, &[headers, &[("Content-Length", length.as_str())]].concat())?;
    stream.write_all(content)
}

fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        206 => "Partial Content",
        400 => "Bad Request",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        408 => "Request Timeout",
        411 => "Length Required",
        413 => "Content Too Large",
        416 => "Range Not Satisfiable",
        431 => "Request Header Fields Too Large",
        505 => "HTTP Version Not Supported",
        _ => "Internal Server Error",
    }
}

/// Says that this was all and waits until the phone has read it. False when it went away first.
fn hang_up(mut stream: TcpStream, patience: Duration) -> bool {
    if stream.shutdown(std::net::Shutdown::Write).is_err() {
        return false;
    }
    let _ = stream.set_read_timeout(Some(patience));
    let mut ignored = [0u8; 4096];
    // It may still be sending a body that was refused: listen for a while, or it never sees why.
    for _ in 0..256 {
        match stream.read(&mut ignored) {
            Ok(0) => return true,
            Ok(_) => {}
            Err(error) => return matches!(error.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut),
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::{SocketAddr, TcpListener, TcpStream};
    use std::path::PathBuf;
    use std::sync::mpsc::{Receiver, channel};
    use std::time::Duration;

    use super::*;
    use crate::share::pages::Lang;

    const TOKEN: &str = "abcdefghijklmnopqrstuv";

    struct Running {
        session: Arc<Session>,
        at: SocketAddr,
        events: Receiver<Event>,
        folder: PathBuf,
    }

    impl Drop for Running {
        fn drop(&mut self) {
            self.session.stop();
            let _ = std::fs::remove_dir_all(&self.folder);
        }
    }

    /// A folder of its own for each test, and a session on this PC only.
    fn run(name: &str, offer: impl FnOnce(&Path) -> Offer) -> Running {
        let folder = std::env::temp_dir().join(format!("windland-share-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let (tell, events) = channel();
        let session = Session::new(TOKEN.into(), offer(&folder), Lang::En, tell);
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let at = listener.local_addr().unwrap();
        session.listen(listener);
        Running { session, at, events, folder }
    }

    fn file(folder: &Path, name: &str, content: &[u8]) -> File {
        let path = folder.join(name);
        std::fs::write(&path, content).unwrap();
        File { path, name: name.into() }
    }

    fn inbox(folder: &Path) -> Offer {
        Offer::Inbox { folder: folder.into(), limits: Limits { file_bytes: 1000, files: 5 } }
    }

    struct Answer {
        status: u16,
        head: String,
        body: Vec<u8>,
    }

    impl Answer {
        fn header(&self, name: &str) -> Option<&str> {
            self.head.lines().filter_map(|line| line.split_once(": ")).find(|(key, _)| key.eq_ignore_ascii_case(name)).map(|(_, value)| value)
        }
    }

    fn raw(at: SocketAddr, request: &[u8]) -> Answer {
        let mut stream = TcpStream::connect(at).unwrap();
        stream.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        stream.write_all(request).unwrap();
        read_answer(&mut stream)
    }

    fn read_answer(stream: &mut TcpStream) -> Answer {
        let mut all = Vec::new();
        stream.read_to_end(&mut all).unwrap();
        let end = all.windows(4).position(|four| four == b"\r\n\r\n").expect("a head") + 4;
        let head = String::from_utf8(all[..end].to_vec()).unwrap();
        Answer { status: head[9..12].parse().unwrap(), head, body: all[end..].to_vec() }
    }

    fn ask(at: SocketAddr, line: &str, more: &str) -> Answer {
        raw(at, format!("{line} HTTP/1.1\r\nHost: {at}\r\n{more}\r\n").as_bytes())
    }

    fn put(at: SocketAddr, name: &str, body: &[u8]) -> Answer {
        let mut request = format!("PUT /{TOKEN}/u?name={name} HTTP/1.1\r\nHost: {at}\r\nContent-Length: {}\r\n\r\n", body.len()).into_bytes();
        request.extend_from_slice(body);
        raw(at, &request)
    }

    fn wait(events: &Receiver<Event>, wanted: &Event) {
        loop {
            let event = events.recv_timeout(Duration::from_secs(5)).unwrap_or_else(|_| panic!("no {wanted:?}"));
            if event == *wanted {
                return;
            }
        }
    }

    #[test]
    fn hands_over_a_file() {
        let content: Vec<u8> = (0..200_000u32).map(|i| (i % 251) as u8).collect();
        let run = run("send", |folder| Offer::Files(vec![file(folder, "mix v3 <final>.wav".replace(['<', '>'], "").as_str(), &content)]));
        let page = ask(run.at, &format!("GET /{TOKEN}"), "");
        assert_eq!(page.status, 200);
        let html = String::from_utf8(page.body).unwrap();
        assert!(html.contains("mix v3 final.wav") && html.contains(&format!("/{TOKEN}/f/0")));
        wait(&run.events, &Event::Opened);

        let whole = ask(run.at, &format!("GET /{TOKEN}/f/0"), "");
        assert_eq!((whole.status, whole.body.len()), (200, content.len()));
        assert!(whole.body == content);
        assert!(whole.header("content-disposition").unwrap().starts_with("attachment; filename=\"mix v3 final.wav\""));
        assert_eq!(whole.header("x-content-type-options"), Some("nosniff"));
        wait(&run.events, &Event::Done { name: "mix v3 final.wav".into(), was: None });

        let head = ask(run.at, &format!("HEAD /{TOKEN}/f/0"), "");
        assert_eq!((head.status, head.body.len(), head.header("content-length")), (200, 0, Some("200000")));
    }

    #[test]
    fn plays_a_part_of_it() {
        let run = run("range", |folder| Offer::Files(vec![file(folder, "a.mp3", b"0123456789"), file(folder, "b.svg", b"<svg/>")]));
        let part = ask(run.at, &format!("GET /{TOKEN}/v/0"), "Range: bytes=2-4\r\n");
        assert_eq!((part.status, part.body.as_slice()), (206, b"234".as_slice()));
        assert_eq!(part.header("content-range"), Some("bytes 2-4/10"));
        assert_eq!(part.header("content-type"), Some("audio/mpeg"));
        let tag = part.header("etag").unwrap().to_string();
        // The same file goes on where it stopped; a changed one starts over.
        assert_eq!(ask(run.at, &format!("GET /{TOKEN}/f/0"), &format!("Range: bytes=8-\r\nIf-Range: {tag}\r\n")).body, b"89");
        assert_eq!(ask(run.at, &format!("GET /{TOKEN}/f/0"), "Range: bytes=8-\r\nIf-Range: \"old\"\r\n").body, b"0123456789");
        let past = ask(run.at, &format!("GET /{TOKEN}/v/0"), "Range: bytes=10-\r\n");
        assert_eq!((past.status, past.header("content-range")), (416, Some("bytes */10")));
        // A picture that can hold scripts is for downloading only.
        assert_eq!(ask(run.at, &format!("GET /{TOKEN}/v/1"), "").status, 404);
        assert_eq!(ask(run.at, &format!("GET /{TOKEN}/f/1"), "").status, 200);
    }

    #[test]
    fn nothing_without_the_address_from_the_code() {
        let run = run("token", |folder| Offer::Files(vec![file(folder, "a.txt", b"secret")]));
        for path in ["/", "/f/0", "/abcdefghijklmnopqrstuw/f/0", "/ABCDEFGHIJKLMNOPQRSTUV/f/0", "/favicon.ico"] {
            assert_eq!(ask(run.at, &format!("GET {path}"), "").status, 404, "{path}");
        }
        for path in ["f/1", "f/-1", "f/0/..", "f/../f/0", "f/..%2f..%2fa", "f", "u", "x/0"] {
            assert_eq!(ask(run.at, &format!("GET /{TOKEN}/{path}"), "").status, 404, "{path}");
        }
        // Another name for this address: a web page trying to reach it through the browser.
        assert_eq!(raw(run.at, format!("GET /{TOKEN}/f/0 HTTP/1.1\r\nHost: evil.example\r\n\r\n").as_bytes()).status, 400);
        assert_eq!(raw(run.at, format!("GET /{TOKEN}/f/0 HTTP/1.1\r\n\r\n").as_bytes()).status, 400);
        assert_eq!(raw(run.at, format!("GET /{TOKEN}/{} HTTP/1.1\r\n\r\n", "a".repeat(9000)).as_bytes()).status, 431);
        // Files go one way only.
        assert_eq!(put(run.at, "b.txt", b"hello").status, 405);
        assert_eq!(std::fs::read_dir(&run.folder).unwrap().count(), 1);
    }

    #[test]
    fn guessing_ends_it() {
        let run = run("guess", |folder| Offer::Files(vec![file(folder, "a.txt", b"secret")]));
        for i in 1..MAX_WRONG {
            assert_eq!(ask(run.at, &format!("GET /{i:0>22}"), "").status, 404);
        }
        assert!(!run.session.is_stopped());
        // The last one is cut off without an answer.
        let mut stream = TcpStream::connect(run.at).unwrap();
        stream.write_all(format!("GET /{} HTTP/1.1\r\nHost: {}\r\n\r\n", "x".repeat(22), run.at).as_bytes()).unwrap();
        wait(&run.events, &Event::Blocked);
        // The right address is no use any more either.
        let late = TcpStream::connect(run.at).and_then(|mut stream| {
            stream.set_read_timeout(Some(Duration::from_secs(2)))?;
            stream.write_all(format!("GET /{TOKEN}/f/0 HTTP/1.1\r\nHost: {}\r\n\r\n", run.at).as_bytes())?;
            let mut answer = Vec::new();
            stream.read_to_end(&mut answer)?;
            Ok(answer)
        });
        assert!(!late.unwrap_or_default().windows(6).any(|six| six == b"secret"));
        assert!(run.session.is_stopped());
    }

    #[test]
    fn takes_files_in() {
        let run = run("receive", inbox);
        let page = ask(run.at, &format!("GET /{TOKEN}"), "");
        assert!(String::from_utf8(page.body).unwrap().contains("type=\"file\""));
        let first = put(run.at, "IMG%201.jpg", b"first");
        assert_eq!((first.status, String::from_utf8(first.body).unwrap().as_str()), (200, r#"{"ok":true,"name":"IMG 1.jpg"}"#));
        wait(&run.events, &Event::Done { name: "IMG 1.jpg".into(), was: None });
        // Phones call every photo the same: nothing is ever replaced.
        put(run.at, "IMG%201.jpg", b"second");
        put(run.at, "..%2F..%2Fevil.bat", b"x");
        put(run.at, "empty.txt", b"");
        let read = |name: &str| std::fs::read(run.folder.join(name)).unwrap();
        assert_eq!((read("IMG 1.jpg"), read("IMG 1 (2).jpg")), (b"first".to_vec(), b"second".to_vec()));
        assert_eq!((read("evil.bat"), read("empty.txt")), (b"x".to_vec(), b"".to_vec()));
        assert_eq!(std::fs::read_dir(&run.folder).unwrap().count(), 4);
        // Files go one way only.
        assert_eq!(ask(run.at, &format!("GET /{TOKEN}/f/0"), "").status, 404);
    }

    #[test]
    fn keeps_to_the_limits() {
        let run = run("limits", inbox);
        assert_eq!(put(run.at, "big.bin", &[0; 1001]).status, 413);
        assert_eq!(ask(run.at, &format!("PUT /{TOKEN}/u?name=a"), "").status, 411);
        assert_eq!(ask(run.at, &format!("PUT /{TOKEN}/u"), "Content-Length: 0\r\n").status, 400); // no name
        let other = format!("PUT /{TOKEN}/u?name=a HTTP/1.1\r\nHost: {}\r\nOrigin: http://evil.example\r\nContent-Length: 1\r\n\r\nx", run.at);
        assert_eq!(raw(run.at, other.as_bytes()).status, 403);
        for i in 0..5 {
            assert_eq!(put(run.at, &format!("{i}.txt"), b"x").status, 200);
        }
        assert_eq!(put(run.at, "6.txt", b"x").status, 403);
        assert_eq!(std::fs::read_dir(&run.folder).unwrap().count(), 5);
    }

    #[test]
    fn a_broken_upload_leaves_nothing() {
        let run = run("broken", inbox);
        let mut stream = TcpStream::connect(run.at).unwrap();
        stream.write_all(format!("PUT /{TOKEN}/u?name=half.bin HTTP/1.1\r\nHost: {}\r\nContent-Length: 900\r\n\r\nonly this", run.at).as_bytes()).unwrap();
        // It is there under another name while it comes in.
        let names = || std::fs::read_dir(&run.folder).unwrap().map(|entry| entry.unwrap().file_name().into_string().unwrap()).collect::<Vec<_>>();
        for _ in 0..50 {
            if !names().is_empty() {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        assert_eq!(names(), ["half.bin.part"]);
        drop(stream);
        wait(&run.events, &Event::Failed { name: "half.bin".into() });
        assert!(names().is_empty());
    }

    #[test]
    fn stopping_ends_what_is_stuck() {
        let run = run("stop", inbox);
        let mut stream = TcpStream::connect(run.at).unwrap();
        stream.write_all(format!("PUT /{TOKEN}/u?name=stuck.bin HTTP/1.1\r\nHost: {}\r\nContent-Length: 900\r\n\r\nand then nothing", run.at).as_bytes()).unwrap();
        wait(&run.events, &Event::Moving { name: "stuck.bin".into(), done: 0, total: 900 });
        std::thread::sleep(Duration::from_millis(100)); // it waits for more now
        run.session.stop();
        for _ in 0..50 {
            if !run.session.is_moving() {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(!run.session.is_moving());
        assert_eq!(std::fs::read_dir(&run.folder).unwrap().count(), 0);
    }

    #[test]
    fn idle_only_when_nothing_moves() {
        let run = run("idle", inbox);
        assert!(!run.session.is_idle(Duration::from_secs(60)));
        std::thread::sleep(Duration::from_millis(30));
        assert!(run.session.is_idle(Duration::from_millis(20)));
        let mut stream = TcpStream::connect(run.at).unwrap();
        stream.write_all(format!("PUT /{TOKEN}/u?name=slow.bin HTTP/1.1\r\nHost: {}\r\nContent-Length: 900\r\n\r\n", run.at).as_bytes()).unwrap();
        wait(&run.events, &Event::Moving { name: "slow.bin".into(), done: 0, total: 900 });
        std::thread::sleep(Duration::from_millis(30));
        assert!(!run.session.is_idle(Duration::from_millis(20)));
    }
}
