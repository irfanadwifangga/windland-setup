# windland helper

One Rust program for everything the bar and the shortcuts need from Windows. Zebar runs it
through `shellExec` (allowed subcommands are listed in `zebar/zpack.json`), GlazeWM through
`shell-exec` in `glazewm/config.yaml`. Every command the bar reads prints one JSON line:
`{ "ok": true, ... }` or `{ "ok": false, "error": "..." }`.

| Command | Used by | What |
|---|---|---|
| `keys list` | cheatsheet (`alt+/`) | keybindings from `config.yaml`, grouped by `# --- Title ---` comments |
| `idle seconds` | eye-break reminder | seconds since the last keyboard or mouse input |
| `notifications list` / `watch` | dashboard, toasts | Windows notifications from the local notification database; `watch` prints again on every change |
| `calendar events` | island, dashboard | events from the iCal addresses in `%APPDATA%\windland\ical-url.txt`, today + 31 days, cached 10 min |
| `media timeline` / `seek <s>` / `art` | music page | live position, seeking, cover art of what plays now |
| `sound notification` / `which` | toasts | play (or show) the notification sound picked in Windows |
| `zoom [--dry-run]` | `alt+f` | focused window alone below the bar; again to undo |
| `retile [--dry-run]` | `alt+shift+v` | tile all floating windows except rule-floating apps; again to undo |
| `share send ...` / `receive` | toasts (`send` and `receive` in the launcher) | a small web server for the local network, to hand files to a phone or take them from it; runs until the card closes. What keeps it safe is in [`src/share/server.rs`](src/share/server.rs). With `WINDLAND_SHARE_LOCAL=1` only this PC can reach it, to try it out |
| `lyrics find ...` / `search ...` | music page | lyrics from LRCLIB for what plays (titles of videos are cleaned up first) or for typed words, Japanese and Korean also in Latin letters; kept for a month |
| `picked <files>` | files over the bar | what they are, and what can be done with them; [`src/picked.rs`](src/picked.rs) says how files are named |
| `shelf list` / `add ...` / `remove <id> ...` / `drag <id> ...` | dashboard, files over the bar | files that you put down for a moment, and what a phone sent; `drag` starts an ordinary Windows drag with them, so they can go into any program. See [`src/shelf.rs`](src/shelf.rs) |
| `drive send ...` / `share <id>` | files over the bar | asks for a folder in the Google Drive app's drive, copies files into it, waits for the upload and copies the link; `share` opens Google Drive's own sharing window. See [`src/drive.rs`](src/drive.rs) |
| `put copy ...` / `move ...` | files over the bar | into a folder that Windows asks for, copied or moved by Windows itself, or uploaded when it is in Google Drive; see [`src/put.rs`](src/put.rs) |
| `convert look ...` / `to <preset> ...` / `more ...` | files over the bar | another format, made by Filee's command line; `more` opens Filee itself |
| `result open <id>` / `show <id>` | file cards | opens or shows a file that `drive` or `convert` made |
| `rain now <en\|id>` | toasts | whether BMKG warns of heavy rain where you are (`rain.place` below); see [`src/rain.rs`](src/rain.rs) |
| `devices watch` / `open <letter>` | toasts | the internet, the sound output, drives and the charger, as they change; `open` shows a drive in Arke or Explorer |
| `claude watch` / `show <pid>` | system chip and panel | the Claude Code sessions on this PC, one line per change: working, waiting for you, or done; `show` brings the window of one to the front. See [`src/claude/sessions.rs`](src/claude/sessions.rs) |
| `claude usage [now]` | system chip and panel | how much of your Claude plan is used up, asked from Claude Code |
| `windows watch` | the bar | opens apps full and keeps them behind the tiles in front of them; see [`src/windows.rs`](src/windows.rs) |
| `bar visible` / `behind` | toasts, the bar | whether another window covers the bar; lets the toasts stand in front of it |
| `power lock` / `sleep` / `restart` / `shutdown` | launcher | the ones of the Start menu: an app with unsaved work can still stop them |
| `launcher ...` | launcher (`alt+space`) | apps, recent projects, files (from Arke's index, see [`src/files.rs`](src/files.rs)), and every list you type in the launcher (notes, timers, clipboard and its pins, ports, dev servers, this PC's addresses for a QR code, repos, downloads, files sent to Google Drive, CI, winget updates, web search); see [`src/launcher.rs`](src/launcher.rs) |
| `quiet` / `on` / `off` / `toggle` / `watch` | `alt+shift+q`, moon chip | quiet mode switched by hand |
| `game` / `watch` | bar | game mode: GlazeWM paused while a game is in front, fastest power plan, sync apps in efficiency mode |
| `apptime` / `watch` | Today card | time per app (only with keyboard or mouse use), today and the last 7 days |
| `clipboard watch` | bar | keeps the clipboard history (DPAPI-encrypted) |
| `pick color` | `alt+shift+c` | color picker on a frozen screen; copies `#RRGGBB` |
| `timer watch` / `done <id>` | toasts | the launcher's quick timers |
| `volume app <app>` / `list` | music page | volume per app, like Windows' mixer |
| `audio watch [app]` | music pill and page | spectrum bands of what an app plays, for the visualizer; of AIMP on ASIO, which Windows cannot hear, from the song's file ([`src/audio/file.rs`](src/audio/file.rs)) |
| `icons <process...>` | bar, dashboard | app icons by process name |
| `browser <url>` | links everywhere | opens a web address in the installed browser |
| `notify <title> [body]` / `terminal done ...` | PowerShell profile | toasts from scripts, and when a long command finishes |
| `claude hook` | Claude Code's hooks | a toast when Claude Code waits for your answer, or is done (see [Claude Code](#claude-code)) |
| `bar visible` | toasts | whether a window covers the bar; the toasts then hang from the top of the screen |
| `layout save` / `restore` / `list` / `delete` `[name] [--dry-run]` | you, in a terminal | remember which workspace each app is on (and where floating ones sit) and put them back; tiled order inside a workspace is left to GlazeWM |
| `doctor` | you, in a terminal | checks every part Windland needs; exit code 1 if something is wrong |
| `settings` | you, in a terminal | the settings in effect (see below) |
| `log` | you, in a terminal | last 20 errors from `%LOCALAPPDATA%\windland\windland.log` (every command writes its errors there) |

