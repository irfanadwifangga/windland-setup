# Windland

Hyprland-ish setup for Windows: tiling, keyboard-driven, with a custom top bar and sidebar.
Runs alongside [WinRust](https://github.com/Lemxy/WinRust) (search, debloat); its bar is meant to be turned off.

| Part | Tool |
|---|---|
| Tiling WM | [GlazeWM](https://github.com/glzr-io/glazewm) |
| Bar + sidebar | [Zebar](https://github.com/glzr-io/zebar) with the `windland` pack in [`zebar/`](zebar/README.md) |
| Launcher | WinRust search (`alt+space`, not managed here) |

## Install

```powershell
# Optional but recommended: create a restore point first (admin PowerShell)
Checkpoint-Computer -Description 'Before Windland' -RestorePointType MODIFY_SETTINGS

pwsh -File .\scripts\install.ps1
```

The script installs GlazeWM and Zebar with winget, sets `GLAZEWM_CONFIG_PATH` to
`glazewm\config.yaml` in this folder (edits are live after `alt+shift+r`), and links
`zebar\` into `~\.glzr\zebar\windland` so Zebar starts with the windland bar.

Undo the config pointer: `pwsh -File .\scripts\uninstall.ps1`.

## Repo layout

| Path | What |
|---|---|
| `glazewm/config.yaml` | GlazeWM config (read via `GLAZEWM_CONFIG_PATH`) |
| `zebar/` | Zebar pack `windland`: bar + sidebar (Vite + React + TS), helper scripts in `zebar/scripts/` |
| `scripts/install.ps1` / `uninstall.ps1` | Set up / undo everything on a machine |

After changing anything in `zebar/src`, run `bun run build` in `zebar/` and commit `zebar/dist/` too.

## Keybindings

Modifier is `alt`. The Win key is avoided because Windows reserves many of its combos.

| Keys | Action |
|---|---|
| `alt+enter` | Open Windows Terminal |
| `alt+q` | Close window |
| `alt+n` | Open sidebar (Esc or click outside to close) |
| `alt+h/j/k/l` or arrows | Focus left/down/up/right |
| `alt+shift+h/j/k/l` | Move window |
| `alt+1..9` | Go to workspace |
| `alt+shift+1..9` | Send window to workspace and follow |
| `alt+s` / `alt+a` | Next / previous active workspace |
| `alt+d` | Last used workspace |
| `alt+v` | Toggle floating |
| `alt+f` | Toggle fullscreen |
| `alt+t` | Flip tiling direction |
| `alt+m` | Minimize |
| `alt+r` | Resize mode (h/j/k/l, `esc` to exit) |
| `alt+shift+r` | Reload config |
| `alt+shift+p` | Pause WM (handy for games) |
| `alt+shift+e` | Quit GlazeWM |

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
- [ ] CPU/RAM graphs, calendar, weather
- [ ] Volume OSD

### Small things (later)

- [ ] Test seek bar + live position (`zebar/scripts/media.ps1`) on Windows
- [ ] `alt+n` as a real toggle (BroadcastChannel attempt failed; needs another way)
- [ ] Optional click sounds
- [ ] Tune focus grace (`FOCUS_GRACE_MS`) if the sidebar still sometimes fails to show
- [ ] Per-app window rules after a few days of daily use
