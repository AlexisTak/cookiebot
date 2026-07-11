const { mayBeAfk, markAfk, clearAfk, hydrateAfk, resetAfkCache } = require('../../utils/afk');

describe('afk cache', () => {
    beforeEach(() => {
        resetAfkCache();
    });

    // Until clientReady has loaded the AFK rows, the cache knows nothing — it must not claim a user
    // is back, or a bot restart would silently drop everyone's AFK status.
    test('assumes anyone may be AFK before it is hydrated', () => {
        expect(mayBeAfk('g1', 'u1')).toBe(true);
    });

    test('once hydrated, only the loaded users may be AFK', () => {
        hydrateAfk([{ guildId: 'g1', userId: 'u1' }]);

        expect(mayBeAfk('g1', 'u1')).toBe(true);
        expect(mayBeAfk('g1', 'u2')).toBe(false);
    });

    test('scopes users to their guild', () => {
        hydrateAfk([{ guildId: 'g1', userId: 'u1' }]);

        expect(mayBeAfk('g2', 'u1')).toBe(false);
    });

    test('tracks a user going AFK', () => {
        hydrateAfk([]);
        markAfk('g1', 'u1');

        expect(mayBeAfk('g1', 'u1')).toBe(true);
    });

    test('stops tracking a user who came back', () => {
        hydrateAfk([{ guildId: 'g1', userId: 'u1' }]);
        clearAfk('g1', 'u1');

        expect(mayBeAfk('g1', 'u1')).toBe(false);
    });
});
