//! The pages a phone sees after scanning the code: files to fetch, or a button to send some.
//! Plain HTML with a little script, in the launcher's language and the bar's colors.

/// What a browser can play or show by itself. No SVG: that can hold scripts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Audio,
    Video,
    Picture,
}

pub fn viewable(name: &str) -> Option<(Kind, &'static str)> {
    let extension = name.rsplit_once('.').map(|(_, extension)| extension.to_ascii_lowercase())?;
    Some(match extension.as_str() {
        "mp3" => (Kind::Audio, "audio/mpeg"),
        "wav" => (Kind::Audio, "audio/wav"),
        "flac" => (Kind::Audio, "audio/flac"),
        "m4a" => (Kind::Audio, "audio/mp4"),
        "aac" => (Kind::Audio, "audio/aac"),
        "ogg" | "opus" => (Kind::Audio, "audio/ogg"),
        "mp4" | "m4v" => (Kind::Video, "video/mp4"),
        "webm" => (Kind::Video, "video/webm"),
        "mov" => (Kind::Video, "video/quicktime"),
        "jpg" | "jpeg" => (Kind::Picture, "image/jpeg"),
        "png" => (Kind::Picture, "image/png"),
        "gif" => (Kind::Picture, "image/gif"),
        "webp" => (Kind::Picture, "image/webp"),
        "avif" => (Kind::Picture, "image/avif"),
        _ => return None,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Lang {
    En,
    Id,
}

impl Lang {
    pub fn named(name: &str) -> Option<Self> {
        match name {
            "en" => Some(Self::En),
            "id" => Some(Self::Id),
            _ => None,
        }
    }

    fn code(self) -> &'static str {
        match self {
            Self::En => "en",
            Self::Id => "id",
        }
    }

    fn pick(self, en: &'static str, id: &'static str) -> &'static str {
        match self {
            Self::En => en,
            Self::Id => id,
        }
    }
}

/// The page may load its own files and run its own script (the one with the token), nothing else.
pub fn policy(token: &str) -> String {
    format!(
        "default-src 'none'; img-src 'self' data:; media-src 'self'; connect-src 'self'; \
         style-src 'nonce-{token}'; script-src 'nonce-{token}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    )
}

pub fn files<'a>(token: &str, files: impl Iterator<Item = (&'a str, u64)>, lang: Lang) -> String {
    let save = lang.pick("Download", "Download");
    let cards: String = files
        .enumerate()
        .map(|(number, (name, size))| {
            let source = format!("/{token}/v/{number}");
            let view = match viewable(name) {
                Some((Kind::Audio, _)) => format!("<audio controls preload=\"metadata\" src=\"{source}\"></audio>"),
                Some((Kind::Video, _)) => format!("<video controls playsinline preload=\"metadata\" src=\"{source}\"></video>"),
                Some((Kind::Picture, _)) => format!("<img alt=\"\" loading=\"lazy\" src=\"{source}\">"),
                None => String::new(),
            };
            format!(
                "<section><b>{}</b><small>{}</small>{view}<a class=\"button\" href=\"/{token}/f/{number}\" download>{save}</a></section>",
                escape(name),
                readable(size, lang)
            )
        })
        .collect();
    let title = lang.pick("From your PC", "Dari PC");
    let hint = lang.pick("This page stops working when the PC stops sharing.", "Halaman ini mati begitu PC-nya berhenti berbagi.");
    page(token, lang, title, &format!("{cards}<p>{hint}</p>"), "")
}

pub fn inbox(token: &str, lang: Lang) -> String {
    let title = lang.pick("Send to your PC", "Kirim ke PC");
    let body = format!(
        "<p>{}</p><label class=\"button\" for=\"pick\">{}</label><input id=\"pick\" type=\"file\" multiple><div id=\"list\"></div>",
        lang.pick("Pick photos or files. They go to the Downloads folder.", "Pilih foto atau file. Masuknya ke folder Download."),
        lang.pick("Pick files", "Pilih file"),
    );
    let words = serde_json::json!({
        "waiting": lang.pick("Waiting", "Ngantri"),
        "done": lang.pick("Sent", "Terkirim"),
        "failed": lang.pick("Did not arrive", "Gagal terkirim"),
        "again": lang.pick("Try again", "Coba lagi"),
    });
    let script = format!("const url = '/{token}/u', words = {words};\n{UPLOAD}");
    page(token, lang, title, &body, &script)
}

