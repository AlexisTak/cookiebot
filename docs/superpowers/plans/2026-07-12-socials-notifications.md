# Socials Notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a TikTok/Instagram post notification system to the CookieBot Discord bot, with per-guild account subscriptions, configurable notification channel, polling every 5 minutes, and a management page in the Next.js dashboard.

**Architecture:** Unified service in the bot process (`src/services/socials.js`) using a global `setInterval` and `child_process.spawn('yt-dlp', ...)` for scraping. Deduplication via a `lastPostId` field per (guild, platform, username) document. Dashboard writes directly to Mongo (matches existing pattern), no new internal API route needed.

**Tech Stack:** discord.js v14, Mongoose, yt-dlp (CLI), Next.js 16 App Router, Tailwind v4, Vitest

## Global Constraints

- Bot code: CommonJS `require`, 4-space indent, single quotes, semicolons
- Dashboard: ESM/TS, 2-space indent, double quotes
- Use `MessageFlags.Ephemeral` for ephemeral replies (not deprecated `ephemeral: true`)
- `deferReply()` + `editReply()` for anything doing DB or API work
- Logging via `utils/log.js`: `const logger = require('../utils/log').scope('name')`
- Guard fallible Discord calls with `.catch(() => {})` or try/catch
- Tests mirror source tree: `tests/<same relative path>.test.js` (Jest, bot) and `*.test.ts` (Vitest, dashboard)
- Touching a file = updating its test
- Conventional Commits (`feat:`, `fix:`) with optional PR number
- Slash commands must call `setContexts(InteractionContextType.Guild)` — but this is handled globally by `src/cmd.js`, individual commands don't need it
- All moderation-style commands use `permissions: PermissionFlagsBits.ManageGuild` in the builder
- yt-dlp invocation timeout: 30 seconds
- Polling interval: 5 minutes (300_000 ms)

---

## File Structure

**Create:**
- `src/services/socials.js` — scheduler, polling, scraping, embed construction, CRUD
- `src/services/socialsEmbed.js` — pure functions for building the Discord embed (testable in isolation)
- `models/SocialsSchema.js` — Mongoose schema for subscriptions
- `slashCommands/socials/add.js` — add a TikTok/Instagram account
- `slashCommands/socials/remove.js` — remove a tracked account
- `slashCommands/socials/list.js` — list tracked accounts for this guild
- `slashCommands/socials/setup.js` — set the notification channel
- `slashCommands/socials/check.js` — force an immediate poll for this guild
- `tests/services/socials.test.js` — Jest tests for the service
- `tests/services/socialsEmbed.test.js` — Jest tests for embed builder
- `dashboard/lib/models/SocialsSchema.ts` — mirror of bot schema for dashboard
- `dashboard/app/dashboard/[guildId]/socials/page.tsx` — dashboard page (server component)
- `dashboard/app/dashboard/[guildId]/socials/actions.ts` — server actions
- `dashboard/app/dashboard/[guildId]/socials/actions.test.ts` — Vitest tests for actions
- `dashboard/app/dashboard/[guildId]/socials/SocialsForm.tsx` — client component for the form

**Modify:**
- `src/index.js` — call `startSocialsScheduler(client)` after Discord ready, `stopSocialsScheduler()` on shutdown
- `models/GuildSchema.js` — add `socials: { channelId, enabled }` field
- `events/ready.js` — log when scheduler starts
- `dashboard/lib/models/GuildSchema.ts` — mirror of new field

---

## Task 1: Add `socials` field to GuildSchema (bot)

**Files:**
- Modify: `models/GuildSchema.js:1-end`
- Test: (no test needed — pure schema addition, exercised by integration tests)

**Interfaces:**
- Consumes: nothing
- Produces: `GuildSchema.socials` field with shape `{ channelId: String, enabled: Boolean }`

- [ ] **Step 1: Read current `models/GuildSchema.js`**

Run: `Read("C:/Users/Sweetosky/Documents/htdoc/CookieBot/models/GuildSchema.js")`
Expected: a Mongoose schema with existing feature fields (leveling, automod, etc.)

- [ ] **Step 2: Add the `socials` field**

Inside the schema definition, alongside the other top-level fields, add:

```js
  socials: {
    channelId: { type: String, default: '' },
    enabled: { type: Boolean, default: false },
  },
```

Place it at the end of the schema block, just before the closing `},` and the `module.exports` line. Keep 2-space indent (schema is JS object literal, not 4-space code).

- [ ] **Step 3: Mirror the same change in the dashboard schema**

Edit `dashboard/lib/models/GuildSchema.ts` to add the same `socials` field. Use TypeScript types:

```ts
  socials: {
    channelId: { type: String, default: '' },
    enabled: { type: Boolean, default: false },
  },
```

(Dashboard GuildSchema is a Mongoose schema too, just with `.ts` extension.)

- [ ] **Step 4: Commit**

```bash
cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot"
git add models/GuildSchema.js dashboard/lib/models/GuildSchema.ts
git commit -m "feat(socials): add socials config field to GuildSchema"
```

---

## Task 2: Create `SocialsSchema` (bot)

**Files:**
- Create: `models/SocialsSchema.js`
- Create: `dashboard/lib/models/SocialsSchema.ts`
- Test: (no test needed — pure schema, exercised by service tests)

**Interfaces:**
- Consumes: nothing
- Produces: `Socials` Mongoose model with fields `guildId, platform, username, lastPostId, lastCheckedAt, disabled, createdAt, createdBy` and a unique compound index on `(guildId, platform, username)`

- [ ] **Step 1: Create the bot schema file**

Write `models/SocialsSchema.js`:

```js
const mongoose = require('mongoose');

const SocialsSchema = new mongoose.Schema({
    guildId: { type: String, required: true, index: true },
    platform: { type: String, required: true, enum: ['tiktok', 'instagram'] },
    username: { type: String, required: true },
    lastPostId: { type: String, default: '' },
    lastCheckedAt: { type: Date, default: null },
    disabled: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
    createdBy: { type: String, required: true },
});

SocialsSchema.index({ guildId: 1, platform: 1, username: 1 }, { unique: true });

module.exports = mongoose.model('Socials', SocialsSchema);
```

- [ ] **Step 2: Create the dashboard mirror**

Write `dashboard/lib/models/SocialsSchema.ts`:

```ts
import mongoose from 'mongoose';

const SocialsSchema = new mongoose.Schema({
  guildId: { type: String, required: true, index: true },
  platform: { type: String, required: true, enum: ['tiktok', 'instagram'] },
  username: { type: String, required: true },
  lastPostId: { type: String, default: '' },
  lastCheckedAt: { type: Date, default: null },
  disabled: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
  createdBy: { type: String, required: true },
});

SocialsSchema.index({ guildId: 1, platform: 1, username: 1 }, { unique: true });

export const Socials = mongoose.models.Socials || mongoose.model('Socials', SocialsSchema);
```

- [ ] **Step 3: Commit**

```bash
cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot"
git add models/SocialsSchema.js dashboard/lib/models/SocialsSchema.ts
git commit -m "feat(socials): add SocialsSchema for subscriptions"
```

---

## Task 3: Create `socialsEmbed.js` (pure embed builder)

**Files:**
- Create: `src/services/socialsEmbed.js`
- Test: `tests/services/socialsEmbed.test.js`

**Interfaces:**
- Consumes: `post` object (shape: `{ id, title, webpage_url, url, thumbnail, timestamp }`), `account` object (shape: `{ platform, username }`)
- Produces: a discord.js `EmbedBuilder` instance

