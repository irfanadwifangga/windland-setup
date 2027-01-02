# windland Zebar pack

Top bar, panels, toasts and launcher for GlazeWM. Every Windows call goes through the
`windland` helper (`helper/`); the commands each widget may run are listed in `zpack.json`.

| Widget | What |
|---|---|
| `bar` | Workspaces, active window, clock with the pinned event, what plays beside it, CPU/RAM/network/battery and the Claude limits. The panels slide out of it, one at a time: dashboard (overview with Today card, calendar, focus, music with the lyrics from `src/shared/lyrics/`), system, and what can be done with files you drag over it |
| `toast` | Toasts that slide out of the bar below the clock: notifications, Claude Code, calendar reminders, timers, eye breaks, colors picked, Claude limits, and the cards for files: the QR code for your phone, Google Drive, another format |
| `launcher` | `alt+space`: apps, files, recent projects, windows, commands, sums and units (`src/launcher/calc/`), and the lists you type (`.pdf`, `/music`, `note`, `timer`, `git`, `dev`, `qr`, `send`, ...) |

## Develop

```powershell
bun install
bun run build      # type-check + build to dist/ (Zebar loads dist/*.html)
bun run dev        # rebuild on save
bun run preview    # open in a normal browser with fake data (http://localhost:5173/bar.html)
bun test           # the parts without a screen: sums, units, timers, the launcher's ranking, lyrics timing
```

After a build, reload the widget from the Zebar tray menu (or restart Zebar).

`dist/` is committed so the pack works right after cloning, without a build step.
