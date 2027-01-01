# windland Zebar pack

Top bar, panels, toasts and launcher for GlazeWM. Every Windows call goes through the
`windland` helper (`helper/`); the commands each widget may run are listed in `zpack.json`.

| Widget | What |
|---|---|
| `bar` | Workspaces, active window, media chip with visualizer, CPU/RAM/network/battery, clock with the pinned event. The panels slide out of it: dashboard (overview with Today card, calendar, focus), media, system |
| `toast` | Toasts that slide out of the bar below the clock: notifications, Claude Code, calendar reminders, timers, eye breaks, colors picked |
| `launcher` | `alt+space`: apps, files, recent projects, windows, commands, sums and units (`src/launcher/calc/`), and the lists you type (`.pdf`, `/music`, `note`, `timer`, `git`, `dev`, `qr`, ...) |

## Develop

```powershell
bun install
bun run build      # type-check + build to dist/ (Zebar loads dist/*.html)
bun run dev        # rebuild on save
bun run preview    # open in a normal browser with fake data (http://localhost:5173/bar.html)
bun test           # the parts without a screen: sums, units, timers, the launcher's ranking
```

After a build, reload the widget from the Zebar tray menu (or restart Zebar).

`dist/` is committed so the pack works right after cloning, without a build step.
