# Known Issues / Hotspots (audit 2026-07-11/12, all items addressed)

## Invariants established by the audit — do not regress
- `src/internalApi.js` binds `INTERNAL_API_HOST || '0.0.0.0'`. Never loopback: the dashboard is a separate container calling `http://bot:4000`. Port is not published to the host; auth is `x-internal-secret`, compared with `crypto.timingSafeEqual` (length checked first — it throws on length mismatch).
- Random draws go through `utils/random.js` `shuffle` (Fisher–Yates). Never `sort(() => Math.random() - 0.5)`.
- Giveaway end/reroll live in `slashCommands/utility/giveaway.js` (`endGiveaway`, `rerollGiveaway`), used by both the slash command and the internal API. Single source of truth.
- `utils/schedule.js` `scheduleIn(fn, delay)` chunks delays past 2^31-1 ms (punishments, giveaways). `slashCommands/utility/remind.js` keeps its own copy on purpose: it tracks each chunk's timer so a reminder can be cancelled.
- Bot `Dockerfile` runs as `USER node`. `handlers/lavalinkHandler.js` has no password fallback; `utils/envCheck.js` warns when `LAVALINK_PASSWORD` is missing or left at `youshallnotpass`.
- Autorole is NOT reconciled at boot (that refetched every member of every guild). `guildMemberAdd` covers new joiners; admins run `/autorole sync` (batches of 10, `Promise.allSettled`).
- `GatewayIntentBits.GuildPresences` is deliberately absent — it cost a presence cache for every member to feed two `/userinfo` fields, which were removed.
- Money: see `mem:economy_invariants` (stakes are escrowed up front; a negative `updateBalance` returning `null` means the debit did NOT happen).

## Auto-moderation
`runAutoMod(message, guildData, options)` runs from **both** `messageCreate` and `messageUpdate` — an edit used to bypass every filter (post something harmless, edit it into a banned word/invite/mention flood). Edits pass `{ checkSpam: false }`: an edit burst is not a message flood. On an edit, auto-mod must run **before** the edit-snipe cache and the log, or `/editsnipe` hands the deleted content back.

Testing note: the spam tracker in `utils/automod.js` is a module-level Map keyed `guildId:userId`. Any test touching the spam filter needs its own author id, or it inherits counts from earlier tests in the file.

## messageCreate hot path (runs on every message — keep it query-free)
Three caches, all invalidated on bot-side writes; the dashboard writes straight to Mongo, so its changes take up to the TTL (30s) to land:
- `utils/guildConfig.js` `getCachedGuildConfig()` — never call `ensureGuildConfig` here, it is an upsert (a write per message). Any path that bypasses `updateGuildConfig`/`ensureGuildConfig` (`doc.save()` in `/toggleleveling`, `/starboard toggle`) must call `invalidateGuildConfig`.
- `utils/triggers.js` `matchTrigger()` — precompiled regexes; `/addtrigger` and `/removetrigger` call `invalidateTriggers`.
- `utils/afk.js` — in-memory key set, hydrated in `clientReady`, maintained by `/afk` and the AFK-return path. `mayBeAfk()` returns true when not yet hydrated, so a cold cache falls back to Mongo instead of dropping AFK status.

## Schema duplication
`models/*.js` and `dashboard/lib/models/*.ts` are separate copies. `tests/models/schemaParity.test.js` fails if a field exists on one side only — a model change must land in both trees. Field extraction: `tests/helpers/schemaFields.js` (parses source, since the dashboard's are TS).

## Context
- Repo docs and CI (`.github/`, README, LICENSE, CONTRIBUTING, SECURITY, CHANGELOG, CODE_OF_CONDUCT, `.env.example`) were deliberately deleted by the maintainer. Nothing runs lint/tests on PRs — verification is manual (`npm test`, `npm run lint`).
- compose overrides `MONGODB_URL`, `LAVALINK_HOST/PORT`, `BOT_INTERNAL_URL`: matching `.env` values are ignored inside Docker.

Full report: `AUDIT.md` at the repo root.