- [ ] **Step 1: Write the failing test**

Create `tests/services/socialsEmbed.test.js`:

```js
const { buildSocialEmbed, truncate } = require('../../src/services/socialsEmbed');

describe('truncate', () => {
    test('returns input when shorter than max', () => {
        expect(truncate('hello', 10)).toBe('hello');
    });

    test('truncates with ellipsis when longer than max', () => {
        expect(truncate('hello world', 5)).toBe('hello…');
    });

    test('returns input when exactly at max', () => {
        expect(truncate('hello', 5)).toBe('hello');
    });
});

describe('buildSocialEmbed', () => {
    const post = {
        id: '123',
        title: 'My new video',
        webpage_url: 'https://www.tiktok.com/@user/video/123',
        thumbnail: 'https://example.com/thumb.jpg',
        timestamp: 1700000000,
    };

    test('builds a TikTok embed with author and link', () => {
        const account = { platform: 'tiktok', username: 'psg' };
        const embed = buildSocialEmbed(post, account);
        expect(embed.data.title).toBe('My new video');
        expect(embed.data.url).toBe('https://www.tiktok.com/@user/video/123');
        expect(embed.data.footer.text).toBe('TikTok');
    });

    test('builds an Instagram embed', () => {
        const account = { platform: 'instagram', username: 'nasa' };
        const embed = buildSocialEmbed(post, account);
        expect(embed.data.footer.text).toBe('Instagram');
    });

    test('truncates long title to 80 chars', () => {
        const longPost = { ...post, title: 'a'.repeat(200) };
        const account = { platform: 'tiktok', username: 'x' };
        const embed = buildSocialEmbed(longPost, account);
        expect(embed.data.title.length).toBe(80);
        expect(embed.data.title.endsWith('…')).toBe(true);
    });

    test('truncates long description to 1024 chars', () => {
        const longPost = { ...post, title: 'short', description: 'b'.repeat(2000) };
        const account = { platform: 'instagram', username: 'x' };
        const embed = buildSocialEmbed(longPost, account);
        expect(embed.data.description.length).toBe(1024);
        expect(embed.data.description.endsWith('…')).toBe(true);
    });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot" && npm test -- tests/services/socialsEmbed.test.js`
Expected: FAIL with "Cannot find module '../../src/services/socialsEmbed'"

- [ ] **Step 3: Implement the embed builder**

Create `src/services/socialsEmbed.js`:

```js
const { EmbedBuilder } = require('discord.js');

const PLATFORM_COLOR = {
    tiktok: 0x000000,
    instagram: 0xe1306c,
};

const PLATFORM_LABEL = {
    tiktok: 'TikTok',
    instagram: 'Instagram',
};

const PLATFORM_AUTHOR_ICON = {
    tiktok: 'https://sf16-website-login.neutral.ttwstatic.com/obj/tiktok_web_login_static/tiktok/static/images/logo-whole-food.png',
    instagram: 'https://www.instagram.com/static/images/ico/apple-touch-icon-180x180-precomposed.png',
};

function truncate(text, max) {
    if (!text) return '';
    if (text.length <= max) return text;
    return text.slice(0, max - 1) + '…';
}

function buildSocialEmbed(post, account) {
    const { platform, username } = account;
    const link = post.webpage_url || post.url;

    const embed = new EmbedBuilder()
        .setAuthor({
            name: `@${username}`,
            iconURL: PLATFORM_AUTHOR_ICON[platform],
        })
        .setTitle(truncate(post.title || 'New post', 80))
        .setURL(link)
        .setDescription(truncate(post.description || post.title || '', 1024))
        .setColor(PLATFORM_COLOR[platform] || 0x000000)
        .setFooter({ text: PLATFORM_LABEL[platform] || platform });

    if (post.thumbnail) {
        embed.setImage(post.thumbnail);
    }

    if (post.timestamp) {
        embed.setTimestamp(new Date(post.timestamp * 1000));
    } else {
        embed.setTimestamp(new Date());
    }

    return embed;
}

module.exports = { buildSocialEmbed, truncate };
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot" && npm test -- tests/services/socialsEmbed.test.js`
Expected: PASS (all 8 tests)

- [ ] **Step 5: Commit**

```bash
cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot"
git add src/services/socialsEmbed.js tests/services/socialsEmbed.test.js
git commit -m "feat(socials): add embed builder for social notifications"
```

---

## Task 4: Create `socials.js` service skeleton with `_runYtDlp` (testable wrapper)

**Files:**
- Create: `src/services/socials.js`
- Test: `tests/services/socials.test.js`

**Interfaces:**
- Consumes: `url: string, timeoutMs?: number`
- Produces: `Promise<string>` — the raw yt-dlp stdout
- Throws: error with stderr snippet on non-zero exit, timeout, or spawn error

- [ ] **Step 1: Write the failing test for `_runYtDlp`**

Create `tests/services/socials.test.js`:

```js
const { _runYtDlp } = require('../../src/services/socials');

describe('_runYtDlp', () => {
    test('resolves with stdout on exit code 0', async () => {
        const out = await _runYtDlp('https://example.com/playlist', { spawnImpl: fakeSpawnExit(0, 'hello\n') });
        expect(out).toBe('hello\n');
    });

    test('rejects with stderr snippet on non-zero exit', async () => {
        await expect(
            _runYtDlp('https://example.com/bad', { spawnImpl: fakeSpawnExit(2, '', 'Video is private') })
        ).rejects.toThrow(/yt-dlp exit 2.*Video is private/);
    });

    test('rejects on timeout', async () => {
        const hanging = (cmd, args, opts) => ({
            stdout: { on: () => {} },
            stderr: { on: () => {} },
            on: (event, cb) => { /* never calls close */ },
        });
        await expect(
            _runYtDlp('https://example.com', { spawnImpl: hanging, timeoutMs: 50 })
        ).rejects.toThrow(/timeout/);
    });
});

function fakeSpawnExit(code, stdoutData = '', stderrData = '') {
    return () => ({
        stdout: { on: (_e, cb) => cb(Buffer.from(stdoutData)) },
        stderr: { on: (_e, cb) => cb(Buffer.from(stderrData)) },
        on: (event, cb) => {
            if (event === 'close') setImmediate(() => cb(code));
        },
    });
}
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot" && npm test -- tests/services/socials.test.js`
Expected: FAIL with "Cannot find module '../../src/services/socials'"

- [ ] **Step 3: Create `socials.js` with `_runYtDlp` only**

Create `src/services/socials.js`:

