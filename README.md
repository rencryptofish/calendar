# Calendar

Read-only desktop viewer for a Google Calendar secret iCal feed.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![CI](https://github.com/rencryptofish/calendar/actions/workflows/ci.yml/badge.svg)](https://github.com/rencryptofish/calendar/actions/workflows/ci.yml)

## Why this exists

I wanted to see my Google Calendar without launching a browser tab or installing the proprietary clients. This is a tiny Electron app that fetches the ICS feed, caches it locally, and renders day/week/month views. It does not write back to Google.

## Features

- Day, week (1–9 days), and month views
- Sidebar mini-calendar with today highlight and quick navigation
- Event details panel with attendees, organizer, RSVP status, and one-click join for Meet, Zoom, Teams, Webex, Jitsi, Whereby, Around, and Chime
- All-day events laid out as multi-day bars; timed events use a cascade overlap layout that preserves titles on the underlying block
- macOS menu-bar widget showing the current or next event with time remaining, plus a 5-item upcoming preview
- Encrypted local config via Electron `safeStorage`
- Conditional HTTP fetches (`If-None-Match` / `If-Modified-Since`) and a local SQLite cache, so the app works offline once you've synced once
- Keyboard-first navigation

## Requirements

- macOS 12+ on Apple Silicon
- Node.js 20+

Windows and Linux are not yet supported — see the [roadmap](#roadmap). Intel Macs may work but aren't tested; `electron-builder` is configured for `arm64` only.

## Install

For development:

```bash
git clone https://github.com/rencryptofish/calendar.git
cd calendar
npm install
npm run dev
```

To build and install Calendar as a macOS app:

```bash
git clone https://github.com/rencryptofish/calendar.git
cd calendar
make install
make install-app
```

`make install-app` builds the packaged Apple Silicon app and installs it as `/Applications/Calendar.app`, replacing any existing app at that path. After it finishes, launch Calendar from Applications or run:

```bash
open /Applications/Calendar.app
```

`postinstall` runs `electron-rebuild` to compile `better-sqlite3` against Electron's embedded Node. The first install can take a minute. If you hit a `NODE_MODULE_VERSION` error after installing, run:

```bash
npx electron-rebuild -f -w better-sqlite3
```

Tests use the `better-sqlite3-test` alias, which is compiled for your local Node ABI. If `npm test` fails with a `NODE_MODULE_VERSION` error after changing Node versions, rebuild only the test alias:

```bash
npm run rebuild:test-sqlite
```

## Configuration / first run

On first launch you'll be asked for your calendar's **Secret address in iCal format**. In Google Calendar:

1. Hover the calendar name → `⋮` → **Settings and sharing**
2. Scroll to **Integrate calendar**
3. Copy **Secret address in iCal format** (must end in `/basic.ics`)
4. Paste into the setup screen

> Anyone with this URL can read your calendar. Treat it like a password. If it leaks, reset it from Google Calendar settings.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `t` | Today |
| `d` / `w` / `m` | Day / Week / Month view |
| `j` / `k` or `←` / `→` | Navigate previous/next |
| `1`–`9` | Days shown in week view |
| `r` | Refresh |
| `Esc` | Close panel/settings |

## Where data lives

- Calendar config (encrypted): `<userData>/calendar-config.bin`
- Event cache (SQLite): `<userData>/calendar.db`

On macOS, `<userData>` resolves to `~/Library/Application Support/Calendar/`.

## Architecture overview

Three Electron processes, configured in `electron.vite.config.ts`:

- **Main** (`src/main/`) — Node. Database, ICS fetcher, IPC handlers, macOS tray.
- **Preload** (`src/preload/`) — Sandboxed bridge. Exposes `window.calendar` via `contextBridge`.
- **Renderer** (`src/renderer/`) — React app, no Node access (`contextIsolation: true`, `sandbox: true`).

The IPC surface is defined once in `src/main/ipc.ts` and mirrored in `src/preload/index.ts`. SQLite uses WAL mode with PRAGMA-based migrations in `src/main/db.ts`. Recurrence expansion runs through `ical.js` and materializes `EXPAND_YEARS_BACK = 2` to `EXPAND_YEARS_FORWARD = 3` years around now. Conditional fetches use stored `ETag` and `Last-Modified` headers; on `304` we just bump `fetched_at`, and on network failure we keep stale cache.

For the full rundown — process boundaries, schema migration rules, layout algorithms, gotchas — see [CLAUDE.md](CLAUDE.md).

## Tests

```bash
npm test               # one-shot run
npm run test:watch     # watch mode
npm run test:coverage  # with v8 coverage and 90% thresholds enforced
```

339 tests across the main process, preload bridge, and renderer (React Testing Library + jsdom). `better-sqlite3` is aliased to a separately installed copy in tests so the Electron-rebuilt binary in `node_modules/better-sqlite3` doesn't have to be rebuilt against the Node ABI.

If that aliased test binary gets stale after a Node upgrade, run `npm run rebuild:test-sqlite`. It rebuilds `node_modules/better-sqlite3-test` without touching the Electron-rebuilt `better-sqlite3` install used by the app.

Latest coverage:

| Metric     | Coverage |
| ---------- | -------- |
| Statements | 96.5%    |
| Branches   | 90.97%   |
| Functions  | 97.12%   |
| Lines      | 98.82%   |

## Roadmap

- Windows support (see [#2](https://github.com/rencryptofish/calendar/issues/2))
- Linux support (see [#3](https://github.com/rencryptofish/calendar/issues/3))
- Pre-built binaries / GitHub Releases (see [#4](https://github.com/rencryptofish/calendar/issues/4))

## Contributing

Issues and PRs welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup and coding conventions.

## Security

Please do not file public issues for security problems. See [SECURITY.md](SECURITY.md) for vulnerability reporting.

## License

MIT (see [LICENSE](LICENSE)). This project bundles `ical.js` (MPL-2.0) — see [NOTICE](NOTICE) for third-party attributions.
