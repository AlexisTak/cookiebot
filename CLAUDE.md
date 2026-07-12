# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

A Discord bot (discord.js v14, CommonJS, Node >= 22) with music via Lavalink and MongoDB persistence, plus an **optional Next.js 16 dashboard** (`dashboard/`, TypeScript, App Router, Tailwind v4) for per-guild configuration and moderation. Both processes talk to the same MongoDB; the dashboard reaches the bot over a private HTTP API for actions that need a live gateway connection.

## Commands

Bot (repo root):

```bash
npm start                 # docker compose up -d (bot + lavalink + mongodb + dashboard)
npm stop                  # docker compose down
./restart.sh              # restart lavalink, rebuild bot, re-register commands, rebuild dashboard
./restart.sh --commands   # re-register slash commands only
./restart.sh --bot        # rebuild + restart bot container only
./restart.sh --dashboard  # rebuild + restart dashboard container only
npm test                  # jest (tests/), ignores dashboard/
npm test -- tests/utils/economy.test.js      # single file
npm test -- -t "some test name"              # single test by name
npm run lint              # eslint (ignores dashboard/, data/, lavalink/)

node src/index.js         # run bot locally (needs .env + reachable mongo/lavalink)
node src/cmd.js           # push slash commands to Discord — required after any command change
node src/clean.js <guildId>   # delete leftover guild-scoped commands
```

Dashboard (`cd dashboard`):

```bash
npm run dev               # next dev
npm run build
npm test                  # vitest run
npm test -- lib/__tests__/authorize.test.ts   # single file
npm run lint
```

Config lives in `.env` at repo root (see `.env.example`); both bot and dashboard containers read it via `env_file`. Required: `Token`, `ClientID`, `MONGODB_URL` — the bot exits at boot if any is missing (`utils/envCheck.js`). Optional vars degrade a single feature and only warn.

## Architecture

### Auto-discovery loading (bot)

`src/index.js` connects Mongo, then invokes four handlers that scan directories at boot. Nothing is registered by hand — dropping a correctly shaped file into the right folder is the whole registration step:

- `handlers/eventHandler.js` → every `.js` in `events/`. Export `{ name, once?, execute(...args, client) }`; `name` must match the discord.js event exactly. The handler wraps `execute` so a rejection logs instead of crashing.
- `handlers/slashCommandHandler.js` → every `.js` under `slashCommands/<category>/`. Export `{ data: SlashCommandBuilder, execute(interaction, client), permissions?, autocomplete? }`. The folder name becomes `command.category`. Files missing `data` or `execute` are skipped with a warning.
- `handlers/componentHandler.js` → every `.js` in `handlers/components/`. Export `{ type: 'button'|'modal', id | prefix, execute(interaction) }`, or an array of such objects. `resolveComponent()` matches exact `id` first, then `prefix` in registration order — use `prefix` for customIds carrying dynamic data (`giveaway_enter_<messageId>`).
- `handlers/lavalinkHandler.js` → `client.lavalink` (LavalinkManager). `src/index.js` forwards raw gateway packets to it for voice state tracking.

`events/interactionCreate.js` is the router: it checks a command's optional `permissions` field (a `PermissionFlagsBits` value) *before* `execute`, so commands don't repeat that check, and it dispatches buttons/modals through `resolveComponent`.

**Slash command changes require running `node src/cmd.js`** (or `./restart.sh --commands`) to publish them to Discord — restarting the bot alone does nothing.

Every command is registered **guild-only**: `src/cmd.js` calls `setContexts(InteractionContextType.Guild)` on each builder, so no individual command has to remember it. This is not cosmetic — in a DM `interaction.member` is `null`, and the permission check in `events/interactionCreate.js` would throw before the command could answer. That router also re-checks `interaction.inGuild()` at runtime, because a command published before this policy stays DM-visible until it is re-registered.

### Data layer

