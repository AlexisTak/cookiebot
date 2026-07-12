jest.mock('../../models/LevelSchema', () => ({ findOneAndUpdate: jest.fn() }));
jest.mock('../../models/AfkSchema', () => ({ findOne: jest.fn(), deleteOne: jest.fn() }));
jest.mock('../../utils/triggers', () => ({ matchTrigger: jest.fn() }));
jest.mock('../../utils/afk', () => ({ mayBeAfk: jest.fn(), clearAfk: jest.fn() }));
jest.mock('../../utils/automod', () => ({ runAutoMod: jest.fn() }));
jest.mock('../../utils/guildConfig', () => ({ getCachedGuildConfig: jest.fn() }));
jest.mock('../../utils/economy', () => ({ updateBalance: jest.fn() }));
jest.mock('../../utils/upsertRetry', () => ({ upsertWithRetry: jest.fn() }));

const LevelSchema = require('../../models/LevelSchema');
const AfkSchema = require('../../models/AfkSchema');
const { matchTrigger } = require('../../utils/triggers');
const { mayBeAfk, clearAfk } = require('../../utils/afk');
const { runAutoMod } = require('../../utils/automod');
const { getCachedGuildConfig } = require('../../utils/guildConfig');
const { updateBalance } = require('../../utils/economy');
const { upsertWithRetry } = require('../../utils/upsertRetry');
const messageCreate = require('../../events/messageCreate');

function makeMessage(overrides = {}) {
    return {
        author: { id: 'user1', bot: false },
        guild: {
            id: 'g1',
            channels: { cache: { get: jest.fn() } },
            roles: { cache: { get: jest.fn() } },
        },
        channel: { id: 'chan1', send: jest.fn().mockResolvedValue({}) },
        content: 'hello world',
        mentions: { users: new Map() },
        member: { roles: { cache: { has: jest.fn().mockReturnValue(false) }, add: jest.fn().mockResolvedValue({}) } },
        reply: jest.fn().mockResolvedValue({}),
        client: { user: { id: 'bot1' } },
        ...overrides,
    };
}

