jest.mock('../../models/GuildSchema', () => ({
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
}));

const GuildSchema = require('../../models/GuildSchema');
const {
    getCachedGuildConfig,
    updateGuildConfig,
    invalidateGuildConfig,
    clearGuildConfigCache,
    GUILD_CONFIG_CACHE_MS,
} = require('../../utils/guildConfig');

// getCachedGuildConfig hands the same object to every caller, so it must be a plain copy —
// a live mongoose document would let one caller's mutation leak into every other read.
function mockConfigDoc(fields) {
    return { ...fields, toObject: () => ({ ...fields }) };
}

describe('getCachedGuildConfig', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.clearAllMocks();
        clearGuildConfigCache();
        GuildSchema.findOneAndUpdate.mockResolvedValue(mockConfigDoc({ guildId: '1', levelingEnabled: true }));
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    test('hits the database once for repeated reads within the cache window', async () => {
        const first = await getCachedGuildConfig('1');
        const second = await getCachedGuildConfig('1');

        expect(GuildSchema.findOneAndUpdate).toHaveBeenCalledTimes(1);
        expect(first.levelingEnabled).toBe(true);
        expect(second.levelingEnabled).toBe(true);
    });

    test('returns a plain object, not the mongoose document', async () => {
        const config = await getCachedGuildConfig('1');

        expect(config.toObject).toBeUndefined();
    });

    test('refetches once the cache window has elapsed', async () => {
        await getCachedGuildConfig('1');
        jest.advanceTimersByTime(GUILD_CONFIG_CACHE_MS + 1);
        await getCachedGuildConfig('1');

        expect(GuildSchema.findOneAndUpdate).toHaveBeenCalledTimes(2);
    });

    test('serves the freshly written config after updateGuildConfig', async () => {
        await getCachedGuildConfig('1');

        GuildSchema.findOneAndUpdate.mockResolvedValue(mockConfigDoc({ guildId: '1', levelingEnabled: false }));
        await updateGuildConfig('1', { levelingEnabled: false });

        const config = await getCachedGuildConfig('1');
        expect(config.levelingEnabled).toBe(false);
    });

    test('invalidating one guild leaves other guilds cached', async () => {
        await getCachedGuildConfig('1');
        await getCachedGuildConfig('2');
        jest.clearAllMocks();

        invalidateGuildConfig('1');
        await getCachedGuildConfig('1');
        await getCachedGuildConfig('2');

        expect(GuildSchema.findOneAndUpdate).toHaveBeenCalledTimes(1);
    });
});