```js
const { spawn } = require('child_process');
const { buildSocialEmbed } = require('./socialsEmbed');

const logger = require('../utils/log').scope('socials');

const DEFAULT_TIMEOUT_MS = 30_000;
const POLL_INTERVAL_MS = 5 * 60 * 1000;

let schedulerHandle = null;
let schedulerActive = false;
let schedulerClient = null;

async function _runYtDlp(url, opts = {}) {
    const timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT_MS;
    const spawnImpl = opts.spawnImpl || spawn;

    return new Promise((resolve, reject) => {
        const proc = spawnImpl('yt-dlp', [
            '--dump-json',
            '--flat-playlist',
            '--playlist-items', '1:3',
            '--no-warnings',
            '--no-progress',
            url,
        ], { timeout: timeoutMs });

        let stdout = '';
        let stderr = '';
        let settled = false;
        let timer = null;

        const killAndReject = (err) => {
            if (settled) return;
            settled = true;
            if (timer) clearTimeout(timer);
            try { proc.kill(); } catch (_) { /* ignore */ }
            reject(err);
        };

        timer = setTimeout(() => {
            killAndReject(new Error(`yt-dlp timeout after ${timeoutMs}ms for ${url}`));
        }, timeoutMs + 1000);

        proc.stdout.on('data', (d) => { stdout += d.toString(); });
        proc.stderr.on('data', (d) => { stderr += d.toString(); });
        proc.on('error', (err) => killAndReject(err));
        proc.on('close', (code) => {
            if (settled) return;
            settled = true;
            if (timer) clearTimeout(timer);
            if (code !== 0) {
                return reject(new Error(`yt-dlp exit ${code}: ${stderr.slice(0, 200)}`));
            }
            resolve(stdout);
        });
    });
}

function profileUrl(platform, username) {
    if (platform === 'tiktok') return `https://www.tiktok.com/@${username}`;
    if (platform === 'instagram') return `https://www.instagram.com/${username}/`;
    throw new Error(`Unknown platform: ${platform}`);
}

module.exports = {
    _runYtDlp,
    profileUrl,
    // Stubs filled in by later tasks; exporting now so the module shape is stable.
    startSocialsScheduler: () => {},
    stopSocialsScheduler: () => {},
    pollAllGuilds: async () => {},
    pollOneAccount: async () => {},
    addAccount: async () => {},
    removeAccount: async () => {},
    getAccounts: async () => [],
    setChannel: async () => {},
};
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot" && npm test -- tests/services/socials.test.js`
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot"
git add src/services/socials.js tests/services/socials.test.js
git commit -m "feat(socials): add _runYtDlp wrapper with testable spawn injection"
```

---

## Task 5: Implement `addAccount` and `removeAccount` in `socials.js`

**Files:**
- Modify: `src/services/socials.js` (replace the stub functions)
- Modify: `tests/services/socials.test.js` (add tests for these functions)

**Interfaces:**
- `addAccount(guildId, platform, username, userId)` → `Promise<{ created: boolean }>` (created=true if new, false if already existed)
- `removeAccount(guildId, platform, username)` → `Promise<{ deletedCount: number }>`

- [ ] **Step 1: Write the failing tests**

Add to `tests/services/socials.test.js`:

```js
const Socials = require('../../models/SocialsSchema');
const { addAccount, removeAccount, getAccounts } = require('../../src/services/socials');

jest.mock('../../models/SocialsSchema');

describe('addAccount', () => {
    test('upserts a new subscription and returns created=true', async () => {
        Socials.findOneAndUpdate = jest.fn().mockResolvedValue({ /* value returned by Mongo */ });
        const result = await addAccount('g1', 'tiktok', 'psg', 'u1');
        expect(Socials.findOneAndUpdate).toHaveBeenCalledWith(
            { guildId: 'g1', platform: 'tiktok', username: 'psg' },
            expect.objectContaining({ $setOnInsert: expect.objectContaining({ createdBy: 'u1' }) }),
            { upsert: true, new: true }
        );
    });

    test('does not overwrite lastPostId on existing subscription', async () => {
        Socials.findOneAndUpdate = jest.fn().mockResolvedValue({});
        await addAccount('g1', 'instagram', 'nasa', 'u1');
        const call = Socials.findOneAndUpdate.mock.calls[0];
        expect(call[1]).not.toHaveProperty('$set');
        expect(call[1].$setOnInsert).not.toHaveProperty('lastPostId');
    });
});

describe('removeAccount', () => {
    test('deletes by composite key', async () => {
        Socials.deleteOne = jest.fn().mockResolvedValue({ deletedCount: 1 });
        const result = await removeAccount('g1', 'tiktok', 'psg');
        expect(Socials.deleteOne).toHaveBeenCalledWith({ guildId: 'g1', platform: 'tiktok', username: 'psg' });
        expect(result.deletedCount).toBe(1);
    });
});

