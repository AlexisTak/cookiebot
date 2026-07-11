# Tech Stack

## Bot (repo root)
- Node >= 22, CommonJS (`"type": "commonjs"`), no TypeScript, no build step.
- discord.js ^14.24, mongoose ^9.7, lavalink-client ^2.10, axios, dotenv, @resvg/resvg-js.
- `overrides.undici ^6.23` pinned in package.json — keep when bumping deps.
- Jest ^30 (`jest.config.js` ignores `dashboard/`), ESLint 10 flat config (`eslint.config.js`, ignores `dashboard/ data/ lavalink/`).
- Intents include GuildPresences (only consumed by `slashCommands/info/userinfo.js`) and MessageContent.

## Dashboard (`dashboard/`)
- Next.js 16 App Router, React 19, TypeScript, Tailwind v4 (CSS vars in `app/globals.css`), `output: "standalone"`.
- iron-session (cookie `dashboard_session`, `SESSION_SECRET` >= 32 chars), mongoose ^9.7 (its own copy).
- Vitest ^4 (`vitest.config.ts`, `@` alias -> dashboard root), ESLint 9 + typescript-eslint.
- Separate npm project: own `package.json`, `node_modules`, lint/test commands.

## Infra
- Lavalink v4 image + `lavalink/application.yml` (reads `${LAVALINK_PASSWORD}`), mongo:7 with `mongo_data` volume.
- Single root `.env` (see `.env.example`) is `env_file` for bot + dashboard + lavalink. compose overrides `MONGODB_URL`, `LAVALINK_HOST/PORT`, `BOT_INTERNAL_URL` — values in `.env` for those keys are ignored inside Docker.
- Required env: `Token`, `ClientID`, `MONGODB_URL` (bot exits otherwise, `utils/envCheck.js`). Optional keys degrade one feature and only warn.
