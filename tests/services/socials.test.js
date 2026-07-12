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
