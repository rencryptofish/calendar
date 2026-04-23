# Calendar

A read-only, Notion-Calendar-style desktop app for viewing a Google Calendar via its secret iCal URL. Built with Electron, React 19, and TypeScript.

> This app does not write to your calendar. It fetches the ICS feed, caches it locally, and renders day/week/month views.

## Features

- Day, week (1–9 days), and month views
- Sidebar mini-calendar with today highlight and quick navigation
- Event details panel with attendees, organizer, RSVP status, and one-click join for Meet / Zoom / Teams / Webex / Jitsi / Whereby / Around / Chime
- All-day events laid out as multi-day bars; timed events use a Google-Calendar-style cascade for overlaps
- macOS menu-bar widget showing the current or next event with time remaining, plus a 5-item upcoming preview
- Encrypted local config via Electron `safeStorage`
- Conditional HTTP fetches (`If-None-Match` / `If-Modified-Since`) and a local SQLite cache, so the app works offline once you've synced once
- Keyboard-first: `t` today · `d`/`w`/`m` view · `j`/`k` or arrows to navigate · `1`–`9` days in week · `r` refresh · `Esc` close panel/settings

## Getting started

```bash
npm install
npm run dev
```

On first launch you'll be asked for your calendar's **Secret address in iCal format**. In Google Calendar:

1. Hover the calendar name → `⋮` → **Settings and sharing**
2. Scroll to **Integrate calendar**
3. Copy **Secret address in iCal format** (must end in `/basic.ics`)
4. Paste into the setup screen

> Anyone holding that URL can read your calendar. Treat it like a password. If it leaks, reset it from Google Calendar settings.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Electron app with Vite HMR for the renderer |
| `npm run build` | Type-check then build the main, preload, and renderer bundles to `out/` |
| `npm start` | Preview the production build |
| `npm run typecheck` | Type-check both the Node (main/preload) and web (renderer) projects |

`postinstall` runs `electron-rebuild` to compile `better-sqlite3` against Electron's embedded Node. If you hit a native-module error after installing, re-run `npm install` or `npx electron-rebuild -f -w better-sqlite3`.

## Requirements

- Node.js 20+
- Electron 34 (installed as a dev dep)
- macOS, Windows, or Linux — the menu-bar widget is macOS-only; the rest works cross-platform

## Where data lives

- Calendar config (encrypted): `<userData>/calendar-config.bin`
- Event cache (SQLite): `<userData>/calendar.db`

`<userData>` resolves to the per-platform Electron user data directory (e.g. `~/Library/Application Support/notion-calendar-readonly` on macOS).

## License

Private / unreleased.
