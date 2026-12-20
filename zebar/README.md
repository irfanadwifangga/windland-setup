# windland Zebar pack

Top bar + slide-in sidebar for GlazeWM. Material 3 dark theme with osu!-style motion
(springy hover/tap, click rings, bouncing workspace pill, drifting triangles).

| Widget | What |
|---|---|
| `bar` | Workspaces, media chip, CPU/RAM/battery, clock, sidebar button |
| `sidebar` | Volume, now playing, system meters. Closes on Esc, X, or clicking elsewhere |

## Develop

```powershell
bun install
bun run build      # type-check + build to dist/ (Zebar loads dist/*.html)
bun run dev        # rebuild on save
bun run preview    # open in a normal browser with fake data (http://localhost:5173/bar.html)
```

After a build, reload the widget from the Zebar tray menu (or restart Zebar).

`dist/` is committed so the pack works right after cloning, without a build step.
