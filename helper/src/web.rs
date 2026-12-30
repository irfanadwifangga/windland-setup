//! Web search from the launcher: "g resep nasgor", "yt mixing vocal", "gh glazewm", "npm zod".
//!
//!   windland launcher web <engine> <hex query>   opens the search in the default browser
//!
//! The launcher sends the engine's name and the query as hex (like notes); the address is
//! built here from a fixed list, so the launcher can only open these four sites.

use crate::{notes, output};

/// Engine name -> search address before the query.
const ENGINES: [(&str, &str); 4] = [
    ("google", "https://www.google.com/search?q="),
    ("youtube", "https://www.youtube.com/results?search_query="),
    ("github", "https://github.com/search?type=repositories&q="),
    ("npm", "https://www.npmjs.com/search?q="),
];

pub fn run(args: &[&str]) {
    let [engine, hex] = args else { return output::print_error("usage: windland launcher web <engine> <hex query>") };
    let Some(query) = notes::decode(hex) else { return output::print_error("the query is not valid text") };
    let Some(url) = search_url(engine, &query) else { return output::print_error("unknown search engine") };
    match crate::browser::open(&url) {
        Ok(_) => println!("{}", serde_json::json!({ "ok": true })),
        Err(error) => output::print_error(&error),
    }
}

pub fn search_url(engine: &str, query: &str) -> Option<String> {
    let query = query.trim();
    if query.is_empty() {
        return None;
    }
    let base = ENGINES.iter().find(|(name, _)| *name == engine)?.1;
    Some(format!("{base}{}", encode(query)))
}

/// Percent-encoding for a query value; spaces become %20.
pub fn encode(text: &str) -> String {
    text.bytes()
        .map(|byte| match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (byte as char).to_string(),
            _ => format!("%{byte:02X}"),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_search_addresses() {
        assert_eq!(search_url("google", "resep nasgor").as_deref(), Some("https://www.google.com/search?q=resep%20nasgor"));
        assert_eq!(search_url("npm", " zod ").as_deref(), Some("https://www.npmjs.com/search?q=zod"));
        assert_eq!(search_url("youtube", "a&b=c#d").as_deref(), Some("https://www.youtube.com/results?search_query=a%26b%3Dc%23d"));
        assert_eq!(search_url("bing", "x"), None);
        assert_eq!(search_url("google", "  "), None);
    }

    #[test]
    fn encodes_utf8() {
        assert_eq!(encode("café"), "caf%C3%A9");
    }
}
