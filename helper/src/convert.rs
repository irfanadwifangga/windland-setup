//! Files in another format, made by Filee (https://github.com/KnifeLemon/Filee) if it is there.
//!
//!   windland convert look <files>           see picked.rs for <files>
//!     { ok, files: [{ name, size, kind }], formats: [{ id, name }] }    ids of Filee's presets
//!   windland convert to <preset> <files>    next to the originals
//!     { ok, state: "converting", part }                                 0 to 1
//!     { ok, state: "done", files: [{ id, name, size, kind, path }], before, after }   sizes in bytes
//!   windland convert more <files>           opens them in Filee, with every format it knows

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc::{RecvTimeoutError, channel};
use std::time::Duration;

use serde::Deserialize;
use serde_json::{Value, json};

use crate::{downloads, lifetime, output, picked, results, shell};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

type Formats = &'static [(&'static str, &'static str)];
const AUDIO: Formats =
    &[("to-mp3", "MP3"), ("mp3-128", "MP3 128k"), ("to-m4a", "M4A"), ("to-flac", "FLAC"), ("to-wav", "WAV"), ("to-ogg", "OGG"), ("to-opus", "OPUS")];
const IMAGE: Formats = &[("to-jpg", "JPG"), ("to-png", "PNG"), ("to-webp", "WEBP"), ("to-avif", "AVIF"), ("to-pdf", "PDF"), ("compress-image", "smaller")];
const VIDEO: Formats =
    &[("to-mp4", "MP4"), ("mp4-720", "MP4 720p"), ("compress-video", "smaller"), ("to-mp3", "MP3"), ("to-gif", "GIF"), ("to-webm", "WEBM")];
const PDF: Formats = &[("to-png", "PNG"), ("to-jpg", "JPG"), ("to-docx", "DOCX"), ("to-txt", "TXT")];

pub fn run(args: &[&str]) {
    let (what, files) = match args {
        ["to", preset, files @ ..] => (Some(*preset), files),
        ["look" | "more", files @ ..] => (None, files),
        _ => return output::print_error("usage: windland convert look|to <preset>|more <files>"),
    };
    let paths: Vec<PathBuf> = match picked::paths(files) {
        Ok(paths) => paths.into_iter().filter(|path| path.is_file()).collect(),
        Err(error) => return output::print_error(&error),
    };
    if paths.is_empty() {
        return output::print_error("convert-nothing");
    }
    let done = match what {
        Some(preset) => to(preset, &paths),
        None if args[0] == "look" => {
            look(&paths);
            Ok(())
        }
        None => more(&paths),
    };
    if let Err(error) = done {
        output::print_error(&error);
    }
}

fn look(paths: &[PathBuf]) {
    let files: Vec<Value> = paths.iter().map(|path| picked::describe(path, &picked::name_of(path))).collect();
    let formats: Vec<Value> = formats(paths).into_iter().map(|(id, name)| json!({ "id": id, "name": name })).collect();
    println!("{}", json!({ "ok": true, "files": files, "formats": formats }));
}

pub fn has_filee() -> bool {
    folder().is_some()
}

/// What all of them can become, the likeliest first; nothing without Filee.
pub fn formats(paths: &[PathBuf]) -> Vec<(&'static str, &'static str)> {
    if folder().is_none() { Vec::new() } else { common(paths.iter().map(|path| picked::name_of(path))) }
}

fn common(names: impl Iterator<Item = String>) -> Vec<(&'static str, &'static str)> {
    let mut all: Option<Vec<_>> = None;
    for name in names {
        let extension = Path::new(&name).extension().map(|extension| extension.to_string_lossy().to_lowercase()).unwrap_or_default();
        let list = match (extension.as_str(), downloads::kind_of(&name)) {
            ("mid" | "midi", _) => &[], // notes, not sound
            ("pdf", _) => PDF,
            (_, "audio") => AUDIO,
            (_, "image") => IMAGE,
            (_, "video") => VIDEO,
            _ => &[],
        };
        let own = format!("to-{}", if extension == "jpeg" { "jpg" } else { &extension });
        let list = list.iter().copied().filter(|(id, _)| *id != own);
        all = Some(match all {
            None => list.collect(),
            Some(all) => all.into_iter().filter(|format| list.clone().any(|other| other == *format)).collect(),
        });
    }
    all.unwrap_or_default()
}

fn more(paths: &[PathBuf]) -> Result<(), String> {
    let filee = folder().ok_or("convert-missing")?.join("Filee.exe");
    let list: String = paths.iter().map(|path| format!(" \"{}\"", path.display())).collect();
    shell::execute(&filee.to_string_lossy(), Some(&format!("--convert{list}")))?;
    println!("{}", json!({ "ok": true }));
    Ok(())
}

