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
| `media timeline` / `seek <s>` / `art` | media panel | live position, seeking, cover art of what plays now |
| `sound notification` / `which` | toasts | play (or show) the notification sound picked in Windows |
| `zoom [--dry-run]` | `alt+f` | focused window alone below the bar; again to undo |
| `retile [--dry-run]` | `alt+shift+v` | tile all floating windows except rule-floating apps; again to undo |
| `layout save` / `restore` / `list` / `delete` `[name] [--dry-run]` | you, in a terminal | remember which workspace each app is on (and where floating ones sit) and put them back; tiled order inside a workspace is left to GlazeWM |
| `doctor` | you, in a terminal | checks every part Windland needs; exit code 1 if something is wrong |
| `settings` | you, in a terminal | the settings in effect (see below) |
| `log` | you, in a terminal | last 20 errors from `%LOCALAPPDATA%\windland\windland.log` (every command writes its errors there) |

`--dry-run` prints what would be sent to GlazeWM without sending it.

## Settings

Optional, in `%APPDATA%\windland\settings.json`. Leave out anything you don't change:

```json
{ "zoom": { "gap": 8, "top": 56 } }
```

- `zoom.gap`: space left, right and below a zoomed window (match `outer_gap` in `glazewm/config.yaml`).
- `zoom.top`: space above it, for the bar.

`windland settings` shows what is in effect. A typo is not silently ignored: the defaults are
used, and `windland settings`, `windland doctor` and `windland log` say what is wrong.

## Release

`scripts\install.ps1` downloads `windland.exe` from the latest GitHub release on PCs without
Rust. To publish one: bump `version` in `Cargo.toml`, commit, then tag and push the tag:

```powershell
git tag v0.2.0
git push origin v0.2.0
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
