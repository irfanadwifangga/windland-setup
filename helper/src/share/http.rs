//! The part of HTTP/1.1 that a phone's browser needs to fetch or send a file: GET, HEAD and PUT,
//! one request per connection, single byte ranges (audio players ask for them). Strict on
//! purpose: this listens on the network, so what looks odd is refused instead of guessed at.

/// The request line and the headers together may not be longer.
pub const MAX_HEAD: usize = 8 * 1024;
/// Sent twice, these could mean two things.
const ONCE: [&str; 5] = ["host", "origin", "content-length", "range", "if-range"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Method {
    Get,
    Head,
    Put,
}

/// A request that is not answered, and the status it gets instead.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Refused(pub u16);

#[derive(Debug, PartialEq, Eq)]
pub struct Request {
    pub method: Method,
    /// Without the query, and still percent-encoded.
    pub path: String,
    pub query: String,
    /// Names in lower case.
    headers: Vec<(String, String)>,
}

impl Request {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(key, _)| key == name).map(|(_, value)| value.as_str())
    }

    pub fn content_length(&self) -> Result<Option<u64>, Refused> {
        let Some(value) = self.header("content-length") else { return Ok(None) };
        number(value).map(Some).ok_or(Refused(400))
    }
}

/// Digits only: `str::parse` would also take "+5".
fn number(text: &str) -> Option<u64> {
    text.bytes().all(|byte| byte.is_ascii_digit()).then(|| text.parse().ok()).flatten()
}

/// `head` is the request up to and including its first empty line.
pub fn parse(head: &[u8]) -> Result<Request, Refused> {
    let text = std::str::from_utf8(head).ok().and_then(|text| text.strip_suffix("\r\n\r\n")).ok_or(Refused(400))?;
    let mut lines = text.split("\r\n");
    let odd = |line: &str| line.chars().any(|c| c.is_control() && c != '\t');

    let request_line = lines.next().unwrap_or_default();
    let [method, target, version] = request_line.split(' ').collect::<Vec<_>>()[..] else { return Err(Refused(400)) };
    if !target.starts_with('/') || !target.bytes().all(|byte| byte.is_ascii_graphic()) {
        return Err(Refused(400));
    }
    if version != "HTTP/1.1" && version != "HTTP/1.0" {
        return Err(Refused(505));
    }

    let mut headers: Vec<(String, String)> = Vec::new();
    for line in lines {
        let (name, value) = line.split_once(':').ok_or(Refused(400))?;
        let is_name = !name.is_empty() && name.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_');
        let name = name.to_ascii_lowercase();
        if !is_name || odd(value) || (ONCE.contains(&name.as_str()) && headers.iter().any(|(key, _)| *key == name)) {
            return Err(Refused(400));
        }
        if name == "transfer-encoding" {
            return Err(Refused(411)); // say how long it is
        }
        headers.push((name, value.trim_matches([' ', '\t']).to_string()));
    }

    let method = match method {
        "GET" => Method::Get,
        "HEAD" => Method::Head,
        "PUT" => Method::Put,
        _ => return Err(Refused(405)),
    };
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    Ok(Request { method, path: path.into(), query: query.into(), headers })
}

#[derive(Debug, PartialEq, Eq)]
pub enum Range {
    Whole,
    /// Both included.
    Part { first: u64, last: u64 },
    Impossible,
}

/// What a `Range` header asks of a file of `size` bytes. Something it does not understand, like
/// several parts at once, gets the whole file: that is always allowed.
pub fn range(header: Option<&str>, size: u64) -> Range {
    let Some((from, to)) = header.and_then(|value| value.strip_prefix("bytes=")).and_then(|value| value.split_once('-')) else {
        return Range::Whole;
    };
    let typed = |text: &str| if text.is_empty() { None } else { number(text) };
    match (typed(from), typed(to)) {
        (Some(first), _) if first >= size && (to.is_empty() || typed(to).is_some()) => Range::Impossible,
        (Some(first), None) if to.is_empty() => Range::Part { first, last: size - 1 },
        (Some(first), Some(last)) if first <= last => Range::Part { first, last: last.min(size - 1) },
        (None, Some(count)) if from.is_empty() => {
            if count == 0 || size == 0 {
                Range::Impossible
            } else {
                Range::Part { first: size.saturating_sub(count), last: size - 1 }
            }
        }
        _ => Range::Whole,
    }
}

