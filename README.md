# Windland

Hyprland-ish setup for Windows: tiling, keyboard-driven, with a floating top bar that its panels and
toasts slide out of. Runs alongside [WinRust](https://github.com/Lemxy/WinRust) (debloat,
system settings and its floating bottom bar).

| Part | Tool |
|---|---|
| Tiling WM | [GlazeWM](https://github.com/glzr-io/glazewm) |
| Bar + panels | [Zebar](https://github.com/glzr-io/zebar) with the `windland` pack in [`zebar/`](zebar/README.md) |
| Launcher | Zebar widget `launcher` (`alt+space`): apps, files, recent projects, windows, Windland commands, and small tools you type (see [Launcher](#launcher)) |
| Helper | `windland`, one small [Rust](https://rustup.rs) program in `helper/` for everything the bar, the launcher and the shortcuts need from Windows: notifications, calendar, media, lyrics, per-app volume, `alt+f` zoom, `alt+shift+v` retile, game mode, time per app, clipboard history, color picker, files to your phone or Google Drive, the limits of your Claude plan, warnings of heavy rain (see [`helper/README.md`](helper/README.md)) |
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

**Dashboard** (click the clock). Five pages: swipe, or use the icons at the bottom or the arrow keys.

| Overview: weather, workspaces, notifications, time per app | Calendar: month + agenda (Google Calendar via iCal) | Focus: Pomodoro, timer, stopwatch |
|---|---|---|
| ![Dashboard overview](docs/screenshots/dashboard-overview.png) | ![Dashboard calendar](docs/screenshots/dashboard-calendar.png) | ![Dashboard focus](docs/screenshots/dashboard-focus.png) |

The Today card switches to the last 7 days: a bar per day, split by the week's top apps.

![Time per app, last 7 days](docs/screenshots/today-week.png)

**Music**: beside the clock are the cover and the sound of what plays. A click opens the dashboard's music page: seek, volume per app, and the [lyrics](#lyrics) if there are any. **System**: CPU/RAM graphs, battery, network, your [Claude Code sessions](#claude-code-sessions) and what is left of your [Claude plan](#claude-limits), drives, language.

| Music | System |
|---|---|
| ![Music page with the lyrics](docs/screenshots/music.png) | ![System panel](docs/screenshots/system.png) |

**[Files](#files-over-the-bar)**: drag one over the bar.

| What to do with it | The link, already copied |
|---|---|
| ![The shelf, Google Drive, phone or another format](docs/screenshots/drop.png) | ![The link to the file](docs/screenshots/drop-drive.png) |

| The dashboard's shelf: drag them out again in another window |
|---|
| ![Files on the shelf](docs/screenshots/shelf.png) |

**Toasts** (below the clock): new notifications, Claude Code waiting for your answer (see
[`helper/README.md`](helper/README.md#claude-code)), a reminder 5 minutes before each calendar event, and
the eye-break reminder, and small news: [rain, and what happens to this PC](#rain-and-devices). A new
track takes the clock's place for a few seconds instead.

| Claude Code and a message | Eye break (20-20-20) | A USB drive, and rain on its way |
|---|---|---|
| ![Toasts](docs/screenshots/toasts.png) | ![Eye-break reminder](docs/screenshots/eye-break.png) | ![Drive and rain](docs/screenshots/toasts-news.png) |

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

| `send`: scan it, and your phone can download the files | While the phone downloads one |
|---|---|
| ![QR code for the phone](docs/screenshots/share-code.png) | ![A file on its way to the phone](docs/screenshots/share-moving.png) |

| `sent`: what you sent to Google Drive, to copy the link again |
|---|
| <img src="docs/screenshots/launcher-sent.png" alt="Launcher, files you sent" width="50%"> |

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
| `alt+v` | Tile the focused window, or take it out again. An app opens over the whole screen below the bar (not fullscreen), and only the ones you tile share the screen |
| `alt+f` | Zoom: show the focused window alone below the bar, other windows stay open. Again to undo (back to tiling, or to a smaller window). Runs `windland zoom` |
| `alt+shift+v` | Tile every window on the current workspace. Apps that float by a window rule (WezTerm, Steam, ...) stay floating. Press again to put them back as they were. Runs `windland retile` |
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
| `send`, `send mix` | The files you copied in Explorer and your newest downloads; with a name, any file | Sends it to your phone (see [Your phone](#your-phone)). `ctrl+enter` does that for a file in any other list |
| `sent`, `sent mix` | The files that went to Google Drive [through the bar](#files-over-the-bar), with their folder there | Copies the link again; `shift+enter` shows the file. `shift+del` takes it off the list, the file stays |
| `qr`, `qr https://...`, `qr :3000` | A QR code for your phone: of what you copied last, of the text or link you type, or of a dev server on this PC | Copies the text |
| `dl` | Recent downloads | Opens the file; `shift+enter` shows it in its folder |
| `kill discord` | Running apps | Force-closes the app (press Enter twice) |
| `port 3000` or `:3000` | Which process listens on a port | Stops it |
| `dev` | Dev servers that are running (anything listening on a port that was started from a project folder) | Opens `localhost:<port>` in your browser; `shift+enter` shows its QR code |
| `git` | Repos with changes, new files, commits not pushed, or a branch not on the remote (no fetch, nothing changes) | Opens WezTerm there; `shift+enter` the editor |
| `ci` | Latest GitHub Actions run of each recent repo | Opens it on GitHub |
| `update` | What winget can update | Updates it (or all) in a terminal you can see |
| `output` | Sound output devices | Makes it the Windows default |

These are commands: `receive` takes files from your phone (see [Your phone](#your-phone)), and
`lock`, `sleep`, `restart` and `shutdown` do what they say. Restart and shut down take Enter twice, and
an app with unsaved work can still hold them up, as from the Start menu. All of it can be found in
Indonesian too: `kirim`, `terima`, `kiriman`, `kunci`, `tidur`, `matikan`.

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

## Files over the bar

Drag files onto the bar and let go over one of these. Let go anywhere else on it, and you can click
one instead.

- **Shelf**: keeps them while you go somewhere else. A chip left of the clock counts them. Click it
  for the dashboard's shelf page, and drag one out again, or all of them: into a folder, a chat, FL
  Studio. A folder gets a copy; hold shift to move it there. Bring one back to the bar, and you can
  do any of the things below with it. What you took out leaves the shelf half a minute later. The
  files themselves stay where they are all the time: the shelf only knows where that is. What
  [your phone](#your-phone) sends lies there too.
- **Google Drive**: needs [Drive for desktop](https://www.google.com/drive/download/), which starts by
  itself if it has to. The file is copied into My Drive and uploaded, and its link is on the
  clipboard. Several files get a folder, so that they have one link. With more than one account they
  show below this: let go over the one you want. Windows asks for the folder there, and starts where
  the files are here: for `D:\Work\Mixing\Ada\Song` at `Mixing\Ada`, if My Drive has that.
- **Another folder**: copy or move, also below this. Windows asks for the folder, on this PC or in
  Google Drive (then you get the link too). Nothing there is replaced. What you move to Google Drive
  goes to the Recycle Bin here, once it is uploaded.
- **Phone**: the QR code of [Your phone](#your-phone).
- **Other format**: made by [Filee](https://github.com/KnifeLemon/Filee), which puts it next to the
  original unless its own settings name another folder.

A new link only opens for those who can see the folder. The card looks whether everybody can open
it, and **Let others open it** shows Google Drive's own window for that file. To skip this, share a
folder once with "anyone with the link". Everything in it can then be opened by whoever has its
link, so keep private files out of it.

Somebody lost the link? Type `sent` in the [launcher](#launcher): the last 200 files that went to
Google Drive this way are there.

## Claude Code sessions

The bar counts the [Claude Code](https://code.claude.com/docs) sessions that work right now, and in
pink the ones that wait for you. The system panel lists them: the project and what it is about, what
it waits for, and since when. One that is done stays until you have seen it there. Click one, and the
window it runs in comes to the front.

![One session waits for you, two work](docs/screenshots/claude-sessions.png)

It sees every session on this PC, from the desktop app's Code tab, a terminal or an editor. One that
runs on Anthropic's servers is not on the list. There is nothing to set up: Windland asks Claude Code
itself (`claude agents --json`), and only when something has changed.

## Claude limits

The bar shows how much of your Claude plan is used up: the five-hour session or the week, whichever
is fuller. The system panel has both, when they start over, and when they run out at this pace (the
mark on a meter is how much of the time has passed). A toast warns at 80% and at 95%.

This comes from Claude Code itself too (`claude -p /usage`), which has to be installed and signed in.
That uses nothing up. It is asked every ten minutes, and not while you are away or in a game.

## Rain and devices

**Heavy rain**: [BMKG](https://www.bmkg.go.id/data/cap), Indonesia's weather service, warns of it a few
hours ahead, down to the kecamatan. Say where you are in `%APPDATA%\windland\settings.json`, and a
toast tells you when it is your turn, once per rain:

```json
{ "rain": { "place": "Menteng" } }
```

If other regions have a kecamatan with that name too, add the region as BMKG names it (`"Menteng,
Jakarta"`; Bogor, Depok, Tangerang and Bekasi are in there as well). The list for the whole country
comes to this PC and is looked through here, every five minutes; without a place nobody is asked. The
toast waits while you are away or in quiet mode, and a click opens BMKG's map.

**This PC**: a short toast, without a sound, when the internet is gone (and for how long it was, once
it is back), when sound comes out of another device, when a drive is plugged in (with a button to
open it) or taken out, and when the charger is. Turn off what you don't want with
`"devices": { "internet": true, "sound": true, "drives": true, "charger": false }` in the same file, and
restart the bar (`alt+shift+r`).

## Your phone

`send` and `receive` in the launcher show a QR code below the clock. Scan it with the phone's
camera and a page opens in its browser: to download the files (music and video also play right
there), or to pick photos and files, which land in this PC's Downloads folder. They also lie on the
[shelf](#files-over-the-bar), so you can drag them to where you need them without looking for the
folder; its **From your phone** shows the same code as `receive`. No app, no account, no cable, and
nothing goes over the internet.

The phone has to be on the same network as the PC: its hotspot, your router or your Wi-Fi. When
there is more than one, pick it next to the code.

**The first time, Windows Firewall asks** whether `windland.exe` may be reached. Allow it, for public
networks too: Windows often counts your own router or hotspot as one. Cancel makes Windows block it
from then on without asking again; to be asked again, delete the `windland.exe` rules under
Inbound Rules in `wf.msc`. If Windows never asks, add the rule yourself in an admin PowerShell. It
only lets in devices on the same network:

```powershell
New-NetFirewallRule -DisplayName 'Windland share' -Direction Inbound -Program (Get-Command windland).Source -Protocol TCP -RemoteAddress LocalSubnet -Action Allow
```

- Only a phone that has seen the code gets in: the address holds a random key, and guessing closes it.
- It only runs while the card is there: until you close it, shortly after the last file, or after 5
  minutes without use.
- It is plain HTTP. On a network you share with strangers, like a café's, they could read along; use
  this PC's hotspot there.
- Files that come in never replace one you have, and Windows treats them like any download.
- At most 4 GB per file. Zip a folder first.

## Lyrics

The dashboard's music page shows the lyrics of what plays and follows along, for Spotify, YouTube,
AIMP or any other player that tells Windows where it is in the song. Click a line to go there. For a
video, or anything else without lyrics, only the player is left; its microphone looks for them anyway. They come from [LRCLIB](https://lrclib.net), a free database that people fill together.

A video's title is cleaned up before the search ("Official Video", "Cover by ..."), so a cover gets
the lyrics of the original. Is it the wrong song, or none? **Change** searches for what you type.
Japanese and Korean are shown in Latin letters, with the original under them; **Latin** turns that off.

When a cover starts at another moment or has its own tempo:

1. Press **Adjust** and click the line that is sung right now. The lyrics move there.
2. If they run off further on, click the right line once more. From the two, the panel works out the
   tempo and follows that.

It remembers this for each song. It cannot help with other words or with parts in another order, and
your own mixes are not in the database.

The title and the artist go to lrclib.net, but only while the lyrics are on the screen. What comes
back is kept for a month in `%LOCALAPPDATA%\windland\lyrics`. The Japanese readings come from the
IPADIC dictionary, which is part of `windland` ([license](helper/assets/japanese/COPYING)).

## Known caveats

- `alt+enter` is also "fullscreen" in some games and apps; GlazeWM grabs it first.
- No animations or blur like Hyprland; Windows does not expose its compositor.
- Elevated (admin) windows cannot be managed unless GlazeWM also runs elevated.
- Game mode pauses GlazeWM while a game is in front; for a game outside Steam, Epic, Riot,
  HoYoPlay, Xbox or GOG folders (Roblox is known too), add its exe to `game.apps` in
  `%APPDATA%\windland\settings.json`.
- The visualizer cannot hear an app that plays through ASIO: its sound goes straight to the audio
  interface, past Windows. For AIMP it reads along in the song's file instead (MP3, FLAC, M4A, WAV and
  whatever else Windows can read). For others a calm wave shows that something plays.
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
- [x] Media: volume per app on the music page (AIMP included), a switch when several apps play, AIMP covers from the music file or its folder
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
- [x] Files to and from the phone with a QR code (`send`, `receive`): a small web server in the helper that only runs while the card is there
- [x] Lock, sleep, restart and shut down from the launcher
- [x] Lyrics on the dashboard's music page that follow the song (LRCLIB), also for a cover with its own tempo, and in Latin letters for Japanese and Korean
- [x] Files dragged onto the bar: to Google Drive with the link copied, to the phone, or into another format (Filee)
- [x] A shelf (dashboard page 4): put files down on the bar, and drag them out again in another window. What the phone sends lies there too
- [x] What is left of the Claude plan, in the bar and the system panel
- [x] Claude Code sessions in the bar and the system panel: which ones work, and which ones wait for you
- [x] Apps open full, and only the ones you tile share the screen
- [x] Pictures of photos, videos and PDFs next to the launcher's file lists
- [x] Game mode: GlazeWM paused while the game is in front, fastest power plan, sync apps in efficiency mode, toasts held until the game closes
- [x] Visualizer: the pill beside the clock and the music page show the playing app's own sound (process loopback, FFT in the helper)
- [x] Visualizer for AIMP on ASIO, read from the song's file, and a calm wave while a song is silent
- [x] Files sent to Google Drive in the launcher (`sent`), to copy a link again
- [x] Warnings of heavy rain for your kecamatan, from BMKG
- [x] Toasts when the internet, the sound output, a drive or the charger changes
- [x] Icons and buttons that move: what they show is what they do

### Small things (later)

- [x] Test seek bar + live position (`windland media`) on Windows
- [x] Per-app window rules: games (Unity/Unreal) ignored; PC Manager, Steam, HoYoPlay, FL Studio, CapCut, Calculator, Task Manager open floating
