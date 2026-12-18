# windland Zebar pack

Top bar + slide-in sidebar for GlazeWM. Material 3 dark theme with osu!-style motion
(springy hover/tap, click rings, bouncing workspace pill, drifting triangles).

| Widget | What |
|---|---|
| `bar` | Workspaces, media chip, CPU/RAM/battery, clock, sidebar button |
| `sidebar` | Quick settings (Wi-Fi, Bluetooth, dark mode, DND shortcut), volume, now playing, system meters. `alt+n` opens it; closes on Esc, X, or clicking elsewhere. Seek bar uses `scripts/media.ps1`, toggles use `scripts/quick.ps1` |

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

Zebar has no API for seeking or for Wi-Fi/Bluetooth/theme, so the sidebar runs small
Windows PowerShell 5.1 scripts (WinRT needs 5.1, not `pwsh`). Allowed commands are
locked down in `zpack.json` -> `privileges.shellCommands`. Test them by hand:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\quick.ps1 status
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\media.ps1 timeline
```
