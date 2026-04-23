# CLAUDE.md

Guidance for Claude Code when working in this repo.

## What this is

A read-only Electron desktop calendar. The user pastes a Google Calendar **secret iCal URL**; the app fetches the ICS feed, expands recurrences, stores events in SQLite, and renders Notion-Calendar-style day/week/month views. No write-back to Google — this is strictly a viewer.

Stack: Electron 34 · electron-vite · React 19 · TypeScript (strict) · better-sqlite3 · ical.js · luxon.

## Commands

- `npm run dev` — Electron + Vite HMR
- `npm run build` — builds main, preload, renderer into `out/`
- `npm run typecheck` — runs both `typecheck:node` (main/preload/shared) and `typecheck:web` (renderer)
- `npm start` — preview the built app

After install, `postinstall` runs `electron-rebuild` for `better-sqlite3`. If you see `NODE_MODULE_VERSION` errors, re-run `npx electron-rebuild -f -w better-sqlite3`.

Run `npm run typecheck` after any non-trivial change — both configs are strict and catch most issues without launching Electron.

## Process boundaries

Three entry points configured in `electron.vite.config.ts`:

- **Main** (`src/main/`) — Node. Database, ICS fetcher, IPC handlers, macOS tray. Output: `out/main/index.js`.
- **Preload** (`src/preload/`) — Sandboxed bridge. Exposes `window.calendar` via `contextBridge`. Types live in `index.d.ts` and augment the global `Window`.
- **Renderer** (`src/renderer/`) — React app. `src/renderer/src/App.tsx` is the root.

Path aliases in the renderer only: `@shared` → `src/shared`, `@` → `src/renderer/src`. Main/preload import `../shared/...` directly (no aliases there — don't add them, the tsconfig wouldn't pick them up).

The renderer has no Node access (`contextIsolation: true`, `sandbox: true`). Anything that needs `fs`, `electron`, `better-sqlite3`, etc. must go through `ipcMain.handle` in `src/main/ipc.ts` and be exposed on the `window.calendar` object in `src/preload/index.ts`.

## IPC surface

Defined once in `src/main/ipc.ts`, mirrored in `src/preload/index.ts`:

- `calendar:getConfig` → `CalendarConfig | null`
- `calendar:setConfig(cfg)` → `void`
- `calendar:clearConfig()` → `void`
- `calendar:getEvents(range)` → `CalendarEvent[]`
- `calendar:refresh()` → `void` (force-fetch, bypassing ETag)

When adding a channel: add the handler in `ipc.ts`, the wrapper in `preload/index.ts`, and rely on `CalendarApi = typeof api` to flow the types to the renderer.

## Data flow

`getEventsForRange` is the hot path. It:

1. Loads encrypted config via `safeStorage` (falls back to plaintext if the OS keystore is unavailable).
2. Ensures a `calendars` row exists (FK target for `events.calendar_id`). First-run bug fix lives in `ensureCalendarRow` — don't remove it.
3. If no prior fetch, **blocks** on an HTTP fetch + expand + store. Otherwise returns cached rows and kicks off background refresh.
4. Starts a 30-minute `setInterval` (unref'd) for periodic refresh. Separate from the renderer's own 5-minute `setInterval` poll and `window.focus` refresh.

Conditional fetch: stored `etag` + `last_modified` are sent as `If-None-Match` / `If-Modified-Since`. On 304 we just bump `fetched_at`. On network failure with existing data, we keep stale cache.

Recurrence expansion (`src/main/ics.ts` → `expand`): materializes `EXPAND_YEARS_BACK=2` to `EXPAND_YEARS_FORWARD=3` years around now, with `MAX_ITERATIONS=50_000` as a hard cap per master event. Overrides (VEVENTs with `RECURRENCE-ID`) are attached via `relateException` so Google's "edit this occurrence" events render correctly. Embedded `VTIMEZONE`s are registered globally once per tzid.

## Storage

SQLite at `<userData>/calendar.db`, WAL mode, FKs on. Schema managed by `migrate()` in `src/main/db.ts` keyed on `PRAGMA user_version`. `SCHEMA_VERSION = 2` currently. **Bumping the schema**: add a new `if (current < N)` block, bump `SCHEMA_VERSION`, and consider whether to invalidate cached expansions (clear `etag`/`last_modified`/`expanded_*` and delete from `events` like v2 does) so old rows are re-materialized with new columns.

Encrypted config at `<userData>/calendar-config.bin` via `safeStorage.encryptString`. On platforms without a keystore, it silently falls back to plaintext — acceptable because the ICS URL is already the only secret.

Only one calendar is supported at a time. `pruneOtherCalendars(keepId)` nukes everything else whenever a new URL is saved; this keeps the schema simple and prevents orphan rows.

## Event representation

`src/shared/types.ts::CalendarEvent` is the contract across all three processes.

- Timed events: `start`/`end` are ISO 8601 UTC instants. `tzid` is preserved **for display only** (e.g., "Calendar TZ: America/Los_Angeles" hint when the viewer is in a different zone). All layout math is done in the viewer's local zone.
- All-day events: `allDay: true`; `start`/`end` are civil dates `"YYYY-MM-DD"` and `end` is **exclusive** (iCal semantics). A one-day event on Apr 21 is `start: "2026-04-21", end: "2026-04-22"`. Don't subtract a day when rendering; do it only when formatting a user-facing "last day" label (`EventDetails.tsx::TimeBlock` shows the pattern).

The DB stores `start_iso`/`end_iso` vs. `start_date`/`end_date` in separate columns, gated by the `all_day` flag and backed by partial indexes. Range queries use both pairs so SQLite can pick the right index.

## Renderer layout notes

Week view (`WeekView.tsx::packDayEvents`) uses a **cascade overlap** layout, not Google's half-column split: lane 0 is full-width, each subsequent lane insets 12% from the left (capped at 60%), later lanes render on top. Preserves titles on the underlying big block. Overlap clusters are computed by a sweep so non-overlapping events later in the day return to full width. Touching events (B.start == A.end) stay in the same cluster on purpose.

Keyboard handler is in `App.tsx` and bails out on inputs/textareas/contenteditable. Shortcuts: `t`, `d`, `w`, `m`, `j`/`k`/arrows, `1`–`9`, `r`, `Esc`. When adding new shortcuts, keep that bail-out.

The calendar window uses `titleBarStyle: 'hiddenInset'` on macOS. Drag regions are CSS class `drag` (and `no-drag` for interactive elements inside them). Toolbar and setup screen both rely on this — if you add new chrome, apply `drag`/`no-drag` explicitly.

Colors: each event ends up with an `EventColor` enum value. If the user picked a color for the calendar, every event gets it; otherwise `pickColor(uid)` hashes the UID to pick from the 7-color palette. Colors resolve to `--event-<color>-bg|border|text` CSS vars defined in `src/renderer/src/styles/theme.css`. Use `eventStyleVars(color)` from `utils/colors.ts` to spread them onto a style object.

## Tray (macOS only)

`src/main/tray.ts` runs a 30-second timer updating the menu bar title and context menu. It reads straight from SQLite (doesn't re-fetch), so the tray is always consistent with whatever the window just rendered. `updateTrayNow()` is called after every `calendar:getEvents` and `calendar:refresh` IPC to force an immediate refresh. Non-macOS: `setupTray` is a no-op — don't wrap calls in platform checks at every callsite.

The tray icon is a 22×22 PNG template (black silhouette) inlined as a base64 data URL so there are no asset-resolution headaches across dev/prod. If you replace it, keep `setTemplateImage(true)` so macOS tints it correctly in light/dark menu bars.

## Conventions

- No emojis anywhere in the UI or code.
- TypeScript `strict` is on in both tsconfigs. `noEmit: true` — Vite handles transpilation.
- Prefer narrow, local helpers over shared utilities if a thing is used in one place. The current structure puts shared date math in `utils/dates.ts` and shared color logic in `utils/colors.ts`; follow that split.
- CSS Modules (`*.module.css`) per component. Global theme tokens in `styles/theme.css`; reset + body styles in `styles/globals.css`.
- Thin type shims for `ical.js` live in `src/main/ics.ts` (see `IcalTimeLike`, `IcalEventLike`, etc.). v2's bundled typings are incomplete; extend these shims rather than casting to `any`.

## Gotchas

- **First-run race**: `setConfig` → `refresh` can fire before the first `getEventsForRange`, so `forceRefresh` must call `ensureCalendarRow` itself. Already handled — if you refactor, keep it.
- **Background refresh timer is unref'd** so it doesn't block `app.quit`. Don't hold a Node reference to it elsewhere.
- **Schema v2 migration drops all cached events** to re-materialize attendees/organizer/conference URL. Any future migration that adds columns the expand step populates should do the same.
- ICS URL validation in `Setup.tsx` requires the full Google prefix (`https://calendar.google.com/calendar/ical/`) and `/basic.ics` suffix. If support for other providers is ever added, loosen this check there, not at the fetch layer.
- All-day **end is exclusive**. Every helper that touches all-day dates needs to respect this. Search for `endExclusive` in the codebase to see the convention.