`--dry-run` prints what would be sent to GlazeWM without sending it.

## Settings

Optional, in `%APPDATA%\windland\settings.json`. Leave out anything you don't change:

```json
{
  "zoom": { "gap": 8, "top": 56 },
  "game": { "apps": ["Minecraft.exe"], "ignore": [], "background": ["OneDrive.exe"], "powerPlan": true },
  "launcher": { "projectRoots": ["D:\\Project"], "editor": "zed" },
  "rain": { "place": "Menteng" },
  "devices": { "internet": true, "sound": true, "drives": true, "charger": true }
}
```

- `zoom.gap`: space left, right and below a zoomed window (match `outer_gap` in `glazewm/config.yaml`).
- `zoom.top`: space above it, for the bar.
- `game.apps`: games outside a store's game folder (Steam, Epic, Riot, HoYoPlay, Xbox, GOG). Roblox is known already.
- `game.ignore`: programs in a game folder that should not start game mode.
- `game.background`: apps put in efficiency mode while a game runs (OneDrive, Google Drive and Dropbox by default).
- `game.powerPlan`: switch to the fastest power plan while a game runs (default `true`).
- `launcher.projectRoots`: folders with your git repos, for recent projects, `git` and `dev`
  (default: `~\Projects`, `~\source\repos`, `~\Documents\GitHub`, `C:\Project`, `D:\Project`, `D:\Projects`).
- `launcher.editor`: `zed` or `code` for repos without a `.zed` or `.vscode` folder (default: Zed if installed).
- `rain.place`: your kecamatan, for a toast when BMKG warns of heavy rain there (default: none, and nobody
  is asked). With the region behind a comma if others have that name too: `Menteng, Jakarta`.
- `devices.*`: which changes to this PC show a toast (default: all). Read when the bar starts.

`windland settings` shows what is in effect. A typo is not silently ignored: the defaults are
used, and `windland settings`, `windland doctor` and `windland log` say what is wrong.

## Claude Code

`windland claude hook` turns two of Claude Code's [hooks](https://code.claude.com/docs/en/hooks) into
toasts: "Waiting for your answer" when it asks for permission or has a question, and the first line
of its answer when it is done. Nothing shows while the window it runs in has the focus. The Claude
desktop app already tells Windows when a session is done, so from there only the waiting is added.
Put this in `~\.claude\settings.json`, next to what is there:

```json
{
  "hooks": {
    "Notification": [
      {
        "matcher": "permission_prompt|elicitation_dialog|elicitation_url_dialog|agent_needs_input",
        "hooks": [{ "type": "command", "command": "windland", "args": ["claude", "hook"], "async": true }]
      }
    ],
    "Stop": [
      {
        "hooks": [{ "type": "command", "command": "windland", "args": ["claude", "hook"], "async": true }]
      }
    ]
  }
}
```

Claude Code runs the first one once a question has waited about 6 seconds, so a quick answer shows
no toast.

## Release

`scripts\install.ps1` downloads `windland.exe` from the latest GitHub release on PCs without
Rust. To publish one: bump `version` in `Cargo.toml`, commit, then tag and push the tag:

```powershell
git tag v0.5.0
git push origin v0.5.0
```

`.github/workflows/release.yml` checks the tag matches `Cargo.toml`, runs the tests, builds
`windland.exe` and attaches it with its `.sha256` checksum to a new release.
`windland --version` shows which version is installed.

## Develop

```powershell
cargo test                      # unit tests (no GlazeWM or network needed)
cargo run -- retile --dry-run   # try a command
cargo install --path . --locked # install, so the bar and GlazeWM use the new version
```

`cargo install` fails with "Access is denied" while the bar runs, because the two `watch`
commands keep `windland.exe` open. `pwsh -File ..\scripts\install.ps1 -SkipApps` handles it
(it renames the running copy first); then press `alt+shift+r` to restart the bar.

Code layout: one module per feature (`zoom.rs`, `calendar.rs` + `calendar/`, ...), shared
modules only for what 2+ features use (`glazewm`, `store`, `output`). Each feature keeps its
decisions in a pure function with tests (`plan`, `events_in`, `live`) and does its I/O in
`run`. Each file starts with a `//!` comment saying what it is for.
