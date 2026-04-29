# Contributing

Thanks for your interest. This is a small project maintained by one person — the goal is to keep it focused, readable, and honest about its scope.

## Development setup

- Node.js 20 or newer
- An Apple Silicon Mac (Windows and Linux aren't supported yet)

```bash
git clone https://github.com/rencryptofish/calendar.git
cd calendar
npm install
npm run dev
```

`postinstall` rebuilds `better-sqlite3` against Electron's embedded Node. If it fails, run `npx electron-rebuild -f -w better-sqlite3`.

Tests use a separate `better-sqlite3-test` alias compiled against your local Node ABI. If `npm test` fails with a `NODE_MODULE_VERSION` error after switching Node versions, run `npm run rebuild:test-sqlite`.

## Coding conventions

- TypeScript strict mode is on in both tsconfigs (`tsconfig.node.json` and `tsconfig.web.json`). Don't disable it.
- No emojis anywhere in the UI or in code.
- One CSS Module per component (`Foo.tsx` + `Foo.module.css`). Global theme tokens go in `src/renderer/src/styles/theme.css`.
- Prefer narrow, local helpers over shared utilities. If a function is used in one place, keep it in that file. Shared date math lives in `utils/dates.ts`; shared color logic in `utils/colors.ts` — follow that split.
- Path aliases: the renderer can use `@` (→ `src/renderer/src`) and `@shared` (→ `src/shared`). Main and preload use relative imports only — don't add aliases there, the tsconfigs won't pick them up.
- Comments should be terse and only explain why, not what. Match the existing style.

## Before submitting a PR

- `npm run typecheck` must pass (runs both Node and web configs).
- `npm test` must pass.
- `npm run build` must pass.
- No new emojis.
- Keep the diff focused. Unrelated cleanup belongs in a separate PR.

## Process

1. Fork the repo.
2. Create a branch off `main`.
3. Open a PR. CI runs `typecheck` and `build` on `macOS-14`. The PR template will prompt you for the rest.

## Reporting bugs / requesting features

Use the issue templates in [.github/ISSUE_TEMPLATE/](.github/ISSUE_TEMPLATE/). Bug reports should include macOS version, Node version, and steps to reproduce.

## Architecture context

[CLAUDE.md](CLAUDE.md) is the canonical reference for process boundaries, the IPC surface, schema migrations, recurrence expansion, layout algorithms, and known gotchas. Read it before making non-trivial changes — it'll save you time.