/// Percent-encodes everything but letters, digits and "-._~".
pub fn encode(text: &str) -> String {
    let mut out = String::new();
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || b"-._~".contains(&byte) {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

pub fn decode(text: &str) -> Option<String> {
    let mut out = Vec::new();
    let mut bytes = text.bytes();
    while let Some(byte) = bytes.next() {
        if byte != b'%' {
            out.push(byte);
            continue;
        }
        let mut digit = || (bytes.next()? as char).to_digit(16);
        out.push((digit()? * 16 + digit()?) as u8);
    }
    String::from_utf8(out).ok()
}

/// "Save this as": plain letters for old browsers, the whole name for the others.
pub fn attachment(name: &str) -> String {
    let plain: String = name
        .chars()
        .map(|c| if (c.is_ascii_graphic() && !matches!(c, '"' | '\\' | '%')) || c == ' ' { c } else { '_' })
        .collect();
    format!("attachment; filename=\"{plain}\"; filename*=UTF-8''{}", encode(name))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn get(text: &str) -> Result<Request, Refused> {
        parse(text.replace('\n', "\r\n").as_bytes())
    }

    #[test]
    fn reads_what_a_browser_sends() {
        let request = get("GET /abc/f/0?name=a%20b HTTP/1.1\nHost: 192.168.1.20:5000\nRange: bytes=0-1 \nAccept: */*\n\n").unwrap();
        assert_eq!(request.method, Method::Get);
        assert_eq!((request.path.as_str(), request.query.as_str()), ("/abc/f/0", "name=a%20b"));
        assert_eq!(request.header("host"), Some("192.168.1.20:5000"));
        assert_eq!(request.header("range"), Some("bytes=0-1"));
        assert_eq!(request.header("cookie"), None);
        assert_eq!(get("HEAD / HTTP/1.0\n\n").unwrap().method, Method::Head);
    }

    #[test]
    fn refuses_what_looks_odd() {
        let status = |text: &str| get(text).unwrap_err().0;
        assert_eq!(status("GET / HTTP/1.1\nHost: a\n"), 400); // no empty line
        assert_eq!(status("GET  / HTTP/1.1\n\n"), 400); // two spaces
        assert_eq!(status("GET http://evil/ HTTP/1.1\n\n"), 400);
        assert_eq!(status("GET /\u{1} HTTP/1.1\n\n"), 400);
        assert_eq!(status("GET / HTTP/1.1\nHost : a\n\n"), 400); // a space before the colon
        assert_eq!(status("GET / HTTP/1.1\n folded: a\n\n"), 400);
        assert_eq!(status("GET / HTTP/1.1\nHost: a\nHost: b\n\n"), 400);
        assert_eq!(status("PUT / HTTP/1.1\nContent-Length: 5\nContent-Length: 6\n\n"), 400);
        assert_eq!(status("PUT / HTTP/1.1\nTransfer-Encoding: chunked\n\n"), 411);
        assert_eq!(status("DELETE / HTTP/1.1\n\n"), 405);
        assert_eq!(status("GET / HTTP/2.0\n\n"), 505);
        assert_eq!(parse(b"GET / HTTP/1.1\r\nA: b\nC: d\r\n\r\n").unwrap_err().0, 400); // a lone line feed
        assert_eq!(parse(b"GET / HTTP/1.1\r\nA: \xff\r\n\r\n").unwrap_err().0, 400);
    }

    #[test]
    fn reads_the_length_of_a_body() {
        let length = |value: &str| get(&format!("PUT / HTTP/1.1\nContent-Length: {value}\n\n")).unwrap().content_length();
        assert_eq!(length("0"), Ok(Some(0)));
        assert_eq!(length("1234"), Ok(Some(1234)));
        for odd in ["-1", "+5", "0x10", "1 2", "99999999999999999999999", ""] {
            assert_eq!(length(odd), Err(Refused(400)), "{odd}");
        }
        assert_eq!(get("PUT / HTTP/1.1\n\n").unwrap().content_length(), Ok(None));
    }

    #[test]
    fn finds_the_part_a_player_asks_for() {
        assert_eq!(range(None, 100), Range::Whole);
        assert_eq!(range(Some("bytes=0-1"), 100), Range::Part { first: 0, last: 1 }); // Safari asks this first
        assert_eq!(range(Some("bytes=90-"), 100), Range::Part { first: 90, last: 99 });
        assert_eq!(range(Some("bytes=90-500"), 100), Range::Part { first: 90, last: 99 });
        assert_eq!(range(Some("bytes=-10"), 100), Range::Part { first: 90, last: 99 });
        assert_eq!(range(Some("bytes=-500"), 100), Range::Part { first: 0, last: 99 });
        assert_eq!(range(Some("bytes=100-"), 100), Range::Impossible);
        assert_eq!(range(Some("bytes=-0"), 100), Range::Impossible);
        assert_eq!(range(Some("bytes=0-"), 0), Range::Impossible);
        // Not understood: the whole file is always a right answer.
        for odd in ["bytes=5-2", "bytes=0-1,5-6", "items=0-1", "bytes=a-b", "bytes=", "bytes=--5"] {
            assert_eq!(range(Some(odd), 100), Range::Whole, "{odd}");
        }
    }

    #[test]
    fn names_survive_the_trip() {
        for name in ["a b.wav", "ミセカイ (mix v3).wav", "100% — “final”.mp3", "a+b&c=d?.txt"] {
            assert_eq!(decode(&encode(name)).as_deref(), Some(name));
        }
        assert_eq!(encode("a b/é"), "a%20b%2F%C3%A9");
        for odd in ["%", "%2", "%zz", "%ff"] {
            assert_eq!(decode(odd), None, "{odd}");
        }
        assert_eq!(attachment("Mix \"v3\" é.wav"), "attachment; filename=\"Mix _v3_ _.wav\"; filename*=UTF-8''Mix%20%22v3%22%20%C3%A9.wav");
    }
}
