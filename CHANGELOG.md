# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed
- Dashboard UI revamp with a new design system (#30)
- Switched per-guild moderation case numbers to reuse freed slots instead of a permanent counter (#18)

### Fixed
- Restart ordering: Lavalink starts before the bot, slash commands are re-registered after a bot rebuild (#27)
- Race condition in `/rob` cooldown (#16)
- Atomic `/automod` toggle and filter write

## [0.3.0] - Birthday & suggestions

### Added
- Birthday announcements with a daily check, plus dashboard configuration (#29)
- Suggestion box with dashboard moderation (#28)
- Health-check endpoints and Docker `HEALTHCHECK` for bot and dashboard (#26)
- Per-guild `BirthdaySchema`, `SuggestionSchema` models

## [0.2.0] - Dashboard foundation

### Added
- Self-hosted Next.js dashboard for bot configuration via Discord OAuth2
- 22 feature pages: anti-raid, automod, birthdays, cases, economy, general, giveaways, leveling, moderation, reaction-roles, shop, starboard, suggestions, tempvc, thresholds, tickets, triggers, warnings, welcome
- Shared UI components (`SectionForm`, `Field`, `SettingsCard`) and Tailwind v4 token system
- Vitest suite for dashboard server actions and route handlers (#23)
- `requireGuildAccess` server-side authorization check, re-verified against the Discord API on every action
- Internal HTTP API (`src/internalApi.js`) on `127.0.0.1:4000` for dashboard→bot live actions, authenticated by `INTERNAL_API_SECRET`

### Changed
- Node.js floor raised to 22 across CI, Docker, and docs
- Mongoose aligned between bot and dashboard (#22)

## [0.1.0] - Initial release

### Added
- Discord bot (discord.js v14) with 90+ slash commands across 11 categories: economy, fun, info, leveling, minigames, moderation, music, roles, settings, tickets, utility
- Lavalink-powered music playback
- 23 Mongoose models: Afk, Birthday, Blackjack, Case, Economy, Giveaway, Guild, Hangman, Heist, Inventory, Level, Poll, Punishment, ReactionRole, Reminder, Shop, Starboard, Suggestion, Ticket, Trigger, Warn, Wordle
- Per-guild configuration via a single `GuildSchema` document, accessed through `utils/guildConfig.js`
- Auto-discovery loaders: drop a file in `events/`, `slashCommands/<category>/`, or `handlers/components/` and it is registered at boot
- Concurrency helpers: `upsertWithRetry` (duplicate-key recovery) and `createCase` (per-guild case numbering)
- Structured logging through `utils/log.js` with `LOG_LEVEL` control
- Docker Compose stack: bot + Lavalink + MongoDB
- `restart.sh` helper script with `--commands`, `--bot`, `--dashboard` flags
- Jest test suite mirroring the source tree (828 tests across 133 suites)
- ESLint with project conventions
- Hardened `mute`/`ban`/`giveaway` scheduling against `setTimeout` overflow
- Hardened `/remind` against `setTimeout` overflow, DM use, and dangling timers
- Boot-time validation: `utils/envCheck.js` exits on missing required env vars and warns on missing optional ones
- Dependabot config for npm, Docker, and Actions updates
- GitHub Actions workflow for lint, test, and dashboard build
- ESLint for correctness checks
- `fix:retry-upsert-race`, `feat:structured-logging`, `feat:mongodb-disconnect-logs`, `feat:optional-env-warn`, `fix:event-handler-isolation`, `refactor:formatDuration-dedup`, `refactor:help-overhaul`, `refactor:commands-rebuild`, `fix:atom-automod`

[Unreleased]: https://github.com/your-org/cookiebot/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/your-org/cookiebot/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/your-org/cookiebot/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/your-org/cookiebot/releases/tag/v0.1.0
