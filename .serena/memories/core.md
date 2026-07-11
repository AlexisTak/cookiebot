# CookieBot — Core

Discord bot (discord.js v14, CommonJS) + optional Next.js dashboard. Two independent Node processes sharing one MongoDB, plus Lavalink for audio. Orchestrated by `docker-compose.yml` (services: lavalink, mongodb, bot, dashboard).

## Source map (bot, repo root)
- `src/index.js` — entrypoint: env check, mongo connect, loads 4 handlers, forwards raw gateway packets to Lavalink, starts internal API.
- `src/cmd.js` — publishes slash commands to Discord (**must be run after any command change**; restarting the bot does not publish).
- `src/clean.js <guildId>` — deletes leftover guild-scoped commands.
- `src/internalApi.js` — HTTP API the dashboard calls for actions needing a live gateway.
- `handlers/` — auto-discovery loaders (see `mem:conventions`).
- `events/`, `slashCommands/<category>/`, `handlers/components/`, `models/`, `utils/`, `data/`, `tests/`.

The dashboard is a separate project with its own rules: `mem:dashboard/core` (authorization invariant, Discord REST caching, its own verification commands).

## Project-wide invariants
- Per-guild config lives in a single `models/GuildSchema.js` document; every feature adds fields there and accesses via `utils/guildConfig.js`.
- Discord snowflakes stored as `String` (exceed Number.MAX_SAFE_INTEGER).
- Mongoose writes that can race use `utils/upsertRetry.js` (duplicate-key 11000 retry); moderation case numbers via `utils/cases.js`.
- Anything touching credits follows `mem:economy_invariants` — read it before writing a command with a bet, payout, or transfer. A negative `updateBalance` returning `null` means the money was NOT taken.
- Scheduling is in-memory `setTimeout` only; `events/clientReady.js` re-hydrates all pending work (giveaways, polls, reminders, punishments, lockdowns, stale heists, AFK cache) on boot. Anything scheduled must have a restore path there. Long delays go through `utils/schedule.js` `scheduleIn` (setTimeout overflows past 2^31-1 ms).
- `events/messageCreate.js` runs on every message and must stay query-free in the common case — it reads three in-memory caches. Read `mem:known_issues` before touching it, `utils/guildConfig.js`, `utils/triggers.js`, `utils/afk.js`, `src/internalApi.js` or the Dockerfile: it records the audited invariants those files now carry.
- Schemas are duplicated in `dashboard/lib/models/*.ts`; `tests/models/schemaParity.test.js` fails if the two sides drift.

Further: `mem:tech_stack`, `mem:conventions` (file shapes/style), `mem:suggested_commands`, `mem:task_completion`.
