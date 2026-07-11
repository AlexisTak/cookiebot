# Contributing

Thanks for taking the time to contribute. The bot is structured so that adding a new command, event, or component is mostly a matter of dropping a correctly shaped file in the right folder — see the conventions below.

## Development setup

Requirements: Node.js 22+ and a reachable MongoDB (easiest path: `npm start` from the repo root to bring up the full Docker stack).

```bash
# Bot
npm install
node src/index.js          # local run
node src/cmd.js            # one-time: publish slash commands to Discord

# Dashboard (separate terminal)
cd dashboard
npm install
npm run dev
```

Both processes read `.env` from the repo root.

## Running tests

```bash
npm test                              # bot: jest
npm test -- tests/utils/economy.test.js
npm test -- -t "test name"
npm run lint                          # bot: eslint

cd dashboard
npm test                              # vitest
npm run lint
```

Touch a file → update or add its test. The test directory mirrors the source tree (`tests/<same relative path>.test.js`). Tests stub external dependencies with `jest.mock()` at the top of the file — no shared setup.

## Code style

- **Bot**: CommonJS, 4-space indent, single quotes, semicolons. Run `npm run lint` before pushing.
- **Dashboard**: ESM/TypeScript, 2-space indent, double quotes. Run `npm run lint` from `dashboard/`.
- Use `MessageFlags.Ephemeral`, not the deprecated `ephemeral: true`.
- For anything doing DB or API work, use `deferReply()` + `editReply()` (3-second interaction deadline).
- Logging goes through `utils/log.js`: `const logger = require('../utils/log').scope('name')`. Set verbosity with `LOG_LEVEL=debug` while iterating.
- Guard fallible Discord calls (`.catch(() => {})` or try/catch) — an uncaught rejection in an interaction path is a bug.
- No invented dependencies: check `package.json` before importing something; if it's not there, discuss adding it in an issue first.

## Adding a slash command

1. Pick or create a category folder under `slashCommands/` (e.g. `moderation/`).
2. Create `slashCommands/<category>/<commandName>.js`:

   ```js
   const { SlashCommandBuilder, MessageFlags } = require('discord.js');

   module.exports = {
       data: new SlashCommandBuilder()
           .setName('commandname')
           .setDescription('What it does'),
       permissions: undefined,           // optional: PermissionFlagsBits value, checked before execute
       async execute(interaction, client) {
           await interaction.reply({ content: 'hi', flags: MessageFlags.Ephemeral });
       },
   };
   ```

3. Add `tests/slashCommands/<category>/<commandName>.test.js`. Mock anything you import; use a `makeInteraction(overrides)` factory for the interaction object.
4. Run `node src/cmd.js` to publish the new command to Discord. Restarting the bot alone does not update the registered command set.

## Adding a component handler (button / modal)

Drop `handlers/components/<name>.js`:

```js
module.exports = {
    type: 'button',          // or 'modal'
    id: 'exact_id',          // exact match, OR
    // prefix: 'dynamic_',  // prefix match for customIds carrying data
    async execute(interaction) { /* ... */ },
};
```

`resolveComponent()` matches exact `id` first, then `prefix` in registration order. Use `prefix` for customIds like `giveaway_enter_<messageId>`.

## Adding a dashboard feature

1. Create `dashboard/app/dashboard/[guildId]/<feature>/{page.tsx, actions.ts, actions.test.ts}`.
2. Server actions **must** start with `await requireGuildAccess(guildId)` and `await connectDB()`. Never trust a `guildId` from the URL or form body without `requireGuildAccess`.
3. Mirror any Mongoose schema change from `models/` into `dashboard/lib/models/`.
4. Use `SectionForm` + `Field` + `SettingsCard` for the form UI; collect class strings in a local `STYLES` object.

## Commit messages

Conventional Commits, with the PR number appended on merge:

```
feat: add /remind slash command
fix: prevent duplicate reaction-role assignment
docs: document SESSION_SECRET requirement
```

Branch off `main`. Open a PR — the CI workflow (`.github/workflows/ci.yml`) runs lint + test on every push.

## Reporting bugs / suggesting features

Use the issue templates under `.github/ISSUE_TEMPLATE/`. For security issues, see `SECURITY.md` — do not open a public issue.
