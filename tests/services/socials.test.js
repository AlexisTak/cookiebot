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
