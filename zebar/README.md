# windland Zebar pack

Top bar with dropdown panels for GlazeWM. Material 3 dark theme with osu!-style motion
(springy hover/tap, click rings, bouncing workspace pill, drifting triangles).

| Bar area | Click to open |
|---|---|
| Workspaces + active window (left) | Workspace pills switch workspace |
| Clock (centre) | Dashboard, 2 pages: (1) time, weather + city, workspaces, notifications; (2) calendar with events |
| Media chip (right) | Now playing: cover, seek bar, controls, volume |
| CPU/RAM/battery chip (right) | System: 5-minute CPU/RAM graphs, cores, memory, battery |

Panels open inside the bar's own window (it grows while a panel is open), so they share
the bar's state. Close with Esc, a click outside, or the same item again.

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

Zebar has no API for seeking, the live media position or album art, so the bar runs a small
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

## Google Calendar (secret iCal address)

The dashboard reads events from one or more secret iCal addresses
(Google Calendar → Settings → your calendar → "Secret address in iCal format").
**That URL is a password for your calendar**, so it never goes in this repo. Save it with:

```powershell
New-Item -ItemType Directory -Force "$env:APPDATA\windland" | Out-Null
Read-Host "Paste the secret iCal URL" | Set-Content "$env:APPDATA\windland\ical-url.txt"
```

One URL per line for several calendars. `scripts/calendar.js` (built from
`scripts-src/calendar.ts`, run with bun) expands recurring events, returns the next
31 days and caches for 10 minutes in `%LOCALAPPDATA%\windland\calendar-cache.json`.
Test it by hand:

```powershell
bun .\scripts\calendar.js events
```

If the URL ever leaks, reset it in the same Google Calendar settings screen.

## Notifications (experiment)

Windows only lets packaged (MSIX) apps read notifications through its API, so
`scripts/notifications.js` reads the notification center's local database instead:
`%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db`, read-only.
That file's layout is undocumented; if a Windows update changes it, the dashboard says
so instead of breaking. Notifications cannot be dismissed or clicked from here; the card
links to the real notification center. Test by hand:

```powershell
bun .\scripts\notifications.js list
```

### Toasts (bottom-right)

The `toast` widget (started by the bar) runs `notifications.js watch`, which prints the list
whenever the database folder changes, and pops up a toast for each new notification, plus one
when the playing track changes. To avoid double pop-ups, turn off Windows' own banners:
Settings > System > Notifications > per app, "Show notification banners" off (notifications
still land in the notification center, so the toasts and the dashboard still see them).

Windows' own notification center can't be opened with WinRust (it hides the taskbar that
hosts it; even Win+N does nothing), so the dashboard card has "Lihat semua" to show the
full list instead.
