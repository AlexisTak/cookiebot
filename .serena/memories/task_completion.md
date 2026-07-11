# Task Completion Checklist

Bot code touched (repo root):
1. `npm run lint`
2. `npm test` (add/update the mirrored test under `tests/`)
3. If `slashCommands/` changed: `node src/cmd.js` (or `./restart.sh --commands`) — otherwise Discord still serves the old command definitions.
4. If a model in `models/` changed: mirror it in `dashboard/lib/models/*.ts`.
5. If new scheduled work was added (`setTimeout`): add a restore path in `events/clientReady.js`, and chunk delays > 2^31-1 ms.

Dashboard touched (`cd dashboard`):
1. `npm run lint`
2. `npm test` (vitest)
3. `npm run build` for anything touching server components / config.

Full-stack verification: `./restart.sh` then `docker compose ps` (all services healthy) and `docker compose logs -f bot`.
