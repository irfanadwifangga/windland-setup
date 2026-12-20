# Windland

Hyprland-ish setup for Windows: tiling, keyboard-driven, with a floating top bar, dropdown panels and
bottom-right toasts. Runs alongside [WinRust](https://github.com/Lemxy/WinRust) (search, debloat,
system settings and its floating bottom bar).

| Part | Tool |
|---|---|
| Tiling WM | [GlazeWM](https://github.com/glzr-io/glazewm) |
| Bar + panels | [Zebar](https://github.com/glzr-io/zebar) with the `windland` pack in [`zebar/`](zebar/README.md) |
| Launcher | WinRust search (`alt+space`, not managed here) |
| Scripts | [Bun](https://bun.sh) (calendar, notifications, `alt+f` zoom) |
| Terminal | [WezTerm](https://wezterm.org) (`alt+enter`) |

## Install

```powershell
# Optional but recommended: create a restore point first (admin PowerShell)
Checkpoint-Computer -Description 'Before Windland' -RestorePointType MODIFY_SETTINGS

pwsh -File .\scripts\install.ps1
```

The script installs GlazeWM, Zebar, Bun and WezTerm with winget, sets `GLAZEWM_CONFIG_PATH` to
`glazewm\config.yaml` in this folder (edits are live after `alt+shift+r`), and links
`zebar\` into `~\.glzr\zebar\windland` so Zebar starts with the windland bar.

Undo: `pwsh -File .\scripts\uninstall.ps1` (removes the config pointer and the pack link, apps stay).
Add `-RemoveData` to also delete `%APPDATA%\windland` (iCal address) and `%LOCALAPPDATA%\windland` (cache).

## Repo layout

| Path | What |
|---|---|
| `glazewm/config.yaml` | GlazeWM config (read via `GLAZEWM_CONFIG_PATH`) |
| `glazewm/zoom.ts` | `alt+f` zoom below the bar (GlazeWM IPC via `ipc.ts`, run with bun) |
| `zebar/` | Zebar pack `windland`: `bar` (panels, dashboard) and `toast` widgets (Vite + React + TS), helper scripts in `zebar/scripts/` |
| `scripts/install.ps1` / `uninstall.ps1` | Set up / undo everything on a machine |

After changing anything in `zebar/src`, run `bun run build` in `zebar/` and commit `zebar/dist/` too.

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
| `alt+f` | Zoom: show the focused window alone below the bar, other windows stay open. Again to undo (back to tiling, or a floating app back to its old size and place). Runs `glazewm/zoom.ts` with bun |
| `alt+shift+f` | Real fullscreen (covers the bar) |
| `alt+t` | Flip tiling direction |
| `alt+m` | Minimize |
| `alt+r` | Resize mode (h/j/k/l, `esc` to exit) |
| `alt+shift+r` | Reload config and restart the Zebar bar |
| `alt+shift+p` | Pause WM (handy for games) |
| `alt+shift+e` | Quit GlazeWM |
| `alt+/` | Cheatsheet of all shortcuts (read from this config); `esc` or `alt+/` closes it |

## Known caveats

- `alt+enter` is also "fullscreen" in some games and apps; GlazeWM grabs it first.
- No animations or blur like Hyprland; Windows does not expose its compositor.
- Elevated (admin) windows cannot be managed unless GlazeWM also runs elevated.
- Pause the WM (`alt+shift+p`) before playing games with anti-cheat.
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
- [x] Center "island": clock + next event; briefly shows "timer done"
- [x] Bottom-right toasts: new notifications (live) and track changes
- [x] Fokus page (dashboard page 3): Pomodoro (15/25/50 min, 5 min break, 15 min every 4th), timer and stopwatch with laps; all pausable. A chip in the bar shows the running one
- [x] Network speed in the system chip
- [x] Shortcut cheatsheet (`alt+/`), drive space in the system panel, eye-break reminder (20-20-20) as a toast

### Small things (later)

- [x] Test seek bar + live position (`zebar/scripts/media.ps1`) on Windows
- [x] Per-app window rules: games (Unity/Unreal) ignored; PC Manager, Steam, HoYoPlay, FL Studio, CapCut, Calculator, Task Manager open floating