describe('getAccounts', () => {
    test('returns only enabled (non-disabled) accounts for guild', async () => {
        Socials.find = jest.fn().mockReturnValue({ lean: () => Promise.resolve([{ username: 'a' }]) });
        const accounts = await getAccounts('g1');
        expect(Socials.find).toHaveBeenCalledWith({ guildId: 'g1', disabled: { $ne: true } });
        expect(accounts).toEqual([{ username: 'a' }]);
    });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot" && npm test -- tests/services/socials.test.js`
Expected: FAIL — `addAccount`, `removeAccount`, `getAccounts` are stubbed to return defaults (addAccount returns undefined, removeAccount returns undefined, getAccounts returns []), the assertions on mocked calls will fail.

- [ ] **Step 3: Implement the three functions**

In `src/services/socials.js`, replace the three stubs at the bottom:

```js
async function addAccount(guildId, platform, username, userId) {
    const result = await Socials.findOneAndUpdate(
        { guildId, platform, username },
        {
            $setOnInsert: {
                createdAt: new Date(),
                createdBy: userId,
                lastPostId: '',
                disabled: false,
            },
        },
        { upsert: true, new: true }
    );
    return { created: !!result };
}

async function removeAccount(guildId, platform, username) {
    return Socials.deleteOne({ guildId, platform, username });
}

async function getAccounts(guildId) {
    return Socials.find({ guildId, disabled: { $ne: true } }).lean();
}
```

Then add the import at the top of `src/services/socials.js`, after the existing `require('./socialsEmbed')` line:

```js
const Socials = require('../models/SocialsSchema');
```

And update the `module.exports` to use the real function names (replace the stubbed names for `addAccount`, `removeAccount`, `getAccounts`).

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot" && npm test -- tests/services/socials.test.js`
Expected: PASS (all tests including the 3 new add/remove/get + 3 from Task 4 = 6+ tests)

- [ ] **Step 5: Commit**

```bash
cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot"
git add src/services/socials.js tests/services/socials.test.js
git commit -m "feat(socials): add addAccount, removeAccount, getAccounts"
```

---

## Task 6: Implement `setChannel` and `pollOneAccount` in `socials.js`

**Files:**
- Modify: `src/services/socials.js`
- Modify: `tests/services/socials.test.js`

**Interfaces:**
- `setChannel(guildId, channelId)` → `Promise<void>` — updates `GuildSchema.socials.channelId` and sets `enabled = true`
- `pollOneAccount(client, channel, account, deps)` → `Promise<{ sent: number, disabled?: boolean }>`
  - `client`: discord.js client (used for `channels.cache` if needed; passed in for testability)
  - `channel`: discord.js TextChannel instance
  - `account`: Mongoose document with `guildId, platform, username, lastPostId, disabled, _id`
  - `deps`: optional injection `{ _runYtDlp, Socials }` for tests

- [ ] **Step 1: Write the failing tests for `pollOneAccount`**

Add to `tests/services/socials.test.js`:

```js
const { pollOneAccount, setChannel } = require('../../src/services/socials');
const GuildConfig = require('../../utils/guildConfig');

jest.mock('../../utils/guildConfig');
jest.mock('../../models/SocialsSchema');

function fakeChannel() {
    return { send: jest.fn().mockResolvedValue({}) };
}

describe('setChannel', () => {
    test('updates GuildSchema.socials.channelId and sets enabled=true', async () => {
        GuildConfig.updateGuildConfig = jest.fn().mockResolvedValue({});
        await setChannel('g1', 'c1');
        expect(GuildConfig.updateGuildConfig).toHaveBeenCalledWith('g1', {
            'socials.channelId': 'c1',
            'socials.enabled': true,
        });
    });
});

describe('pollOneAccount', () => {
    const baseAccount = { _id: 'doc1', guildId: 'g1', platform: 'tiktok', username: 'psg', lastPostId: '' };

    test('sends one embed and updates lastPostId for a new post', async () => {
        const channel = fakeChannel();
        const SocialsMock = {
            updateOne: jest.fn().mockResolvedValue({}),
        };
        const _runYtDlp = jest.fn().mockResolvedValue(
            JSON.stringify({ id: 'p1', title: 'new', webpage_url: 'https://x', thumbnail: 't' }) + '\n'
        );
        const account = { ...baseAccount, lastPostId: '' };
        const res = await pollOneAccount(null, channel, account, { _runYtDlp, Socials: SocialsMock });
        expect(res.sent).toBe(1);
        expect(channel.send).toHaveBeenCalledTimes(1);
        expect(SocialsMock.updateOne).toHaveBeenCalledWith(
            { _id: 'doc1' },
            expect.objectContaining({ $set: expect.objectContaining({ lastPostId: 'p1' }) })
        );
    });

    test('sends nothing when newest post matches lastPostId', async () => {
        const channel = fakeChannel();
        const SocialsMock = { updateOne: jest.fn() };
        const _runYtDlp = jest.fn().mockResolvedValue(
            JSON.stringify({ id: 'p1', title: 'same', webpage_url: 'https://x' }) + '\n'
        );
        const account = { ...baseAccount, lastPostId: 'p1' };
        const res = await pollOneAccount(null, channel, account, { _runYtDlp, Socials: SocialsMock });
        expect(res.sent).toBe(0);
        expect(channel.send).not.toHaveBeenCalled();
        expect(SocialsMock.updateOne).not.toHaveBeenCalled();
    });

    test('sends only the new posts (breaks at first match)', async () => {
        const channel = fakeChannel();
        const SocialsMock = { updateOne: jest.fn().mockResolvedValue({}) };
        const lines = [
            JSON.stringify({ id: 'p3', title: 'newest', webpage_url: 'https://x' }),
            JSON.stringify({ id: 'p2', title: 'mid', webpage_url: 'https://x' }),
            JSON.stringify({ id: 'p1', title: 'oldest', webpage_url: 'https://x' }),
        ].join('\n') + '\n';
        const _runYtDlp = jest.fn().mockResolvedValue(lines);
        const account = { ...baseAccount, lastPostId: 'p1' };
        const res = await pollOneAccount(null, channel, account, { _runYtDlp, Socials: SocialsMock });
        expect(res.sent).toBe(2);
        expect(SocialsMock.updateOne).toHaveBeenCalledWith(
            { _id: 'doc1' },
            expect.objectContaining({ $set: expect.objectContaining({ lastPostId: 'p3' }) })
        );
    });

    test('skips invalid JSONL lines but processes the rest', async () => {
        const channel = fakeChannel();
        const SocialsMock = { updateOne: jest.fn().mockResolvedValue({}) };
        const _runYtDlp = jest.fn().mockResolvedValue(
            'this is not json\n' +
            JSON.stringify({ id: 'p1', title: 'good', webpage_url: 'https://x' }) + '\n' +
            '{also broken\n'
        );
        const account = { ...baseAccount, lastPostId: '' };
        const res = await pollOneAccount(null, channel, account, { _runYtDlp, Socials: SocialsMock });
        expect(res.sent).toBe(1);
    });

    test('returns { disabled: true } when stderr indicates account is private', async () => {
        const channel = fakeChannel();
        const SocialsMock = { updateOne: jest.fn() };
        const _runYtDlp = jest.fn().mockRejectedValue(new Error('yt-dlp exit 2: Video is private'));
        const account = { ...baseAccount };
        const res = await pollOneAccount(null, channel, account, { _runYtDlp, Socials: SocialsMock });
        expect(res.disabled).toBe(true);
        expect(channel.send).not.toHaveBeenCalled();
    });

    test('swallows rate-limit (429) errors and does not update lastPostId', async () => {
        const channel = fakeChannel();
        const SocialsMock = { updateOne: jest.fn() };
        const _runYtDlp = jest.fn().mockRejectedValue(new Error('yt-dlp exit 1: HTTP Error 429: rate limit'));
        const account = { ...baseAccount };
        const res = await pollOneAccount(null, channel, account, { _runYtDlp, Socials: SocialsMock });
        expect(res.sent).toBe(0);
        expect(res.disabled).toBeUndefined();
        expect(SocialsMock.updateOne).not.toHaveBeenCalled();
    });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot" && npm test -- tests/services/socials.test.js`
Expected: FAIL — `pollOneAccount` and `setChannel` are stubs returning undefined.

- [ ] **Step 3: Implement `setChannel` and `pollOneAccount`**

In `src/services/socials.js`, add the import at the top (alongside the existing `Socials` import):

```js
const GuildConfig = require('../utils/guildConfig');
```

Then replace the stubs at the bottom of the file:

```js
async function setChannel(guildId, channelId) {
    await GuildConfig.updateGuildConfig(guildId, {
        'socials.channelId': channelId,
        'socials.enabled': true,
    });
}

function isAccountGone(stderr) {
    if (!stderr) return false;
    return /private|not\s*found|doesn.?t\s*exist|account\s*not\s*available/i.test(stderr);
}

function isRateLimit(stderr) {
    if (!stderr) return false;
    return /429|rate\s*limit|too\s*many\s*requests/i.test(stderr);
}

async function pollOneAccount(client, channel, account, deps = {}) {
    const _run = deps._runYtDlp || _runYtDlp;
    const SocialsModel = deps.Socials || Socials;

    const url = profileUrl(account.platform, account.username);

    let stdout;
    try {
        stdout = await _run(url);
    } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        if (isAccountGone(msg)) {
            logger.warn(`account gone, marking disabled: ${account.platform}/${account.username} (${msg.slice(0, 100)})`);
            await SocialsModel.updateOne({ _id: account._id }, { $set: { disabled: true } });
            return { sent: 0, disabled: true };
        }
        if (isRateLimit(msg)) {
            logger.warn(`rate-limited, will retry: ${account.platform}/${account.username}`);
            return { sent: 0 };
        }
        logger.warn(`yt-dlp error for ${account.platform}/${account.username}: ${msg.slice(0, 200)}`);
        return { sent: 0 };
    }

    const lines = stdout.split('\n').filter((l) => l.trim().length > 0);
    const posts = [];
    for (const line of lines) {
        try {
            posts.push(JSON.parse(line));
        } catch (_) {
            // skip invalid line
        }
    }

    if (posts.length === 0) {
        await SocialsModel.updateOne({ _id: account._id }, { $set: { lastCheckedAt: new Date() } });
        return { sent: 0 };
    }

    let sent = 0;
    let lastPostId = account.lastPostId || '';

    for (const post of posts) {
        if (!post.id) continue;
        if (post.id === account.lastPostId) break;
        const embed = buildSocialEmbed(post, { platform: account.platform, username: account.username });
        try {
            await channel.send({ embeds: [embed] });
            sent += 1;
            if (!lastPostId) lastPostId = post.id;
        } catch (err) {
            logger.warn(`failed to send embed for ${account.platform}/${account.username}: ${err.message}`);
        }
    }

    await SocialsModel.updateOne(
        { _id: account._id },
        {
            $set: {
                lastPostId: lastPostId || posts[0].id,
                lastCheckedAt: new Date(),
            },
        }
    );

    return { sent };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot" && npm test -- tests/services/socials.test.js`
Expected: PASS (all tests in the file)

- [ ] **Step 5: Commit**

```bash
cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot"
git add src/services/socials.js tests/services/socials.test.js
git commit -m "feat(socials): add setChannel and pollOneAccount with classification"
```

---

## Task 7: Implement `pollAllGuilds` and the scheduler lifecycle in `socials.js`

**Files:**
- Modify: `src/services/socials.js`
- Modify: `tests/services/socials.test.js`

**Interfaces:**
- `pollAllGuilds(client, deps?)` → `Promise<{ polledGuilds: number, polledAccounts: number }>`
- `startSocialsScheduler(client, deps?)` → starts the 5-minute interval, returns true if started, false if yt-dlp missing
- `stopSocialsScheduler()` → clears the interval

- [ ] **Step 1: Write the failing tests**

Add to `tests/services/socials.test.js`:

```js
const { startSocialsScheduler, stopSocialsScheduler, pollAllGuilds } = require('../../src/services/socials');

jest.mock('../../models/SocialsSchema');
jest.mock('../../utils/guildConfig');
jest.mock('child_process', () => ({
    spawn: jest.fn(() => ({
        stdout: { on: () => {} },
        stderr: { on: () => {} },
        on: (event, cb) => { if (event === 'close') setImmediate(() => cb(0)); },
        kill: () => {},
    })),
}));

describe('startSocialsScheduler', () => {
    afterEach(() => stopSocialsScheduler());

    test('starts a scheduler handle and sets active flag', async () => {
        const client = { channels: { cache: { get: () => null } } };
        const ok = await startSocialsScheduler(client);
        expect(ok).toBe(true);
        stopSocialsScheduler();
    });
});

describe('pollAllGuilds', () => {
    test('skips guilds with socials.enabled=false', async () => {
        const SocialsMock = {
            find: jest.fn().mockReturnValue({
                lean: () => Promise.resolve([{ _id: 'a1', guildId: 'g1', platform: 'tiktok', username: 'x', lastPostId: '', disabled: false }]),
            }),
        };
        const GuildConfigMock = {
            getGuildConfig: jest.fn().mockResolvedValue({ socials: { enabled: false, channelId: 'c1' } }),
        };
        const client = { channels: { cache: { get: () => null } } };
        const res = await pollAllGuilds(client, { Socials: SocialsMock, GuildConfig: GuildConfigMock, _runYtDlp: jest.fn() });
        expect(res.polledAccounts).toBe(0);
    });

    test('skips guilds whose channel is missing, with a warn log', async () => {
        const SocialsMock = {
            find: jest.fn().mockReturnValue({
                lean: () => Promise.resolve([{ _id: 'a1', guildId: 'g1', platform: 'tiktok', username: 'x', lastPostId: '', disabled: false }]),
            }),
        };
        const GuildConfigMock = {
            getGuildConfig: jest.fn().mockResolvedValue({ socials: { enabled: true, channelId: 'c1' } }),
        };
        const client = { channels: { cache: { get: () => undefined } } };
        const res = await pollAllGuilds(client, { Socials: SocialsMock, GuildConfig: GuildConfigMock, _runYtDlp: jest.fn() });
        expect(res.polledAccounts).toBe(0);
    });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot" && npm test -- tests/services/socials.test.js`
Expected: FAIL — `pollAllGuilds` and `startSocialsScheduler` are stubs.

- [ ] **Step 3: Implement the lifecycle**

In `src/services/socials.js`, replace the three stubs:

```js
async function pollAllGuilds(client, deps = {}) {
    const SocialsModel = deps.Socials || Socials;
    const GuildConfig = deps.GuildConfig || require('../utils/guildConfig');
    const _run = deps._runYtDlp || _runYtDlp;

    const accounts = await SocialsModel.find({ disabled: { $ne: true } }).lean();

    const byGuild = new Map();
    for (const a of accounts) {
        if (!byGuild.has(a.guildId)) byGuild.set(a.guildId, []);
        byGuild.get(a.guildId).push(a);
    }

    let polledAccounts = 0;

    for (const [guildId, guildAccounts] of byGuild) {
        const cfg = await GuildConfig.getGuildConfig(guildId);
        if (!cfg || !cfg.socials || !cfg.socials.enabled) continue;
        const channel = client.channels.cache.get(cfg.socials.channelId);
        if (!channel) {
            logger.warn(`channel ${cfg.socials.channelId} not found in guild ${guildId}, skipping`);
            continue;
        }
        for (const account of guildAccounts) {
            try {
                await pollOneAccount(client, channel, account, { _runYtDlp: _run, Socials: SocialsModel });
                polledAccounts += 1;
            } catch (err) {
                logger.error(`unhandled error polling ${account.platform}/${account.username}: ${err.message}`);
            }
        }
    }

    return { polledGuilds: byGuild.size, polledAccounts };
}

async function startSocialsScheduler(client, deps = {}) {
    if (schedulerActive) return true;
    const spawnImpl = deps.spawnImpl || spawn;
    schedulerClient = client;

    const probe = spawnImpl('yt-dlp', ['--version']);
    const available = await new Promise((resolve) => {
        probe.on('error', () => resolve(false));
        probe.on('close', (code) => resolve(code === 0));
    });

    if (!available) {
        logger.error('yt-dlp not found on PATH, socials scheduler disabled');
        return false;
    }

    schedulerHandle = setInterval(async () => {
        try {
            await pollAllGuilds(schedulerClient);
        } catch (err) {
            logger.error(`scheduler tick error: ${err.message}`);
        }
    }, POLL_INTERVAL_MS);

    schedulerActive = true;
    logger.info(`socials scheduler started (interval ${POLL_INTERVAL_MS / 1000}s)`);
    return true;
}

function stopSocialsScheduler() {
    if (schedulerHandle) {
        clearInterval(schedulerHandle);
        schedulerHandle = null;
    }
    schedulerActive = false;
    schedulerClient = null;
    logger.info('socials scheduler stopped');
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot" && npm test -- tests/services/socials.test.js`
Expected: PASS (all tests)

- [ ] **Step 5: Commit**

```bash
cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot"
git add src/services/socials.js tests/services/socials.test.js
git commit -m "feat(socials): add pollAllGuilds and scheduler lifecycle"
```

---

## Task 8: Wire scheduler into `src/index.js` and `events/ready.js`

**Files:**
- Modify: `src/index.js` (add `startSocialsScheduler`/`stopSocialsScheduler` calls)
- Modify: `events/ready.js` (add scheduler start to ready event)

- [ ] **Step 1: Read `src/index.js` to find the ready and shutdown hooks**

Run: `Read("C:/Users/Sweetosky/Documents/htdoc/CookieBot/src/index.js")`
Expected: a file with Discord client login, a `client.once(Events.ClientReady, ...)` block, and likely a SIGTERM/SIGINT handler.

- [ ] **Step 2: Add the scheduler start to the ready event**

Inside the `Events.ClientReady` callback, after any existing init code, add:

```js
    const { startSocialsScheduler, stopSocialsScheduler } = require('./services/socials');
    startSocialsScheduler(client);
    client.on('shardDisconnect', () => stopSocialsScheduler());
```

(If `client.on('shardDisconnect', ...)` already exists for other purposes, just call `stopSocialsScheduler` inside that existing handler instead of registering a new one.)

- [ ] **Step 3: Wire shutdown in the SIGTERM/SIGINT handler**

Locate the existing shutdown handler in `src/index.js` (search for `SIGTERM` or `process.on`). Inside its existing callback, add a call to `stopSocialsScheduler()` before any other teardown. Do not duplicate the handler.

- [ ] **Step 4: Add a log line in `events/ready.js`**

Read `events/ready.js`. If it currently does `console.log('Bot is ready')` or similar, add a follow-up line:

```js
    const { startSocialsScheduler } = require('../services/socials');
    startSocialsScheduler(client);
```

(If `events/ready.js` does NOT exist, the wiring in Step 2 is sufficient — the ready event is in `src/index.js`.)

- [ ] **Step 5: Commit**

```bash
cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot"
git add src/index.js events/ready.js
git commit -m "feat(socials): wire scheduler into bot lifecycle"
```

---

## Task 9: Add the `socials setup` slash command

**Files:**
- Create: `slashCommands/socials/setup.js`

**Interfaces:**
- Command name: `socials-setup` (from folder + filename)
- Permission: `PermissionFlagsBits.ManageGuild` (enforced by router)
- Options: one channel option `channel`

- [ ] **Step 1: Create the command file**

Write `slashCommands/socials/setup.js`:

```js
const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, ChannelType } = require('discord.js');
const { setChannel } = require('../../services/socials');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('socials-setup')
        .setDescription('Configure le salon où le bot enverra les notifications TikTok/Instagram')
        .addChannelOption((opt) =>
            opt
                .setName('channel')
                .setDescription('Salon de notification')
                .addChannelTypes(ChannelType.GuildText)
                .setRequired(true)
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const channel = interaction.options.getChannel('channel', true);
        await setChannel(interaction.guildId, channel.id);
        await interaction.editReply({
            content: `Salon de notification configuré sur ${channel}. Tu peux maintenant ajouter des comptes avec /socials add.`,
        });
    },
};
```

- [ ] **Step 2: Re-register slash commands**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot" && node src/cmd.js`
Expected: logs indicating successful command registration. If commands fail to register, check the bot token in `.env` and network connectivity.

- [ ] **Step 3: Commit**

```bash
cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot"
git add slashCommands/socials/setup.js
git commit -m "feat(socials): add /socials-setup command"
```

---

## Task 10: Add the `socials add` slash command

**Files:**
- Create: `slashCommands/socials/add.js`

- [ ] **Step 1: Create the command file**

Write `slashCommands/socials/add.js`:

```js
const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { addAccount } = require('../../services/socials');
const { getGuildConfig } = require('../../utils/guildConfig');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('socials-add')
        .setDescription('Ajouter un compte TikTok ou Instagram à surveiller')
        .addStringOption((opt) =>
            opt
                .setName('platform')
                .setDescription('Plateforme')
                .setRequired(true)
                .addChoices(
                    { name: 'TikTok', value: 'tiktok' },
                    { name: 'Instagram', value: 'instagram' }
                )
        )
        .addStringOption((opt) =>
            opt
                .setName('username')
                .setDescription('Nom d\'utilisateur (sans le @)')
                .setRequired(true)
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const platform = interaction.options.getString('platform', true);
        const username = interaction.options.getString('username', true).replace(/^@/, '').trim();

        if (!username) {
            return interaction.editReply({ content: 'Username invalide.' });
        }

        const cfg = await getGuildConfig(interaction.guildId);
        if (!cfg.socials || !cfg.socials.channelId) {
            return interaction.editReply({
                content: 'Configure d\'abord le salon de notification avec `/socials-setup`.',
            });
        }

        await addAccount(interaction.guildId, platform, username, interaction.user.id);
        await interaction.editReply({
            content: `Compte ${platform} @${username} ajouté. Le bot vérifiera toutes les 5 minutes.`,
        });
    },
};
```

- [ ] **Step 2: Re-register slash commands**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot" && node src/cmd.js`
Expected: command registered successfully.

- [ ] **Step 3: Commit**

```bash
cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot"
git add slashCommands/socials/add.js
git commit -m "feat(socials): add /socials-add command"
```

---

## Task 11: Add the `socials remove` slash command

**Files:**
- Create: `slashCommands/socials/remove.js`

- [ ] **Step 1: Create the command file**

Write `slashCommands/socials/remove.js`:

```js
const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { removeAccount } = require('../../services/socials');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('socials-remove')
        .setDescription('Supprimer un compte surveillé')
        .addStringOption((opt) =>
            opt
                .setName('platform')
                .setDescription('Plateforme')
                .setRequired(true)
                .addChoices(
                    { name: 'TikTok', value: 'tiktok' },
                    { name: 'Instagram', value: 'instagram' }
                )
        )
        .addStringOption((opt) =>
            opt
                .setName('username')
                .setDescription('Nom d\'utilisateur (sans le @)')
                .setRequired(true)
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const platform = interaction.options.getString('platform', true);
        const username = interaction.options.getString('username', true).replace(/^@/, '').trim();
        const result = await removeAccount(interaction.guildId, platform, username);
        if (result.deletedCount === 0) {
            return interaction.editReply({ content: `Aucun compte ${platform} @${username} trouvé.` });
        }
        await interaction.editReply({ content: `Compte ${platform} @${username} supprimé.` });
    },
};
```

- [ ] **Step 2: Re-register slash commands**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot" && node src/cmd.js`

- [ ] **Step 3: Commit**

```bash
cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot"
git add slashCommands/socials/remove.js
git commit -m "feat(socials): add /socials-remove command"
```

---

## Task 12: Add the `socials list` slash command

**Files:**
- Create: `slashCommands/socials/list.js`

- [ ] **Step 1: Create the command file**

Write `slashCommands/socials/list.js`:

```js
const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { getAccounts } = require('../../services/socials');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('socials-list')
        .setDescription('Lister les comptes TikTok/Instagram surveillés sur ce serveur'),
    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const accounts = await getAccounts(interaction.guildId);
        if (accounts.length === 0) {
            return interaction.editReply({ content: 'Aucun compte surveillé. Utilise `/socials-add` pour commencer.' });
        }
        const lines = accounts.map((a) => `- **${a.platform}** @${a.username} ${a.lastPostId ? `(dernier post: ${a.lastPostId})` : '(pas encore vérifié)'}`);
        await interaction.editReply({ content: `Comptes surveillés :\n${lines.join('\n')}` });
    },
};
```

- [ ] **Step 2: Re-register slash commands**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot" && node src/cmd.js`

- [ ] **Step 3: Commit**

```bash
cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot"
git add slashCommands/socials/list.js
git commit -m "feat(socials): add /socials-list command"
```

---

## Task 13: Add the `socials check` slash command (force poll)

**Files:**
- Create: `slashCommands/socials/check.js`

- [ ] **Step 1: Create the command file**

Write `slashCommands/socials/check.js`:

```js
const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { pollAllGuilds } = require('../../services/socials');
const { getGuildConfig } = require('../../utils/guildConfig');
const Socials = require('../../models/SocialsSchema');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('socials-check')
        .setDescription('Forcer une vérification immédiate des comptes de ce serveur')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const cfg = await getGuildConfig(interaction.guildId);
        if (!cfg.socials || !cfg.socials.channelId) {
            return interaction.editReply({ content: 'Aucun salon de notification configuré.' });
        }

        const accounts = await Socials.find({ guildId: interaction.guildId, disabled: { $ne: true } }).lean();
        if (accounts.length === 0) {
            return interaction.editReply({ content: 'Aucun compte surveillé sur ce serveur.' });
        }

        const channel = interaction.client.channels.cache.get(cfg.socials.channelId);
        if (!channel) {
            return interaction.editReply({ content: 'Salon de notification introuvable. Reconfigure avec `/socials-setup`.' });
        }

        const deps = { Socials };
        const { pollOneAccount } = require('../../services/socials');
        let sent = 0;
        for (const account of accounts) {
            const res = await pollOneAccount(interaction.client, channel, account, deps);
            sent += res.sent;
        }

        await interaction.editReply({ content: sent > 0 ? `${sent} nouveau(x) post(s) envoyé(s).` : 'Aucun nouveau post.' });
    },
};
```

- [ ] **Step 2: Re-register slash commands**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot" && node src/cmd.js`

- [ ] **Step 3: Commit**

```bash
cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot"
git add slashCommands/socials/check.js
git commit -m "feat(socials): add /socials-check command"
```

---

## Task 14: Add dashboard server actions and page

**Files:**
- Create: `dashboard/app/dashboard/[guildId]/socials/actions.ts`
- Create: `dashboard/app/dashboard/[guildId]/socials/SocialsForm.tsx`
- Create: `dashboard/app/dashboard/[guildId]/socials/page.tsx`
- Create: `dashboard/app/dashboard/[guildId]/socials/actions.test.ts`

**Interfaces (actions.ts):**
- `addAccountAction(formData: FormData)`: `Promise<void>` — reads `platform`, `username`, calls `addAccount` after `requireGuildAccess` + `connectDB`
- `removeAccountAction(formData: FormData)`: `Promise<void>` — reads `platform`, `username`, calls `removeAccount`
- `setChannelAction(formData: FormData)`: `Promise<void>` — reads `channelId`, updates `GuildSchema.socials`

- [ ] **Step 1: Write the failing tests for actions**

Create `dashboard/app/dashboard/[guildId]/socials/actions.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { addAccountAction, removeAccountAction, setChannelAction } from './actions';
import { Socials } from '@/lib/models/SocialsSchema';
import GuildConfig from '@/lib/models/GuildSchema';

vi.mock('@/lib/authorize', () => ({
  requireGuildAccess: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/db', () => ({
  connectDB: vi.fn().mockResolvedValue(undefined),
}));

describe('addAccountAction', () => {
  beforeEach(() => vi.clearAllMocks());

  it('inserts a social account after auth and db checks', async () => {
    const spy = vi.spyOn(Socials, 'findOneAndUpdate').mockResolvedValue({} as any);
    const fd = new FormData();
    fd.set('guildId', 'g1');
    fd.set('platform', 'tiktok');
    fd.set('username', 'psg');
    fd.set('userId', 'u1');
    await addAccountAction(fd);
    expect(spy).toHaveBeenCalledWith(
      { guildId: 'g1', platform: 'tiktok', username: 'psg' },
      expect.objectContaining({ $setOnInsert: expect.any(Object) }),
      { upsert: true, new: true }
    );
  });
});

describe('removeAccountAction', () => {
  it('deletes the social account', async () => {
    const spy = vi.spyOn(Socials, 'deleteOne').mockResolvedValue({ deletedCount: 1 } as any);
    const fd = new FormData();
    fd.set('guildId', 'g1');
    fd.set('platform', 'tiktok');
    fd.set('username', 'psg');
    await removeAccountAction(fd);
    expect(spy).toHaveBeenCalledWith({ guildId: 'g1', platform: 'tiktok', username: 'psg' });
  });
});

describe('setChannelAction', () => {
  it('updates the guild socials channel', async () => {
    const spy = vi.spyOn(GuildConfig, 'findOneAndUpdate').mockResolvedValue({} as any);
    const fd = new FormData();
    fd.set('guildId', 'g1');
    fd.set('channelId', 'c1');
    await setChannelAction(fd);
    expect(spy).toHaveBeenCalledWith(
      { guildId: 'g1' },
      expect.objectContaining({ $set: expect.objectContaining({ 'socials.channelId': 'c1', 'socials.enabled': true }) }),
      { upsert: true, new: true }
    );
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot/dashboard" && npm test -- socials/actions.test.ts`
Expected: FAIL — module `./actions` does not exist.

- [ ] **Step 3: Implement the server actions**

Create `dashboard/app/dashboard/[guildId]/socials/actions.ts`:

```ts
'use server';

import { revalidatePath } from 'next/cache';
import { requireGuildAccess } from '@/lib/authorize';
import { connectDB } from '@/lib/db';
import { Socials } from '@/lib/models/SocialsSchema';
import GuildConfig from '@/lib/models/GuildSchema';

export async function addAccountAction(formData: FormData): Promise<void> {
  const guildId = formData.get('guildId') as string;
  const platform = formData.get('platform') as string;
  const username = ((formData.get('username') as string) || '').replace(/^@/, '').trim();
  const userId = formData.get('userId') as string;

  await requireGuildAccess(guildId);
  await connectDB();

  await Socials.findOneAndUpdate(
    { guildId, platform, username },
    { $setOnInsert: { createdAt: new Date(), createdBy: userId, lastPostId: '', disabled: false } },
    { upsert: true, new: true }
  );

  revalidatePath(`/dashboard/${guildId}/socials`);
}

export async function removeAccountAction(formData: FormData): Promise<void> {
  const guildId = formData.get('guildId') as string;
  const platform = formData.get('platform') as string;
  const username = ((formData.get('username') as string) || '').replace(/^@/, '').trim();

  await requireGuildAccess(guildId);
  await connectDB();

  await Socials.deleteOne({ guildId, platform, username });
  revalidatePath(`/dashboard/${guildId}/socials`);
}

export async function setChannelAction(formData: FormData): Promise<void> {
  const guildId = formData.get('guildId') as string;
  const channelId = formData.get('channelId') as string;

  await requireGuildAccess(guildId);
  await connectDB();

  await GuildConfig.findOneAndUpdate(
    { guildId },
    { $set: { 'socials.channelId': channelId, 'socials.enabled': true } },
    { upsert: true, new: true }
  );

  revalidatePath(`/dashboard/${guildId}/socials`);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot/dashboard" && npm test -- socials/actions.test.ts`
Expected: PASS (3 tests)

- [ ] **Step 5: Implement the client form component**

Create `dashboard/app/dashboard/[guildId]/socials/SocialsForm.tsx`:

```tsx
'use client';

import { useState } from 'react';
import { addAccountAction, removeAccountAction, setChannelAction } from './actions';

type Account = {
  _id: string;
  platform: string;
  username: string;
  lastPostId: string;
};

export function SocialsForm({
  guildId,
  userId,
  accounts,
  currentChannelId,
  channels,
}: {
  guildId: string;
  userId: string;
  accounts: Account[];
  currentChannelId: string;
  channels: { id: string; name: string }[];
}) {
  const [platform, setPlatform] = useState('tiktok');
  const [username, setUsername] = useState('');
  const [channelId, setChannelId] = useState(currentChannelId);

  return (
    <div className="space-y-8">
      <section>
        <h2 className="text-lg font-semibold mb-2">Salon de notification</h2>
        <form action={setChannelAction} className="flex gap-2">
          <input type="hidden" name="guildId" value={guildId} />
          <select
            name="channelId"
            value={channelId}
            onChange={(e) => setChannelId(e.target.value)}
            className="border rounded px-2 py-1 bg-bg-dark text-white"
          >
            <option value="">— Choisir un salon —</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>#{c.name}</option>
            ))}
          </select>
          <button type="submit" className="px-3 py-1 rounded bg-primary text-white">
            Enregistrer
          </button>
        </form>
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-2">Ajouter un compte</h2>
        <form action={addAccountAction} className="flex gap-2">
          <input type="hidden" name="guildId" value={guildId} />
          <input type="hidden" name="userId" value={userId} />
          <select
            name="platform"
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            className="border rounded px-2 py-1 bg-bg-dark text-white"
          >
            <option value="tiktok">TikTok</option>
            <option value="instagram">Instagram</option>
          </select>
          <input
            name="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="@username"
            className="border rounded px-2 py-1 bg-bg-dark text-white"
          />
          <button type="submit" className="px-3 py-1 rounded bg-primary text-white">
            Ajouter
          </button>
        </form>
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-2">Comptes surveillés</h2>
        {accounts.length === 0 ? (
          <p className="text-gray-400">Aucun compte.</p>
        ) : (
          <ul className="space-y-2">
            {accounts.map((a) => (
              <li key={a._id} className="flex items-center justify-between bg-bg-dark p-2 rounded">
                <span>
                  <strong>{a.platform}</strong> @{a.username}
                  {a.lastPostId && <span className="text-gray-500 text-sm ml-2">dernier: {a.lastPostId}</span>}
                </span>
                <form action={removeAccountAction}>
                  <input type="hidden" name="guildId" value={guildId} />
                  <input type="hidden" name="platform" value={a.platform} />
                  <input type="hidden" name="username" value={a.username} />
                  <button type="submit" className="text-red-400 hover:text-red-300 text-sm">
                    Supprimer
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
```

- [ ] **Step 6: Implement the page**

Create `dashboard/app/dashboard/[guildId]/socials/page.tsx`:

```tsx
import { requireGuildAccess } from '@/lib/authorize';
import { connectDB } from '@/lib/db';
import { Socials } from '@/lib/models/SocialsSchema';
import GuildConfig from '@/lib/models/GuildSchema';
import { getSession } from '@/lib/session';
import { SocialsForm } from './SocialsForm';

export default async function SocialsPage({ params }: { params: { guildId: string } }) {
  const { guildId } = params;
  await requireGuildAccess(guildId);
  await connectDB();

  const [accounts, cfg, session] = await Promise.all([
    Socials.find({ guildId, disabled: { $ne: true } }).lean(),
    GuildConfig.findOne({ guildId }).lean(),
    getSession(),
  ]);

  // Fetch channels via Discord REST
  const token = session?.accessToken;
  const channelsRes = await fetch(`https://discord.com/api/v10/guilds/${guildId}/channels`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  const channelsRaw = channelsRes.ok ? await channelsRes.json() : [];
  const channels = (channelsRaw as any[])
    .filter((c) => c.type === 0) // GUILD_TEXT
    .map((c) => ({ id: c.id, name: c.name }));

  const currentChannelId = (cfg as any)?.socials?.channelId || '';

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold mb-6">Notifications TikTok / Instagram</h1>
      <SocialsForm
        guildId={guildId}
        userId={session?.userId || ''}
        accounts={accounts.map((a: any) => ({
          _id: a._id.toString(),
          platform: a.platform,
          username: a.username,
          lastPostId: a.lastPostId,
        }))}
        currentChannelId={currentChannelId}
        channels={channels}
      />
    </div>
  );
}
```

(If `getSession()` has a different shape in this codebase, read `lib/session.ts` first and adapt. The key fields needed are `accessToken` and `userId`.)

- [ ] **Step 7: Re-run dashboard tests**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot/dashboard" && npm test -- socials/actions.test.ts`
Expected: PASS (still 3 tests, no regressions)

