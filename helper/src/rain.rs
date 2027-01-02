//! `windland rain now <en|id>`: whether BMKG, Indonesia's weather service, warns of heavy rain
//! where you are (settings.json: rain.place).
//!
//!   { ok, place: null }                       no place is set: nobody is asked
//!   { ok, place: "Menteng", warning: null }
//!   { ok, place: "Menteng", warning: { id, event, from, until, url } }    unix milliseconds
//!
//! BMKG lists its warnings for the next hours by region, each with the kecamatan it is for
//! (https://www.bmkg.go.id/data/cap: name BMKG as the source, at most 60 requests a minute). The
//! whole list comes here and is searched here: your kecamatan is not sent to anybody.

use std::time::Duration;

use chrono::DateTime;
use serde_json::{Value, json};

use crate::{output, settings};

const LIST: &str = "https://www.bmkg.go.id/alerts/nowcast/";
const USER_AGENT: &str = concat!("windland/", env!("CARGO_PKG_VERSION"), " (https://github.com/irfanadwifangga/windland-setup)");
const TIMEOUT: Duration = Duration::from_secs(15);

pub fn run(args: &[&str]) {
    let ["now", lang @ ("en" | "id")] = args else { return output::print_error("usage: windland rain now <en|id>") };
    let Some(place) = Place::read(&settings::load().rain.place) else { return println!("{}", json!({ "ok": true, "place": null })) };
    match warning(&place, lang) {
        Ok(warning) => println!("{}", json!({ "ok": true, "place": place.name, "warning": warning })),
        Err(error) => output::print_error(&error),
    }
}

/// "Menteng", or "Menteng, Jakarta"
struct Place {
    name: String,
    kecamatan: String,
    /// As BMKG names it in the title; empty for any. Only some names are used in more than one.
    region: String,
}

impl Place {
    fn read(text: &str) -> Option<Self> {
        let (name, region) = text.split_once(',').unwrap_or((text, ""));
        let name = name.trim();
        (!name.is_empty()).then(|| Place { name: name.into(), kecamatan: name.to_uppercase(), region: region.trim().to_uppercase() })
    }

    /// Whether this warning is for it: `title` names the region, `text` every kecamatan.
    fn is_in(&self, title: &str, text: &str) -> bool {
        title.to_uppercase().contains(&self.region) && is_named(&text.to_uppercase(), &self.kecamatan)
    }
}

/// "… KHUSUSNYA DI KUMPEH, KUMPEH ULU, MENDAHARA. …" names KUMPEH ULU, and not ULU.
fn is_named(text: &str, kecamatan: &str) -> bool {
    text.split([',', '\n']).any(|part| {
        // The last one has the rest of the text behind it.
        let part = part.split(". ").next().unwrap_or(part).trim().trim_end_matches('.');
        part.strip_suffix(kecamatan).is_some_and(|before| ["", "DI ", "IN: ", "IN ", "DAN ", "AND "].iter().any(|word| before == *word || before.ends_with(&format!(" {word}")) && !word.is_empty()))
    })
}

fn warning(place: &Place, lang: &str) -> Result<Value, String> {
    let list = get(&format!("{LIST}{lang}"))?;
    let found = list.split("<item>").skip(1).find(|item| place.is_in(&text(item, "title").unwrap_or_default(), &text(item, "description").unwrap_or_default()));
    let Some(link) = found.and_then(|item| text(item, "link")).filter(|link| link.starts_with(LIST)) else { return Ok(Value::Null) };
    details(&get(&link)?).ok_or_else(|| "bmkg.go.id: a warning without times".into())
}

/// From a warning of its own (Common Alerting Protocol).
fn details(alert: &str) -> Option<Value> {
    let time = |name: &str| Some(DateTime::parse_from_rfc3339(&text(alert, name)?).ok()?.timestamp_millis());
    Some(json!({
        "id": text(alert, "identifier")?,
        "event": text(alert, "event")?,
        "from": time("effective")?,
        "until": time("expires")?,
        "url": text(alert, "web").filter(|url| url.starts_with("https://")),
    }))
}

/// What is in the first of these elements.
fn text(xml: &str, name: &str) -> Option<String> {
    let inside = xml.split_once(&format!("<{name}>"))?.1.split_once(&format!("</{name}>"))?.0;
    let plain = [("&lt;", "<"), ("&gt;", ">"), ("&quot;", "\""), ("&apos;", "'"), ("&amp;", "&")];
    Some(plain.iter().fold(inside.trim().to_string(), |text, (code, sign)| text.replace(code, sign)))
}

fn get(url: &str) -> Result<String, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(TIMEOUT)).build().into();
    let answer = agent.get(url).header("User-Agent", USER_AGENT).call();
    answer.and_then(|mut answer| answer.body_mut().read_to_string()).map_err(|error| match error {
        ureq::Error::StatusCode(code) => format!("bmkg.go.id: HTTP {code}"),
        _ => "rain-offline".into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const TITLE: &str = "Hujan Lebat disertai Petir di Jambi";
    const TEXT: &str = "Hujan lebat disertai petir akan terjadi pada 02 January 2027, 07:15 WIB di sebagian wilayah Jambi, khususnya di KUMPEH, KUMPEH ULU, MENDAHARA, MUARA SABAK BARAT.\n Kondisi ini berpotensi menimbulkan dampak. Kondisi diperkirakan dapat berlangsung hingga 02 January 2027, 09:15 WIB.";

    #[test]
    fn finds_a_kecamatan_by_its_whole_name() {
        let is_in = |place: &str| Place::read(place).unwrap().is_in(TITLE, TEXT);
        assert!(is_in("Kumpeh, Jambi") && is_in("kumpeh ulu") && is_in("Muara Sabak Barat, jambi"));
        assert!(!is_in("Ulu, Jambi") && !is_in("Sabak Barat, Jambi") && !is_in("Muara Sabak, Jambi"));
        assert!(!is_in("Kumpeh, Riau"), "another region");
    }

    #[test]
    fn reads_the_english_list_too() {
        let text = "Thunderstorms are forecasted in parts of Jambi especially in: KUMPEH, MENDAHARA. These conditions may lead to reduced visibility.";
        let is_in = |place: &str| Place::read(place).unwrap().is_in("Thunderstorm This Morning in Jambi", text);
        assert!(is_in("Kumpeh, Jambi") && is_in("Mendahara, Jambi") && !is_in("Jambi Selatan, Jambi"));
    }

    #[test]
    fn no_place_asks_nobody() {
        assert!(Place::read("").is_none() && Place::read(" , Jakarta").is_none());
    }

    #[test]
    fn reads_when_it_rains() {
        let alert = "<alert><identifier>2.49.1</identifier><info><event>Hujan Lebat &amp; Petir</event><effective>2027-01-02T08:25:00+07:00</effective>\n<expires>2027-01-02T10:30:00+07:00</expires><web>https://nowcasting.bmkg.go.id/a.jpg</web></info></alert>";
        let read = details(alert).unwrap();
        assert_eq!(read["event"], "Hujan Lebat & Petir");
        assert_eq!(read["until"].as_i64().unwrap() - read["from"].as_i64().unwrap(), 125 * 60 * 1000);
        assert!(details("<alert></alert>").is_none());
    }
}