/// Its answer with --json.
#[derive(Deserialize, Default)]
#[serde(default)]
struct Answer {
    files: Vec<Converted>,
    error: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Converted {
    outputs: Vec<PathBuf>,
    error: Option<Value>,
}

fn to(preset: &str, paths: &[PathBuf]) -> Result<(), String> {
    let program = folder().ok_or("convert-missing")?.join("filee-cli.exe");
    let mut filee = Command::new(program)
        .arg("convert")
        .args(paths)
        .args(["--preset", preset, "--json"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|error| format!("could not start Filee: {error}"))?;
    lifetime::print_line(&json!({ "ok": true, "state": "converting", "part": 0 }).to_string());

    let (mut stdout, stderr) = (filee.stdout.take().ok_or("no output")?, filee.stderr.take().ok_or("no output")?);
    let answer = std::thread::spawn(move || {
        let mut text = String::new();
        let _ = stdout.read_to_string(&mut text);
        text
    });
    let (tell, lines) = channel();
    std::thread::spawn(move || BufReader::new(stderr).lines().map_while(Result::ok).try_for_each(|line| tell.send(line)));

    let is_over = lifetime::told_to_stop();
    let mut parts = HashMap::new();
    let mut last = String::new();
    loop {
        match lines.recv_timeout(Duration::from_millis(250)) {
            Ok(line) => {
                if let Some((source, part)) = progress(&line) {
                    parts.insert(source, part);
                    let part = parts.values().sum::<f64>() / paths.len() as f64;
                    lifetime::print_if_changed(&mut last, json!({ "ok": true, "state": "converting", "part": (part * 100.0).round() / 100.0 }).to_string());
                }
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
        if is_over() {
            // With the programs it started itself, like ffmpeg.
            let _ = Command::new("taskkill").args(["/T", "/F", "/PID", &filee.id().to_string()]).creation_flags(CREATE_NO_WINDOW).output();
            return Ok(());
        }
    }
    let _ = filee.wait();
    let answer: Answer = serde_json::from_str(&answer.join().unwrap_or_default()).map_err(|_| "Filee gave no answer")?;
    let made: Vec<&PathBuf> = answer.files.iter().flat_map(|file| &file.outputs).filter(|path| path.exists()).collect();
    if made.is_empty() {
        let reason = answer.files.iter().find_map(|file| file.error.as_ref()).map(|error| error.as_str().map_or_else(|| error.to_string(), String::from));
        return Err(reason.or(answer.error).unwrap_or_else(|| "Filee made nothing".into()));
    }
    let size = |paths: &mut dyn Iterator<Item = &Path>| paths.map(|path| std::fs::metadata(path).map_or(0, |meta| meta.len())).sum::<u64>();
    let files: Vec<Value> = made
        .iter()
        .map(|path| {
            let mut file = picked::describe(path, &picked::name_of(path));
            file["id"] = results::add(path).into();
            file["path"] = path.to_string_lossy().into();
            file
        })
        .collect();
    let (before, after) = (size(&mut paths.iter().map(PathBuf::as_path)), size(&mut made.iter().map(|path| path.as_path())));
    lifetime::print_line(&json!({ "ok": true, "state": "done", "files": files, "before": before, "after": after }).to_string());
    Ok(())
}

/// {"event":"progress","source":"D:\\mix.wav","fraction":0.02}, and {"event":"file",...} when one is done.
fn progress(line: &str) -> Option<(String, f64)> {
    let event: Value = serde_json::from_str(line).ok()?;
    let part = match event["event"].as_str()? {
        "progress" => event["fraction"].as_f64()?,
        "file" => 1.0,
        _ => return None,
    };
    Some((event["source"].as_str()?.to_lowercase(), part.clamp(0.0, 1.0)))
}

/// Where Filee is: next to the `filee` command, or where its installer puts it.
fn folder() -> Option<PathBuf> {
    let command = shell::which("filee.cmd").and_then(|path| Some(path.parent()?.parent()?.to_path_buf()));
    let installed = ["ProgramFiles", "LOCALAPPDATA"].into_iter().filter_map(std::env::var_os).map(PathBuf::from);
    command
        .into_iter()
        .chain(installed.flat_map(|root| [root.join("Filee"), root.join(r"Programs\Filee")]))
        .find(|folder| folder.join("filee-cli.exe").is_file())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(files: &[&str]) -> Vec<&'static str> {
        common(files.iter().map(|name| name.to_string())).into_iter().map(|(_, name)| name).collect()
    }

    #[test]
    fn what_a_file_can_become() {
        assert_eq!(names(&["mix.wav"])[..3], ["MP3", "MP3 128k", "M4A"]);
        assert!(!names(&["mix.wav"]).contains(&"WAV"), "it is one");
        assert_eq!(names(&["photo.JPEG"])[0], "PNG");
        assert_eq!(names(&["report.pdf"]), ["PNG", "JPG", "DOCX", "TXT"]);
        for name in ["song.mid", "project.flp", "archive.zip", "README"] {
            assert!(names(&[name]).is_empty(), "{name}");
        }
    }

    #[test]
    fn what_several_can_all_become() {
        assert_eq!(names(&["a.wav", "b.mp3"])[0], "MP3 128k");
        assert_eq!(names(&["clip.mp4", "song.wav"]), ["MP3"]);
        assert!(names(&["a.wav", "b.zip"]).is_empty());
        assert!(names(&[]).is_empty());
    }

    #[test]
    fn how_far_it_is() {
        assert_eq!(progress(r#"{"event":"progress","source":"D:\\Mix.wav","fraction":0.25}"#), Some((r"d:\mix.wav".into(), 0.25)));
        assert_eq!(progress(r#"{"event":"file","source":"D:\\Mix.wav","state":"done"}"#), Some((r"d:\mix.wav".into(), 1.0)));
        assert_eq!(progress("warning: something"), None);
    }
}
