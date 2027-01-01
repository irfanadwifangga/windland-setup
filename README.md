# Windland

Hyprland-ish setup for Windows: tiling, keyboard-driven, with a floating top bar that its panels and
toasts slide out of. Runs alongside [WinRust](https://github.com/Lemxy/WinRust) (debloat,
system settings and its floating bottom bar).

| Part | Tool |
|---|---|
| Tiling WM | [GlazeWM](https://github.com/glzr-io/glazewm) |
| Bar + panels | [Zebar](https://github.com/glzr-io/zebar) with the `windland` pack in [`zebar/`](zebar/README.md) |
| Launcher | Zebar widget `launcher` (`alt+space`): apps, files, recent projects, windows, Windland commands, and small tools you type (see [Launcher](#launcher)) |
| Helper | `windland`, one small [Rust](https://rustup.rs) program in `helper/` for everything the bar, the launcher and the shortcuts need from Windows: notifications, calendar, media, per-app volume, `alt+f` zoom, `alt+shift+v` retile, game mode, time per app, clipboard history, color picker (see [`helper/README.md`](helper/README.md)) |
| File search | The index of the file manager [Arke](https://arke.page), 0.12 or newer. Optional: without it the launcher just has no files |
| Terminal | [WezTerm](https://wezterm.org) (`alt+enter`) |

## Screenshots

From the browser preview of the Zebar pack (`bun run preview` in `zebar/`) with sample data,
so names, events and numbers are made up. The UI is in English or Indonesian (switch at the
bottom of the system panel); these shots use English.

**Bar**: workspaces with their apps, active window, clock (plus the calendar event you pin), now
playing with a visualizer, CPU/RAM/network/battery.

![Bar](docs/screenshots/bar.png)

While a focus timer runs, a chip shows the time left:

![Bar with a running timer](docs/screenshots/bar-timer.png)

Panels and toasts hang from the bar as one piece with it, and slide back into it when they close.
A chip makes way for its panel: the title stands in the bar, and what the chip said is below it.

**Dashboard** (click the clock). Three pages; swipe or use the dots/arrow keys:

| Overview: weather, workspaces, notifications, time per app | Calendar: month + agenda (Google Calendar via iCal) | Focus: Pomodoro, timer, stopwatch |
|---|---|---|
| ![Dashboard overview](docs/screenshots/dashboard-overview.png) | ![Dashboard calendar](docs/screenshots/dashboard-calendar.png) | ![Dashboard focus](docs/screenshots/dashboard-focus.png) |

The Today card switches to the last 7 days: a bar per day, split by the week's top apps.

![Time per app, last 7 days](docs/screenshots/today-week.png)

**Panels**: now playing (cover, visualizer, seek, volume per app) and system (CPU/RAM graphs, battery, network, drives, language):

| Media | System |
|---|---|
| ![Media panel](docs/screenshots/media.png) | ![System panel](docs/screenshots/system.png) |

**Toasts** (below the clock): new notifications, Claude Code waiting for your answer (see
[`helper/README.md`](helper/README.md#claude-code)), a reminder 5 minutes before each calendar event, and
the eye-break reminder. A new track takes the clock's place for a few seconds instead.

| Claude Code and a message | Eye break (20-20-20) |
|---|---|
| ![Toasts](docs/screenshots/toasts.png) | ![Eye-break reminder](docs/screenshots/eye-break.png) |

**Shortcut cheatsheet** (`alt+/`), read from `glazewm/config.yaml`:

![Shortcut cheatsheet](docs/screenshots/cheatsheet.png)

**Launcher** (`alt+space`): apps, files, recent projects, windows and commands, with a filter on
`tab`. Some words open a list of their own, like `git` and `dev`; Tools shows them all (see
[Launcher](#launcher)):

| Everything | Tools, with what to type for each |
|---|---|
| ![Launcher](docs/screenshots/launcher.png) | ![Launcher, tools](docs/screenshots/launcher-tools.png) |

| `git`: repos with work not pushed | `dev`: dev servers that are running |
|---|---|
| ![Launcher, git](docs/screenshots/launcher-git.png) | ![Launcher, dev](docs/screenshots/launcher-dev.png) |

| `.pdf report`: files by type and name | `.flp`: the newest files of one type |
|---|---|
| ![Launcher, files](docs/screenshots/launcher-files.png) | ![Launcher, newest files](docs/screenshots/launcher-newest.png) |

| `15% of 240.000`: sums, units and BPM | `qr :3000`: a dev server on your phone |
|---|---|
| ![Launcher, sums](docs/screenshots/launcher-sums.png) | ![Launcher, QR code](docs/screenshots/launcher-qr.png) |

## Install

Requirements: Windows with `winget` and PowerShell 7. Only to build the helper yourself:
[Rust](https://rustup.rs) and the MSVC C++ build tools (Visual Studio Build Tools, "Desktop
development with C++" workload); without them the script downloads a released `windland.exe`.

```powershell
# Optional but recommended: create a restore point first (admin PowerShell)
Checkpoint-Computer -Description 'Before Windland' -RestorePointType MODIFY_SETTINGS

pwsh -File .\scripts\install.ps1
```

The script installs GlazeWM, Zebar, Bun (only to rebuild the bar UI) and WezTerm with winget,
installs the `windland` helper, sets `GLAZEWM_CONFIG_PATH` to
`glazewm\config.yaml` in this folder (edits are live after `alt+shift+r`), and links
`zebar\` into `~\.glzr\zebar\windland` so Zebar starts with the windland bar.

The terminal comes along: the script also installs Starship, zoxide, fzf, fd, bat, lsd, bottom,
carapace, the PSFzf and CompletionPredictor modules and the JetBrainsMono Nerd Font, and points WezTerm
(`~\.wezterm.lua`) and PowerShell 7 (`$PROFILE`) at `terminal\` in this folder with a small file
each (what was there is kept as `*.windland-backup`; a link is replaced, its target stays).
Skip this part with `-SkipTerminal`. In that profile, a command that ran 15 seconds or longer
shows a toast when it finishes while you are in another window. Tab completes `windland`, and through
[carapace](https://github.com/carapace-sh/carapace-bin) the arguments of git, gh, bun, uv, cargo, winget
and a few hundred other programs: subcommands, flags, branches, `package.json` scripts.

The helper: if [Rust](https://rustup.rs) is installed, it is built from `helper/` into
`~\.cargo\bin` (use this when you change its code). Otherwise the script downloads the latest
released `windland.exe` from this repo's GitHub releases, checks its checksum and puts it in
`%LOCALAPPDATA%\Programs\windland`. `-Download` forces the download even with Rust installed.

Something not working? `windland doctor` checks each part (GlazeWM, the bar,
notifications, media, calendar) and says what to fix.

Undo: `pwsh -File .\scripts\uninstall.ps1` (removes the config pointer and the pack link, apps stay).
Add `-RemoveData` to also delete `%APPDATA%\windland` (iCal address) and `%LOCALAPPDATA%\windland` (cache).

## Repo layout

| Path | What |
|---|---|
| `glazewm/config.yaml` | GlazeWM config (read via `GLAZEWM_CONFIG_PATH`) |
| `docs/screenshots/` | README screenshots (browser preview, sample data) |
| `zebar/` | Zebar pack `windland`: `bar` (panels, dashboard) and `toast` widgets (Vite + React + TS) |
| `helper/` | Rust source of `windland` (see `helper/README.md`). State files in `%LOCALAPPDATA%\windland\` |
| `terminal/` | WezTerm config, PowerShell 7 profile, Starship theme, `windland.ps1` (long-command toasts, Tab completion) and `carapace.ps1` (Tab for git, gh, bun, ...) |
| `scripts/install.ps1` / `uninstall.ps1` | Set up / undo everything on a machine |

After changing anything in `zebar/src`, run `bun run build` in `zebar/` and commit `zebar/dist/` too.
After changing anything in `helper/`, run `cargo test` there, then
`cargo install --path helper` from the repo root (the bar uses the installed copy).

## Keybindings

Modifier is `alt`. The Win key is avoided because Windows reserves many of its combos.

| Keys | Action |
|---|---|
| `alt+enter` | Open WezTerm |
| `alt+q` | Close window |
| `alt+h/j/k/l` or arrows | Focus left/down/up/right |
| `alt+shift+h/j/k/l` | Move window |
| `alt+1..9` | Go to workspace |
| `alt+shift+1..9` | Send window to workspace and follow |
| `alt+s` / `alt+a` | Next / previous active workspace |
| `alt+d` | Last used workspace |
| `alt+v` | Toggle floating |
| `alt+f` | Zoom: show the focused window alone below the bar, other windows stay open. Again to undo (back to tiling, or a floating app back to its old size and place). Runs `windland zoom` |
| `alt+shift+v` | Tile every floating window on the current workspace (zoomed, floated, or opened floating). Apps that float by a window rule (WezTerm, Steam, ...) stay floating. Press again to put them back as they were. Runs `windland retile` |
| `alt+shift+f` | Real fullscreen (covers the bar) |
| `alt+t` | Flip tiling direction |
| `alt+m` | Minimize |
| `alt+r` | Resize mode (h/j/k/l, `esc` to exit) |
| `alt+shift+r` | Reload config and restart the Zebar bar |
| `alt+shift+p` | Pause WM (handy for games) |
| `alt+shift+e` | Quit GlazeWM |
| `alt+/` | Cheatsheet of all shortcuts (read from this config); `esc` or `alt+/` closes it |
| `alt+shift+q` | Quiet mode on/off by hand: toasts wait until it is off (a moon shows in the bar) |
| `alt+shift+c` | Color picker: the screen freezes with a magnifier, a click copies the hex code (`esc` cancels) |
| `alt+space` | Launcher: apps, files, recent projects, open windows and Windland commands (again or `esc` closes it) |

In WezTerm, `ctrl+1..9` jumps to a tab, `ctrl+alt+arrows` moves between panes and
`ctrl+alt+shift+arrows` resizes them. The same keys without `ctrl` belong to GlazeWM, which takes
them before any app sees them.

## Launcher

`alt+space` opens it. Type to find an app, a recent project (FL Studio projects and git repos), an
open window or a Windland command; typos and initials match, and what you open often comes first.
From three letters on, files and folders with that name are listed too.

`tab` switches the filter (`shift+tab` goes back): everything, apps, files, open windows, the
clipboard history, or the tools. **Tools** lists all that the launcher can do, each with the text
to type for it or its shortcut; Enter types it for you. `?` takes you there.

It also works things out while you type; Enter copies the answer:

| Type | What you get |
|---|---|
| `15% of 240000`, `200000 + 11%`, `(2+3) x 4`, `1.5jt / 12` | Sums. Percentages work like on a calculator, and `10%3` is the remainder. `k`, `rb` and `jt` are thousand, thousand and million. A number that can be read two ways (`1.234`) gets two answers |
| `5 km mi`, `72 f c`, `24px`, `1.5 gb mb`, `100 mbps` | Units: length, weight, temperature, volume, speed, time, storage, internet speed, and px, pt and rem. One unit alone goes to its usual other one |
| `120 bpm`, `120 bpm 1/8` | How long the notes are in ms (straight, dotted, triplet), for a delay or reverb that follows the song |

Put `=` in front to get only the answer, also for what looks like a date (`= 2026-12-31`).

These words open a list of their own instead:

| Type | What you get | Enter |
|---|---|---|
| `.pdf report`, `.flp` | Files of that type on every drive (several: `.wav;mp3`); without a name, the newest first | Opens the file; `shift+enter` shows it in its folder |
| `/music` | Folders | Opens it in Arke, in a new tab; `shift+enter` shows it in the folder above |
| `g ...`, `yt ...`, `gh ...`, `npm ...` | Search Google, YouTube, GitHub or npm | Opens the search in your browser |
| `note ...` | Quick notes (plain text in `%LOCALAPPDATA%\windland\notes.json`) | Saves it; on a saved note, copies it. `shift+del` deletes |
| `timer 10m check render`, `timer 1h30m`, `timer 16:00 meeting` | A timer with a toast and a sound when time is up. A time that has passed today is tomorrow | Starts it. `shift+del` cancels one |
| The Clipboard filter | What you copied lately, encrypted; passwords and keys show hidden and go after 30 minutes | Copies it back. `shift+enter` pins it: it stays on top until you unpin it |
| `qr`, `qr https://...`, `qr :3000` | A QR code for your phone: of what you copied last, of the text or link you type, or of a dev server on this PC | Copies the text |
| `dl` | Recent downloads | Opens the file; `shift+enter` shows it in its folder |
| `kill discord` | Running apps | Force-closes the app (press Enter twice) |
| `port 3000` or `:3000` | Which process listens on a port | Stops it |
| `dev` | Dev servers that are running (anything listening on a port that was started from a project folder) | Opens `localhost:<port>` in your browser; `shift+enter` shows its QR code |
| `git` | Repos with changes, new files, commits not pushed, or a branch not on the remote (no fetch, nothing changes) | Opens WezTerm there; `shift+enter` the editor |
| `ci` | Latest GitHub Actions run of each recent repo | Opens it on GitHub |
| `update` | What winget can update | Updates it (or all) in a terminal you can see |
| `output` | Sound output devices | Makes it the Windows default |

A phone can only open a dev server that listens on the network: start Vite or Astro with `--host`
(the launcher says so when it is needed), and let the program through Windows Firewall. When this
PC is on more than one network (a cable and its own hotspot, say), pick the one your phone is on.

Files come from the index of [Arke](https://arke.page), so a search takes about 0.1 second and
wakes no sleeping hard disk. When Arke is not running, the launcher starts it in the background.
Windows, Program Files, AppData, `node_modules`, `.git` and build output are left out, unless
nothing else matches.

Links from Windland (search, CI, meeting Join buttons, notifications) open in your default
browser. If Windows still points `https` at a browser that was removed (a debloat can leave Edge's
entry behind), `windland browser` uses the first installed of Brave, Chrome, Firefox and Edge.

## Known caveats

- `alt+enter` is also "fullscreen" in some games and apps; GlazeWM grabs it first.
- No animations or blur like Hyprland; Windows does not expose its compositor.
- Elevated (admin) windows cannot be managed unless GlazeWM also runs elevated.
- Game mode pauses GlazeWM while a game is in front; for a game outside Steam, Epic, Riot,
  HoYoPlay, Xbox or GOG folders (Roblox is known too), add its exe to `game.apps` in
  `%APPDATA%\windland\settings.json`.
- The visualizer stays empty for an app that plays through ASIO: its sound goes straight to the
  audio interface, past Windows.
- Window borders need Windows 11.
- WinRust overlaps: do not press `ctrl+alt+t` (WinRust's own tiling) or use
  `win+ctrl+1/2/3` (Windows virtual desktops) while GlazeWM runs; use `alt+1..9` instead.

## Roadmap

- [x] Workspace + window awareness (active window, app icons, overview)
- [x] Album art
- [x] CPU/RAM graphs, calendar, weather
- [x] Sidebar replaced by dropdown panels in the bar (system, media, dashboard)
- [x] Google Calendar events in the dashboard (secret iCal address, see `zebar/README.md`)
- [x] Windows notifications (experiment: read the local notification database)
- [x] Floating bar (8px from the screen edges)
- [x] Center "island": clock + the calendar event you pin (none unless you pick one); briefly shows a new track or "timer done"
- [x] Toasts below the clock: new notifications (live), calendar events 5 minutes ahead
- [x] Panels and toasts slide out of the bar and back into it
- [x] Claude Code: a toast when it waits for your answer, and in a terminal also when it is done
- [x] Quiet mode: while a fullscreen app has focus or a Pomodoro focus period runs, toasts wait (calendar reminders still show, and during focus also Claude Code waiting for you) and one summary toast follows
- [x] Quiet mode by hand (`alt+shift+q`), shown as a moon in the bar
- [x] Media: volume per app in the media panel (AIMP included), a switch on the card when several apps play, AIMP covers from the music file or its folder
- [x] Calendar: Join button for events with a Meet, Zoom, Teams or Webex link
- [x] Terminal in the repo: WezTerm + PowerShell profile, toast when a long command finishes
- [x] Focus page (dashboard page 3): Pomodoro (15/25/50 min, 5 min break, 15 min every 4th), timer and stopwatch with laps; all pausable. A chip in the bar shows the running one
- [x] Network speed in the system chip
- [x] Shortcut cheatsheet (`alt+/`), drive space in the system panel, eye-break reminder (20-20-20) as a toast
- [x] `windland layout save` / `restore`: put every app back on its workspace
- [x] UI language setting: English / Indonesian (system panel), shared by the bar and the toasts
- [x] Launcher (`alt+space`): Start menu apps with their icons, open windows, Windland commands; typos and initials match, often used comes first
- [x] Recent projects in the launcher: FL Studio projects from its recent list, git repos under the project folders (`launcher.projectRoots` in settings.json), opened in Zed or VS Code by the repo's `.zed` / `.vscode` folder
- [x] Files and folders in the launcher (`.pdf report`, `.flp`, `/music`, or just a name), from Arke's index: Enter opens, `shift+enter` shows it in its folder
- [x] Clipboard history in the launcher ("Clipboard history" command): encrypted with Windows DPAPI, text that a password manager marks private is never kept, anything that looks like a password, key or code shows hidden and is gone after 30 minutes (other text after a week, 50 at most)
- [x] Time per app: the "Today" card on the dashboard's overview page; counts only while the keyboard or mouse is used, stays in `%LOCALAPPDATA%\windland\apptime.json` for two weeks
- [x] Ports in use in the launcher (type `port 3000` or `:3000`): which process listens, Enter stops it (checked again right before, Windows' own processes and Windland's are never stopped)
- [x] Quick notes in the launcher (type `note ...`): Enter keeps it, Enter on a saved one copies it, `shift+del` deletes it (`%LOCALAPPDATA%\windland\notes.json`, plain text)
- [x] Color picker (`alt+shift+c` or "Pick a color" in the launcher): magnifier on a frozen screen, click copies `#RRGGBB`, arrows move one pixel
- [x] Quick timers in the launcher (`timer 10m check render`, `timer 1h30m`): a toast with a sound when time is up, even in quiet mode; `shift+del` cancels one
- [x] Recent downloads in the launcher (`dl`): Enter opens the file, `shift+enter` shows it in its folder
- [x] Close a stuck app from the launcher (`kill discord`): Enter twice force-closes every process of that app (Windows' own and Windland's are never listed)
- [x] Sound output in the launcher (`output`): switch the Windows default device (apps on ASIO, like AIMP on an interface, keep their own)
- [x] GitHub Actions status in the launcher (`ci`): the latest run of each recent repo on GitHub (`gh` when signed in, so private repos too), Enter opens it
- [x] Web search from the launcher: `g ...` Google, `yt ...` YouTube, `gh ...` GitHub, `npm ...` npm
- [x] App updates in the launcher (`update`): what winget can update; Enter updates one (or all) in a terminal you can see
- [x] Time per app over the last 7 days on the dashboard (switch between Today and 7 days)
- [x] Unpushed repos in the launcher (`git`): repos with changes, new files or commits not on the remote; Enter opens WezTerm there, shift+Enter the editor
- [x] Running dev servers in the launcher (`dev`): anything listening on a port that was started from a project folder; Enter opens it in the browser
- [x] Launcher filter on `tab`: everything, apps, files, windows, clipboard, or the tools with what to type for each (`?`)
- [x] Sums, unit conversions and note lengths from a BPM in the launcher, answered while you type
- [x] QR codes in the launcher (`qr`): the last copied text, a link, or a dev server for the phone
- [x] Pinned texts in the clipboard history: `shift+enter` keeps one on top (20 at most, never a password or code)
- [x] Timers by the clock (`timer 16:00 meeting`)
- [x] Game mode: GlazeWM paused while the game is in front, fastest power plan, sync apps in efficiency mode, toasts held until the game closes
- [x] Visualizer: the media chip and card show the playing app's own sound (process loopback, FFT in the helper)

### Small things (later)

- [x] Test seek bar + live position (`windland media`) on Windows
- [x] Per-app window rules: games (Unity/Unreal) ignored; PC Manager, Steam, HoYoPlay, FL Studio, CapCut, Calculator, Task Manager open floating