`models/*.js` — one Mongoose model per collection. Discord snowflakes are stored as `String` (they exceed `Number.MAX_SAFE_INTEGER`). `models/GuildSchema.js` is the single per-guild config document; every feature (automod, starboard, anti-raid, leveling, tickets, birthdays, suggestions…) adds its fields there and reads them via `utils/guildConfig.js` (`getGuildConfig` / `ensureGuildConfig` / `updateGuildConfig`).

Concurrency helpers worth reusing rather than reinventing:

- `utils/upsertRetry.js` — `findOneAndUpdate` upserts can race and lose with duplicate-key `11000`; retries without upsert.
- `utils/cases.js` — `createCase()` allocates the next per-guild moderation case number with retry on `11000`. All moderation actions go through it.

### Bot ↔ dashboard boundary

The dashboard has no Discord gateway connection, so anything requiring live Discord I/O is POSTed to the bot's internal API (`src/internalApi.js`, port `$INTERNAL_API_PORT`, default 4000). It binds `$INTERNAL_API_HOST`: `127.0.0.1` for a bare-metal run, but compose overrides it to `0.0.0.0` — bound to the container's own loopback the API is unreachable from the dashboard container, and every giveaway/suggestion action fails. The port is never published to the host, so it only exists on the compose network.

- `GET /internal/health` — unauthenticated; used by the Docker HEALTHCHECK.
- `POST /internal/giveaway/end`, `/internal/giveaway/reroll`, `/internal/suggestion/status` — require header `x-internal-secret` matching `INTERNAL_API_SECRET`. Dashboard reaches these at `BOT_INTERNAL_URL` (`http://bot:4000` in compose).

Everything else the dashboard does is a direct MongoDB write.

### Dashboard structure

Route per feature: `app/dashboard/[guildId]/<feature>/{page.tsx, actions.ts, actions.test.ts}`. `page.tsx` is a server component that reads Mongo; `actions.ts` holds `"use server"` server actions. Every action **must** start with:

```ts
await requireGuildAccess(guildId);   // lib/authorize.ts — re-checks Manage Guild via Discord API
await connectDB();                   // lib/db.ts — cached global mongoose connection
```

Never trust a `guildId` coming from the URL or form body without `requireGuildAccess`. Auth is a Discord OAuth flow (`app/api/auth/*`) storing an iron-session cookie (`lib/session.ts`, needs `SESSION_SECRET` >= 32 chars).

`dashboard/lib/models/*.ts` **duplicates** the bot's Mongoose schemas for the same collections. A schema change in `models/` usually needs the mirrored change in `dashboard/lib/models/`.

Shared UI: `components/SectionForm.tsx` (submit + dirty-tracking wrapper around a server action), `Field.tsx`, `SettingsCard.tsx`. Styling is Tailwind v4 with CSS variables (`var(--primary)`, `var(--bg-dark)`, …) defined in `app/globals.css`; components collect class strings in a local `STYLES` object.

## Conventions

- Bot code: CommonJS `require`, 4-space indent, single quotes, semicolons. Dashboard: ESM/TS, 2-space indent, double quotes.
- Use `MessageFlags.Ephemeral` (not the deprecated `ephemeral: true`) for error/confirmation replies.
- `deferReply()` + `editReply()` for anything doing DB or API work (3-second interaction deadline).
- Logging goes through `utils/log.js`: `const logger = require('../utils/log').scope('name')`. Level via `LOG_LEVEL` (error/warn/info/debug).
- Guard fallible Discord calls with `.catch(() => {})` or try/catch — an uncaught rejection in an interaction path is a bug.
- Tests mirror the source tree: `tests/<same relative path>.test.js` (Jest, bot) and colocated `*.test.ts` / `lib/__tests__/` (Vitest, dashboard). Touching a file means updating its test.
- Git history uses Conventional Commits (`feat:`, `fix:`) with the PR number appended; branch off `main`.
