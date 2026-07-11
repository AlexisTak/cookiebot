jest.mock('../../utils/logger', () => ({ getLogChannel: jest.fn() }));
jest.mock('../../utils/automod', () => ({ runAutoMod: jest.fn() }));
jest.mock('../../utils/guildConfig', () => ({ getCachedGuildConfig: jest.fn() }));

const { getLogChannel } = require('../../utils/logger');
const { runAutoMod } = require('../../utils/automod');
const { getCachedGuildConfig } = require('../../utils/guildConfig');
const messageUpdate = require('../../events/messageUpdate');

function makeMessage(overrides = {}) {
    return {
        guild: { id: 'g1' },
        author: { id: 'user1', bot: false, username: 'User', displayAvatarURL: jest.fn().mockReturnValue('https://example.com/a.png') },
        channelId: 'chan1',
        content: 'old content',
        url: 'https://discord.com/channels/g1/chan1/msg1',
        ...overrides,
    };
}

function makeClient() {
    return {};
}

describe('messageUpdate', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.useFakeTimers();
        getLogChannel.mockResolvedValue(null);
        getCachedGuildConfig.mockResolvedValue({ automodEnabled: false });
        runAutoMod.mockResolvedValue(false);
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    test('ignores updates outside a guild (DMs)', async () => {
        const oldMessage = makeMessage({ content: 'old' });
        const newMessage = makeMessage({ content: 'new', guild: null });
        const client = makeClient();

        await messageUpdate.execute(oldMessage, newMessage, client);

        expect(client.editSnipeCache).toBeUndefined();
    });

    test('ignores updates from bots', async () => {
        const oldMessage = makeMessage({ content: 'old' });
        const newMessage = makeMessage({ content: 'new', author: { id: 'bot1', bot: true } });
        const client = makeClient();

        await messageUpdate.execute(oldMessage, newMessage, client);

        expect(client.editSnipeCache).toBeUndefined();
    });

    test('ignores updates where the content did not actually change (e.g. embed load)', async () => {
        const oldMessage = makeMessage({ content: 'same' });
        const newMessage = makeMessage({ content: 'same' });
        const client = makeClient();

        await messageUpdate.execute(oldMessage, newMessage, client);

        expect(client.editSnipeCache).toBeUndefined();
    });

    test('caches the edit for /snipe edit', async () => {
        const oldMessage = makeMessage({ content: 'before' });
        const newMessage = makeMessage({ content: 'after' });
        const client = makeClient();

        await messageUpdate.execute(oldMessage, newMessage, client);

        expect(client.editSnipeCache.get('chan1')).toEqual(
            expect.objectContaining({ before: 'before', after: 'after' })
        );
    });

    test('does not cache when the old message had no content (uncached partial)', async () => {
        const oldMessage = makeMessage({ content: '' });
        const newMessage = makeMessage({ content: 'after' });
        const client = makeClient();

        await messageUpdate.execute(oldMessage, newMessage, client);

        expect(client.editSnipeCache.get('chan1')).toBeUndefined();
    });

    test('expires the edit-snipe cache entry after 5 minutes', async () => {
        const oldMessage = makeMessage({ content: 'before' });
        const newMessage = makeMessage({ content: 'after' });
        const client = makeClient();

        await messageUpdate.execute(oldMessage, newMessage, client);
        jest.advanceTimersByTime(5 * 60 * 1000);

        expect(client.editSnipeCache.get('chan1')).toBeUndefined();
    });

    test('logs the edit when a log channel is configured', async () => {
        const logChannel = { send: jest.fn().mockResolvedValue({}) };
        getLogChannel.mockResolvedValue(logChannel);
        const oldMessage = makeMessage({ content: 'before' });
        const newMessage = makeMessage({ content: 'after' });
        const client = makeClient();

        await messageUpdate.execute(oldMessage, newMessage, client);

        expect(logChannel.send).toHaveBeenCalledWith(
            expect.objectContaining({ embeds: expect.any(Array) })
        );
    });

    // Auto-mod only ever saw new messages, so posting something harmless and editing it into a
    // banned word, an invite link or a mention flood bypassed every filter.
    describe('auto-moderation of edits', () => {
        test('runs auto-mod on the edited content', async () => {
            getCachedGuildConfig.mockResolvedValue({ automodEnabled: true });
            const newMessage = makeMessage({ content: 'new content' });

            await messageUpdate.execute(makeMessage(), newMessage, makeClient());

            expect(runAutoMod).toHaveBeenCalledWith(newMessage, { automodEnabled: true }, { checkSpam: false });
        });

        test('stops processing when auto-mod deleted the edited message', async () => {
            getCachedGuildConfig.mockResolvedValue({ automodEnabled: true });
            runAutoMod.mockResolvedValue(true);
            const client = makeClient();

            await messageUpdate.execute(makeMessage(), makeMessage({ content: 'new content' }), client);

            // No edit-snipe entry: /editsnipe would otherwise hand the deleted content straight back.
            expect(client.editSnipeCache?.size ?? 0).toBe(0);
            expect(getLogChannel).not.toHaveBeenCalled();
        });

        test('skips auto-mod entirely when it is disabled', async () => {
            const client = makeClient();

            await messageUpdate.execute(makeMessage(), makeMessage({ content: 'new content' }), client);

            expect(runAutoMod).not.toHaveBeenCalled();
        });
    });
});