/// Sends the picked files one after the other, and shows how far each is.
const UPLOAD: &str = r"
const pick = document.getElementById('pick'), list = document.getElementById('list'), queue = [];
let busy = false;
const add = (parent, tag, text = '') => { const made = document.createElement(tag); made.textContent = text; parent.append(made); return made; };
pick.addEventListener('change', () => {
  for (const file of pick.files) {
    const row = add(list, 'section');
    add(row, 'b', file.name);
    const state = add(row, 'small', words.waiting), bar = add(row, 'progress');
    bar.max = 1;
    bar.value = 0;
    queue.push({ file, row, state, bar });
  }
  pick.value = '';
  next();
});
addEventListener('beforeunload', event => { if (busy) event.preventDefault(); });
function next() {
  if (busy || queue.length === 0) return;
  busy = true;
  const item = queue.shift(), request = new XMLHttpRequest();
  item.row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  const end = ok => {
    busy = false;
    item.state.textContent = ok ? words.done : words.failed;
    item.row.className = ok ? 'done' : 'failed';
    if (ok) item.bar.remove();
    else {
      const again = add(item.row, 'button', words.again);
      again.className = 'button';
      again.addEventListener('click', () => { again.remove(); item.row.className = ''; item.state.textContent = words.waiting; item.bar.value = 0; queue.push(item); next(); });
    }
    next();
  };
  request.upload.addEventListener('progress', event => {
    if (!event.lengthComputable) return;
    item.bar.value = event.loaded / event.total;
    item.state.textContent = Math.floor((event.loaded / event.total) * 100) + '%';
  });
  request.addEventListener('load', () => end(request.status === 200));
  request.addEventListener('error', () => end(false));
  request.addEventListener('abort', () => end(false));
  request.open('PUT', url + '?name=' + encodeURIComponent(item.file.name || 'file'));
  request.send(item.file);
}
";

const STYLE: &str = "
:root { color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0; background: #141218; color: #e6e0e9; font: 16px/1.45 system-ui, sans-serif; }
main { max-width: 560px; margin: 0 auto; padding: 32px 18px 48px; }
h1 { margin: 0 0 6px; font-size: 24px; }
p, small { color: #cac4d0; }
p { margin: 0 0 18px; }
section { display: flex; flex-direction: column; margin: 14px 0; padding: 18px; border-radius: 20px; background: #211f26; }
b { overflow-wrap: anywhere; }
small { font-size: 14px; }
audio, video, img { width: 100%; margin-top: 14px; border-radius: 12px; }
progress { width: 100%; height: 6px; margin-top: 12px; border: 0; border-radius: 3px; background: #36343b; accent-color: #d0bcff; appearance: none; }
progress::-webkit-progress-bar { border-radius: 3px; background: #36343b; }
progress::-webkit-progress-value { border-radius: 3px; background: #d0bcff; }
progress::-moz-progress-bar { border-radius: 3px; background: #d0bcff; }
.button { display: block; width: 100%; margin-top: 16px; padding: 15px; border: 0; border-radius: 27px; background: #d0bcff; color: #381e72; font: inherit; font-weight: 600; text-align: center; text-decoration: none; }
.done small { color: #a6e3a1; }
.failed small { color: #f2b8b5; }
#pick { position: absolute; width: 1px; height: 1px; opacity: 0; }
#pick:focus-visible + div, .button:focus-visible { outline: 2px solid #eaddff; outline-offset: 2px; }
";

fn page(token: &str, lang: Lang, title: &str, body: &str, script: &str) -> String {
    let script = if script.is_empty() { String::new() } else { format!("<script nonce=\"{token}\">{script}</script>") };
    format!(
        "<!doctype html><html lang=\"{}\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\
         <meta name=\"robots\" content=\"noindex\"><link rel=\"icon\" href=\"data:,\"><title>{title}</title><style nonce=\"{token}\">{STYLE}</style></head>\
         <body><main><h1>{title}</h1>{body}</main>{script}</body></html>",
        lang.code()
    )
}

fn escape(text: &str) -> String {
    text.chars().fold(String::new(), |mut out, c| {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
        out
    })
}

/// "48.2 MB" the way Windows counts, with a comma in Indonesian.
fn readable(size: u64, lang: Lang) -> String {
    let units = ["B", "KB", "MB", "GB"];
    let (mut value, mut unit) = (size as f64, 0);
    while value >= 1024.0 && unit + 1 < units.len() {
        value /= 1024.0;
        unit += 1;
    }
    let text = if unit == 0 { format!("{value}") } else { format!("{value:.1}") };
    format!("{} {}", if lang == Lang::Id { text.replace('.', ",") } else { text }, units[unit])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_name_is_never_markup() {
        let html = files("t", [("<img src=x onerror=alert(1)>\"'&.wav", 1)].into_iter(), Lang::En);
        assert!(html.contains("&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;.wav"));
        assert!(!html.contains("<img src=x"));
    }

    #[test]
    fn shows_what_a_phone_can_play() {
        let html = files("t", [("a.MP3", 5), ("b.mov", 5), ("c.jpg", 5), ("d.flp", 5), ("e.svg", 5)].into_iter(), Lang::Id);
        assert!(html.contains("<audio controls preload=\"metadata\" src=\"/t/v/0\">"));
        assert!(html.contains("<video controls playsinline preload=\"metadata\" src=\"/t/v/1\">") && html.contains("src=\"/t/v/2\""));
        assert!(!html.contains("/t/v/3") && !html.contains("/t/v/4"));
        assert_eq!(html.matches("class=\"button\"").count(), 5);
        assert!(html.contains("<html lang=\"id\">"));
    }

    #[test]
    fn readable_sizes() {
        assert_eq!(readable(500, Lang::En), "500 B");
        assert_eq!(readable(50_541_363, Lang::En), "48.2 MB");
        assert_eq!(readable(50_541_363, Lang::Id), "48,2 MB");
        assert_eq!(readable(5 << 30, Lang::En), "5.0 GB");
    }
}
