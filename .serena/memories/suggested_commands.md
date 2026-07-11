# Suggested Commands

Dev machine is Windows; the shell used by tooling here is PowerShell (`&&` chaining is unavailable — use `;` / `if ($?)`). Git Bash is also available. `restart.sh`/`start.sh`/`stop.sh` are bash scripts (run under Git Bash or WSL).

## Bot (repo root)
- `npm install` — required before anything; `node_modules/` is not present in a fresh clone.
- `npm start` / `npm stop` — `docker compose up -d` / `down` (whole stack).
- `./restart.sh` — restart lavalink, rebuild bot, re-register commands, rebuild dashboard. Flags: `--commands`, `--bot`, `--dashboard`, `--lavalink`.
- `node src/cmd.js` — publish slash commands (also `./restart.sh --commands`). Needed after any change to `slashCommands/`.
- `node src/index.js` — run bot locally (needs `.env`, reachable Mongo + Lavalink; set `LAVALINK_HOST=127.0.0.1`).
- `npm test` (jest) — single file: `npm test -- tests/utils/economy.test.js`; single test: `npm test -- -t "name"`.
- `npm run lint` (eslint).

## Dashboard (`cd dashboard`)
- `npm install`, `npm run dev`, `npm run build`, `npm test` (vitest; single file: `npm test -- lib/__tests__/authorize.test.ts`), `npm run lint`.

## Docker debugging
- `docker compose logs -f bot` / `dashboard` / `lavalink`.
- `docker compose ps` — health status comes from the HEALTHCHECKs (`/internal/health` on bot:4000, `/api/health` on dashboard:3000).
