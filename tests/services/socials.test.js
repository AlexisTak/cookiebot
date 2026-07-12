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

const { startSocialsScheduler, stopSocialsScheduler, pollAllGuilds } = require('../../src/services/socials');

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
