# windland Zebar pack

Top bar + slide-in sidebar for GlazeWM. Material 3 dark theme with osu!-style motion
(springy hover/tap, click rings, bouncing workspace pill, drifting triangles).

| Widget | What |
|---|---|
| `bar` | Active window, workspaces with app icons, media chip, CPU/RAM/battery, clock, sidebar button |
| `sidebar` | Workspace overview (click a window to focus it), volume, now playing, system meters. `alt+n` opens it; closes on Esc, X, or clicking elsewhere. Seek bar uses `scripts/media.ps1` |

## Develop

```powershell
bun install
bun run build      # type-check + build to dist/ (Zebar loads dist/*.html)
bun run dev        # rebuild on save
bun run preview    # open in a normal browser with fake data (http://localhost:5173/bar.html)
```

After a build, reload the widget from the Zebar tray menu (or restart Zebar).

`dist/` is committed so the pack works right after cloning, without a build step.

## Helper scripts

Zebar has no API for seeking, the live media position or album art, so the sidebar runs a small
Windows PowerShell 5.1 script (WinRT needs 5.1, not `pwsh`). Allowed commands are
locked down in `zpack.json` -> `privileges.shellCommands`. Test them by hand:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\media.ps1 timeline
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\media.ps1 art
```

## Division of labour with WinRust

System settings (Wi-Fi/Bluetooth lists, brightness, night light, …) live in WinRust's
quick settings panel. This pack only does what WinRust can't: GlazeWM awareness
(workspaces, windows), media, and system info.