- [ ] **Step 8: Lint check**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot/dashboard" && npm run lint`
Expected: no new errors. If ESLint flags the `any` types, that's acceptable for this MVP — leave them, address in a follow-up.

- [ ] **Step 9: Commit**

```bash
cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot"
git add dashboard/app/dashboard/\[guildId\]/socials/
git commit -m "feat(dashboard): add socials notification management page"
```

---

## Task 15: End-to-end smoke test

**Files:** no code changes — verification only.

- [ ] **Step 1: Start the bot stack**

Run: `cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot" && npm start`
Expected: docker compose starts bot, dashboard, lavalink, mongodb. The bot's `ready` event logs should include the line `socials scheduler started (interval 300s)`.

- [ ] **Step 2: Verify yt-dlp is available in the bot container**

Run: `docker compose exec bot yt-dlp --version`
Expected: a version string like `2024.10.07`. If `command not found`, the bot needs `yt-dlp` added to its Dockerfile — patch the Dockerfile to `RUN apt-get install -y yt-dlp` or `pip install yt-dlp` depending on the existing base image.

- [ ] **Step 3: In Discord, run `/socials-setup` and pick a channel**

Expected: ephemeral reply "Salon de notification configuré sur #xxx. Tu peux maintenant ajouter des comptes avec /socials add."

