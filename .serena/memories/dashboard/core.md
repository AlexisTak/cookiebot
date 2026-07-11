# Dashboard (`dashboard/`)

Separate npm project (Next.js 16 App Router, React 19, TS, Tailwind v4, `output: "standalone"`). Own `node_modules`, own test runner (Vitest), own lint. Talks to the same MongoDB as the bot, plus the bot's internal API for anything needing a live gateway (see `mem:known_issues`).

## Authorization — the invariant
Two guards, both mandatory:
- **Server actions** (`app/dashboard/[guildId]/*/actions.ts`): start with `await requireGuildAccess(guildId)` then `await connectDB()`.
- **Pages** (`app/dashboard/[guildId]/*/page.tsx`): start with `await requireGuildPage(guildId)` before `connectDB()`. The `[guildId]/layout.tsx` check does NOT protect them — Next renders layout and page in parallel, so page queries run regardless of the layout's decision. `lib/__tests__/pageAuthorization.test.ts` fails if a guild page skips the guard.

A `guildId` from URL or form body is never trusted on its own.

## Conventions
- Route per feature: `{page.tsx (server component, reads Mongo), actions.ts ("use server"), actions.test.ts}`.
- Discord REST reads go through `lib/discord.ts` only — it has 5s in-memory caches (`USER_GUILDS_CACHE_MS`, guild channels/roles) and serves stale data on 429. Never call the Discord API directly from a page.
- Session: iron-session cookie `dashboard_session`, `SESSION_SECRET` >= 32 chars. OAuth `state` is validated against an httpOnly cookie; logout is POST.
- Mongoose models in `lib/models/*.ts` duplicate the bot's `models/*.js`; `tests/models/schemaParity.test.js` (bot suite) fails if they drift.
- 2-space indent, double quotes; Tailwind classes collected in a local `STYLES` object, colors via CSS vars from `app/globals.css`.

## Verification (from `dashboard/`)
`npm test` (vitest) · `npm run lint` · `npx tsc --noEmit` · `npm run build`. All four must pass; `next build` does NOT surface the type errors that `tsc --noEmit` catches in test files.

`overrides: { postcss: ^8.5.10 }` in package.json exists to patch a vulnerable copy of postcss nested inside next — keep it when bumping Next.
