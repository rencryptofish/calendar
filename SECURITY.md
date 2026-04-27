# Security Policy

## Reporting a vulnerability

Please report security issues privately, not in public issues.

**Preferred channel**: open a [GitHub Security Advisory](https://github.com/rencryptofish/calendar/security/advisories/new) (Settings → Security → Report a vulnerability). This keeps the report visible only to maintainers until a fix is published.

You can expect an acknowledgement within **7 days**. If you don't hear back in that window, feel free to ping by opening a low-detail public issue ("submitted a security advisory, requesting acknowledgement") so I notice it.

## Scope

In scope:

- The application code itself (main, preload, renderer)
- The IPC surface (`src/main/ipc.ts` and the matching preload bridge)
- The storage layer (SQLite, encrypted config via `safeStorage`)
- The ICS fetch path (HTTP client, header handling, response parsing)

Out of scope:

- Vulnerabilities in user-supplied ICS feed *content*. The app renders feed data but does not execute it. Malicious calendar content that exploits a parser bug **is** in scope; content that simply contains misleading text is not.
- Vulnerabilities in Electron itself. Report those upstream at [electron/electron](https://github.com/electron/electron/security).
- Vulnerabilities in `better-sqlite3`, `ical.js`, `luxon`, or other dependencies. Report upstream; I'll bump the version once a fix lands.

## Threat model

This is a single-user desktop app with no server component.

- The encrypted config file (`calendar-config.bin`) is written via Electron's `safeStorage`, which uses the OS keystore (Keychain on macOS). On platforms without a keystore, `safeStorage` falls back to plaintext. That fallback is acceptable here because the iCal URL is the only secret the app stores, and it's already a "treat-like-a-password" credential — anyone with filesystem access to the user's home directory could read it regardless.
- Network exposure is outbound HTTPS only, to the calendar provider. No inbound network surface.
- No telemetry, no analytics, no auto-update mechanism. Updates are manual via `git pull` and `npm run build`.