- [ ] **Step 4: Run `/socials-add tiktok psg`**

Expected: ephemeral reply "Compte tiktok @psg ajouté. Le bot vérifiera toutes les 5 minutes."

- [ ] **Step 5: Run `/socials-list`**

Expected: ephemeral reply listing `tiktok @psg (pas encore vérifié)`.

- [ ] **Step 6: Run `/socials-check`**

Expected: ephemeral reply "Aucun nouveau post." (or a count, if PSG posted in the last few minutes). If `lastPostId` got set, `/socials-list` will show it.

- [ ] **Step 7: Open the dashboard page**

Navigate to `http://localhost:3000/dashboard/<guildId>/socials` (replace `<guildId>` with the actual snowflake).
Expected: page renders with the form, the channel selector, and the `psg` account listed.

- [ ] **Step 8: Final commit if any cleanup was needed**

```bash
cd "C:/Users/Sweetosky/Documents/htdoc/CookieBot"
git status
# if anything needs committing, fix it then:
git add -A
git commit -m "chore: post-smoke-test cleanup"
```

---

## Self-Review

**Spec coverage:**
- Service unifié + setInterval + spawn yt-dlp → Tasks 4–8
- Schema Mongoose avec index unique → Task 2
- 5 slash commands → Tasks 9–13
- Page dashboard + actions → Task 14
- Dédup via lastPostId → Task 6 (pollOneAccount breaks on first match)
- Embed riche → Task 3
- Tolérance erreurs (private/429/timeout/JSONL invalide) → Task 6 (pollOneAccount classification) + Task 7 (try/catch global)
- Channel not found → Task 7 (pollAllGuilds skips with warn)
- Tests Jest pour service → Tasks 4, 5, 6, 7
- Tests Vitest pour actions → Task 14

**Placeholder scan:** no TBD/TODO, all code blocks complete.

**Type consistency:** `addAccount(guildId, platform, username, userId)` consistent in service (Task 5) and dashboard action (Task 14). `setChannel(guildId, channelId)` consistent in service (Task 6) and dashboard action (Task 14). `Socials` model used the same way in both codebases.

**Out-of-scope risks:**
- Dashboard `getSession()` shape may differ — Step 6 of Task 14 has a note to verify against `lib/session.ts`. If different, adapt the page; the actions don't depend on the session shape.
- Docker base image may not have yt-dlp — Task 15 Step 2 has a patch instruction.

Plan complete. Ready for execution.
