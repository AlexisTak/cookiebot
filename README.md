# CookieBot

A self-hostable Discord bot with music, moderation, economy, leveling, giveaways, tickets, and a web dashboard for per-guild configuration.

- **Bot**: Node.js 22, discord.js v14, Mongoose, Lavalink for audio
- **Dashboard**: Next.js 16, App Router, TypeScript, Tailwind v4
- **Storage**: MongoDB (shared by bot and dashboard)
- **Deployment**: Docker Compose (bot + Lavalink + MongoDB + dashboard)

## Features

- **Moderation**: bans, kicks, mutes, warnings, automod (anti-spam, link filter, word triggers), anti-raid, mod cases with audit log
- **Economy**: currency, daily streak, gambling (coinflip, blackjack, heist, hangman, wordle), shop, inventory
- **Leveling**: XP per message, level-up roles, leaderboard
- **Music**: Lavalink-powered playback, queue, playlists, search (YouTube/SoundCloud/etc.)
- **Engagement**: giveaways, polls, suggestions, reaction roles, starboard, reminders, AFK
- **Utility**: user/server info, snipe, avatar, embed builder, weather, GitHub lookup
- **Tickets**: per-guild support tickets with transcript export
- **Dashboard**: Discord OAuth2, manage every per-guild setting from the browser

Slash commands are organized in 11 categories (92 total) — see `slashCommands/` for the full list.

## Quick start (Docker)

Requirements: Docker + Docker Compose, a Discord application with a bot token.

```bash
# 1. Clone
git clone https://github.com/your-org/cookiebot.git
cd cookiebot

# 2. Configure
cp .env.example .env
# Edit .env: fill Token, ClientID, SESSION_SECRET, CLIENT_SECRET.
# Generate secrets:
#   SESSION_SECRET=$(openssl rand -base64 48)
#   INTERNAL_API_SECRET=$(openssl rand -hex 32)

# 3. Start
npm start            # docker compose up -d

# 4. Register slash commands with Discord
./restart.sh --commands

# 5. Open the dashboard
# http://localhost:3000
```

To stop: `npm stop`. To restart: `./restart.sh`. The restart script rebuilds containers, re-publishes commands, and brings everything back up.

## Local development (no Docker)

Requirements: Node 22, a reachable MongoDB and Lavalink instance (the easiest way is still `npm start` for these).

```bash
# Bot
npm install
node src/index.js
node src/cmd.js   # publish slash commands once

# Dashboard (separate terminal)
cd dashboard
npm install
npm run dev
```

Use `nodemon` or `node --watch` while iterating on bot code. The `handlers/*.js` files auto-discover new events/commands/components at boot — no registration step beyond `node src/cmd.js` for new slash commands.

## Configuration

All configuration lives in `.env` at the repo root. The bot hard-exits at boot (`utils/envCheck.js`) if `Token`, `ClientID`, or `MONGODB_URL` is missing. Optional vars degrade a single feature with a warning; see `.env.example` for the full list and what each one does.

Notable optional vars:

- `WEATHER_API_KEY` — `/weather` command
- `GITHUB_TOKEN` — raises `/github` rate limit from 60/hr to 5000/hr
- `INTERNAL_API_SECRET` — required for the dashboard to end/reroll giveaways
- `LAVALINK_PASSWORD` — change from the sample value `youshallnotpass` in both `.env` and `lavalink/application.yml`

## Tests

```bash
npm test                  # bot: jest
npm test -- tests/utils/economy.test.js   # single file
npm test -- -t "name"     # single test by name
npm run lint              # bot: eslint

cd dashboard
npm test                  # vitest
npm run lint
```

CI runs both suites on every push and PR to `main` — see `.github/workflows/ci.yml`.

## Project structure

```
.
├── src/                # bot entry: index.js, cmd.js, internalApi.js, clean.js
├── events/             # discord.js event handlers (auto-discovered)
├── slashCommands/      # slash commands, one folder per category
├── handlers/           # event/component/slash/lavalink loaders
├── handlers/components/ # button & modal handlers (auto-discovered)
├── models/             # Mongoose schemas (one per collection)
├── utils/              # shared helpers (guild config, log, cases, upsertRetry…)
├── tests/              # mirrors src/events/handlers/slashCommands/utils layout
├── dashboard/          # Next.js 16 app (TypeScript, Tailwind v4)
│   ├── app/            # App Router pages and server actions
│   ├── lib/            # authorize, session, models (duplicates bot schemas)
│   └── components/     # shared UI (SectionForm, Field, SettingsCard)
├── lavalink/           # Lavalink application.yml and plugins
├── docker-compose.yml  # bot + lavalink + mongodb + dashboard
├── Dockerfile
└── restart.sh          # rebuild + re-register + restart helper
```

## Architecture notes

- **Auto-discovery.** Drop a file in `events/`, `slashCommands/<category>/`, or `handlers/components/` and it is registered at boot. No central registry to update.
- **Auto-discovery on the dashboard.** Each feature has `app/dashboard/[guildId]/<feature>/{page.tsx, actions.ts, actions.test.ts}`. Server actions always start with `requireGuildAccess(guildId)` + `connectDB()`.
- **Schema duplication.** The bot and the dashboard each maintain their own Mongoose models. A schema change in `models/` usually needs a mirrored change in `dashboard/lib/models/`.
- **Bot ↔ dashboard boundary.** The dashboard has no Discord gateway connection. Anything requiring live Discord I/O is POSTed to the bot's internal API at `127.0.0.1:4000`, authenticated by `INTERNAL_API_SECRET`. Everything else is a direct MongoDB write.
- **Per-guild config** lives in a single `GuildSchema` document, accessed via `utils/guildConfig.js` (`getGuildConfig` / `ensureGuildConfig` / `updateGuildConfig`).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). New slash commands need a test file in `tests/slashCommands/<category>/`; touching any source file means updating or adding tests. Commits follow Conventional Commits (`feat:`, `fix:`) with the PR number appended.

## Security

See [SECURITY.md](SECURITY.md) for how to report a vulnerability. The bot requires Discord `Manage Guild` permission for sensitive actions and re-checks it server-side on every dashboard action via `requireGuildAccess`.

## License

MIT — see [LICENSE](LICENSE).
