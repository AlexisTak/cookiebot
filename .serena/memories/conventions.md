# Conventions

## Auto-discovery file shapes (bot)
Handlers `readdirSync` their folder at boot — no registry to edit; a file with the wrong shape is skipped with a warning, not an error.
- `events/*.js`: `{ name, once?, execute(...args, client) }`; `name` must equal the discord.js event name.
- `slashCommands/<category>/*.js`: `{ data: SlashCommandBuilder, execute(interaction, client), permissions?, autocomplete? }`. Folder name becomes `command.category`. `permissions` (a `PermissionFlagsBits` value) is checked in `events/interactionCreate.js` **before** `execute` — never re-check it inside the command.
- `handlers/components/*.js`: `{ type: 'button'|'modal', id | prefix, execute(interaction) }`, or an array of such objects. `resolveComponent()` matches exact `id` first, then `prefix` in registration order; use `prefix` for customIds carrying dynamic data.
- Do not add a new slashCommands category folder for fewer than ~3 related commands.

## Bot code style
- 4-space indent, single quotes, semicolons, `require`/`module.exports`.
- Replies: `MessageFlags.Ephemeral` (never `ephemeral: true`). `deferReply()` + `editReply()` for anything hitting DB/API (3s interaction deadline).
- Every fallible Discord call is guarded (`.catch(() => {})` / try-catch); an uncaught rejection in an interaction path is a bug.
- Logging: `const logger = require('../utils/log').scope('name')`; levels via `LOG_LEVEL`.
- Models: one file per collection, explicit compound `.index(...)` for any multi-field query.

## Dashboard
- 2-space indent, double quotes, ESM/TS.
- Route per feature: `app/dashboard/[guildId]/<feature>/{page.tsx, actions.ts, actions.test.ts}`. `page.tsx` = server component reading Mongo; `actions.ts` = `"use server"`.
- **Every server action starts with `await requireGuildAccess(guildId)` then `await connectDB()`.** A `guildId` from URL/form is never trusted alone.
- Discord REST reads go through `lib/discord.ts`, which has 5s in-memory caches and serves stale on 429 — do not call the Discord API directly from pages.
- UI: `SectionForm` (server-action submit + dirty tracking), `Field`, `SettingsCard`; classes collected in a local `STYLES` object, colors via CSS vars (`var(--primary)`…).

## Tests
Mirror the source tree: `tests/<same relative path>.test.js` (Jest) and colocated `*.test.ts` / `lib/__tests__` (Vitest). Touching a file means updating its test.

## Git
Conventional Commits (`feat:`, `fix:`) with PR number appended; branch off `main`.