describe('messageCreate', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.useFakeTimers();
        getCachedGuildConfig.mockResolvedValue({});
        matchTrigger.mockResolvedValue(null);
        mayBeAfk.mockReturnValue(true);
        AfkSchema.findOne.mockResolvedValue(null);
        runAutoMod.mockResolvedValue(false);
        updateBalance.mockResolvedValue({});
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    test('ignores messages from bots', async () => {
        const message = makeMessage({ author: { id: 'bot1', bot: true } });

        await messageCreate.execute(message);

        expect(getCachedGuildConfig).not.toHaveBeenCalled();
    });

    test('ignores messages outside a guild (DMs)', async () => {
        const message = makeMessage({ guild: null });

        await messageCreate.execute(message);

        expect(getCachedGuildConfig).not.toHaveBeenCalled();
    });

    test('continues processing even if loading guild config fails', async () => {
        getCachedGuildConfig.mockRejectedValue(new Error('db down'));
        const message = makeMessage();

        await expect(messageCreate.execute(message)).resolves.not.toThrow();
    });

    describe('automod', () => {
        test('runs automod when enabled and stops further processing if it actioned the message', async () => {
            getCachedGuildConfig.mockResolvedValue({ automodEnabled: true });
            runAutoMod.mockResolvedValue(true);
            const message = makeMessage();

            await messageCreate.execute(message);

            expect(runAutoMod).toHaveBeenCalledWith(message, { automodEnabled: true });
            expect(matchTrigger).not.toHaveBeenCalled();
        });

        test('continues to triggers/leveling when automod did not action the message', async () => {
            getCachedGuildConfig.mockResolvedValue({ automodEnabled: true });
            runAutoMod.mockResolvedValue(false);
            const message = makeMessage();

            await messageCreate.execute(message);

            expect(matchTrigger).toHaveBeenCalled();
        });

        test('skips automod entirely when disabled', async () => {
            getCachedGuildConfig.mockResolvedValue({ automodEnabled: false });
            const message = makeMessage();

            await messageCreate.execute(message);

            expect(runAutoMod).not.toHaveBeenCalled();
        });
    });

    describe('triggers', () => {
        test('replies with the response of the matched trigger', async () => {
            matchTrigger.mockResolvedValue({ trigger: 'hello', response: 'hi there' });
            const message = makeMessage({ content: 'oh hello world' });

            await messageCreate.execute(message);

            expect(matchTrigger).toHaveBeenCalledWith('g1', 'oh hello world');
            expect(message.reply).toHaveBeenCalledWith(
                expect.objectContaining({ content: 'hi there' })
            );
        });

        test('stays silent when no trigger matches', async () => {
            matchTrigger.mockResolvedValue(null);
        mayBeAfk.mockReturnValue(true);
            const message = makeMessage({ content: 'nothing to see here' });

            await messageCreate.execute(message);

            expect(message.reply).not.toHaveBeenCalled();
        });

        test('continues processing when the trigger lookup fails', async () => {
            matchTrigger.mockRejectedValue(new Error('db down'));
            const message = makeMessage();

            await expect(messageCreate.execute(message)).resolves.not.toThrow();
        });
    });

    describe('AFK return', () => {
        test('welcomes the author back and clears their AFK status', async () => {
            AfkSchema.findOne.mockResolvedValueOnce({ since: new Date(Date.now() - 5 * 60_000) });
            const message = makeMessage();

            await messageCreate.execute(message);

            expect(AfkSchema.deleteOne).toHaveBeenCalledWith({ userId: 'user1', guildId: 'g1' });
            expect(message.reply).toHaveBeenCalledWith(
                expect.objectContaining({ content: expect.stringContaining('Bon retour') })
            );
        });

        test('stops further processing (leveling) after an AFK return', async () => {
            getCachedGuildConfig.mockResolvedValue({ levelingEnabled: true });
            AfkSchema.findOne.mockResolvedValueOnce({ since: new Date() });
            const message = makeMessage();

            await messageCreate.execute(message);

            expect(upsertWithRetry).not.toHaveBeenCalled();
        });
    });

    describe('AFK mention', () => {
        test('notifies when a mentioned user is AFK', async () => {
            const mentionedUser = { tag: 'Mentioned#0001' };
            const message = makeMessage({ mentions: { users: new Map([['target1', mentionedUser]]) } });
            AfkSchema.findOne
                .mockResolvedValueOnce(null) // author not AFK
                .mockResolvedValueOnce({ reason: 'sleeping', since: new Date(Date.now() - 60_000) }); // mentioned user AFK

            await messageCreate.execute(message);

            expect(message.reply).toHaveBeenCalledWith(
                expect.objectContaining({ content: expect.stringContaining('est actuellement AFK') })
            );
        });

        test('ignores self-mentions and bot mentions when checking AFK', async () => {
            const message = makeMessage({
                mentions: { users: new Map([['user1', { tag: 'Self' }], ['bot1', { tag: 'Bot' }]]) },
            });

            await messageCreate.execute(message);

            expect(AfkSchema.findOne).toHaveBeenCalledTimes(1); // only the author's own AFK check
        });

        test('continues when an individual mention AFK lookup fails', async () => {
            const message = makeMessage({ mentions: { users: new Map([['target1', { tag: 'Target' }]]) } });
            AfkSchema.findOne
                .mockResolvedValueOnce(null)
                .mockRejectedValueOnce(new Error('db down'));

            await expect(messageCreate.execute(message)).resolves.not.toThrow();
        });
    });

    describe('leveling', () => {
        test('does nothing when leveling is disabled', async () => {
            getCachedGuildConfig.mockResolvedValue({ levelingEnabled: false });
            const message = makeMessage();

            await messageCreate.execute(message);

            expect(upsertWithRetry).not.toHaveBeenCalled();
        });

        test('does nothing when the XP cooldown blocks the write (upsert returns a stale doc)', async () => {
            getCachedGuildConfig.mockResolvedValue({ levelingEnabled: true });
            upsertWithRetry.mockResolvedValue({ lastXpAt: new Date(Date.now() - 60_000), level: 0, xp: 0 });
            const message = makeMessage();

            await messageCreate.execute(message);

            expect(updateBalance).not.toHaveBeenCalled();
        });

        test('awards XP and passive credits on a fresh write', async () => {
            getCachedGuildConfig.mockResolvedValue({ levelingEnabled: true });
            upsertWithRetry.mockResolvedValue({ lastXpAt: new Date(), level: 0, xp: 10 });
            const message = makeMessage();

            await messageCreate.execute(message);

            expect(updateBalance).toHaveBeenCalledWith('user1', 'g1', expect.any(Number));
        });

        test('levels up and announces when XP crosses the threshold', async () => {
            getCachedGuildConfig.mockResolvedValue({ levelingEnabled: true });
            upsertWithRetry.mockResolvedValue({ lastXpAt: new Date(), level: 0, xp: 150 });
            LevelSchema.findOneAndUpdate.mockResolvedValue({ level: 1, xp: 50 });
            const message = makeMessage();

            await messageCreate.execute(message);

            expect(message.channel.send).toHaveBeenCalledWith(expect.stringContaining('leveled up'));
        });

        test('does not announce a level-up if a concurrent write already leveled the user', async () => {
            getCachedGuildConfig.mockResolvedValue({ levelingEnabled: true });
            upsertWithRetry.mockResolvedValue({ lastXpAt: new Date(), level: 0, xp: 150 });
            LevelSchema.findOneAndUpdate.mockResolvedValue(null);
            const message = makeMessage();

            await messageCreate.execute(message);

            expect(message.channel.send).not.toHaveBeenCalled();
        });

        test('announces in the configured level-up channel when set', async () => {
            const announceChannel = { send: jest.fn().mockResolvedValue({}) };
            getCachedGuildConfig.mockResolvedValue({ levelingEnabled: true, levelUpChannelId: 'announce1' });
            upsertWithRetry.mockResolvedValue({ lastXpAt: new Date(), level: 0, xp: 150 });
            LevelSchema.findOneAndUpdate.mockResolvedValue({ level: 1, xp: 50 });
            const message = makeMessage();
            message.guild.channels.cache.get.mockReturnValue(announceChannel);

            await messageCreate.execute(message);

            expect(announceChannel.send).toHaveBeenCalled();
        });

        test('grants a mapped level role on level-up', async () => {
            const role = { id: 'role1' };
            getCachedGuildConfig.mockResolvedValue({ levelingEnabled: true, levelRoles: [{ level: 1, roleId: 'role1' }] });
            upsertWithRetry.mockResolvedValue({ lastXpAt: new Date(), level: 0, xp: 150 });
            LevelSchema.findOneAndUpdate.mockResolvedValue({ level: 1, xp: 50 });
            const message = makeMessage();
            message.guild.roles.cache.get.mockReturnValue(role);

            await messageCreate.execute(message);

            expect(message.member.roles.add).toHaveBeenCalledWith(role, expect.any(String));
        });

        test('continues without throwing when leveling logic errors out', async () => {
            getCachedGuildConfig.mockResolvedValue({ levelingEnabled: true });
            upsertWithRetry.mockRejectedValue(new Error('db down'));
            const message = makeMessage();

            await expect(messageCreate.execute(message)).resolves.not.toThrow();
        });
    });

    // The AFK collection used to be queried on every message, for the author and for every mention.
    // The in-memory set means those queries only happen for people who actually are AFK.
    describe('AFK cache', () => {
        test('skips the database entirely when nobody involved is AFK', async () => {
            mayBeAfk.mockReturnValue(false);
            const message = makeMessage({ mentions: { users: new Map([['user2', { tag: 'Two' }]]) } });

            await messageCreate.execute(message);

            expect(AfkSchema.findOne).not.toHaveBeenCalled();
        });

        test('drops the author from the cache when they come back', async () => {
            mayBeAfk.mockReturnValue(true);
            AfkSchema.findOne.mockResolvedValueOnce({ since: new Date(Date.now() - 60_000) });
            const message = makeMessage();

            await messageCreate.execute(message);

            expect(clearAfk).toHaveBeenCalledWith('g1', 'user1');
        });
    });
});
