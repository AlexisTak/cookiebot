jest.mock('../../utils/guildConfig', () => ({ getGuildConfig: jest.fn() }));
jest.mock('../../models/StarboardSchema', () => ({ findOne: jest.fn(), create: jest.fn() }));

const { getGuildConfig } = require('../../utils/guildConfig');
const StarboardSchema = require('../../models/StarboardSchema');
const { handleStarReaction } = require('../../utils/starboard');

function makeReaction({ emoji, count, starboardChannel }) {
    const emojiKey = emoji.id ?? emoji.name;

    return {
        partial: false,
        emoji,
        message: {
            partial: false,
            id: 'msg1',
            content: 'a starred message',
            createdAt: new Date(),
            author: { bot: false, tag: 'User#0001', displayAvatarURL: () => 'https://example.com/a.png' },
            attachments: { find: () => null },
            channel: { id: 'chan1', nsfw: false },
            reactions: { cache: { get: (key) => (key === emojiKey ? { count } : undefined) } },
            guild: {
                id: 'g1',
                channels: { cache: { get: () => starboardChannel } },
            },
        },
    };
}

function makeStarboardChannel() {
    return {
        isTextBased: () => true,
        send: jest.fn().mockResolvedValue({ id: 'posted1' }),
        messages: { fetch: jest.fn().mockResolvedValue(null) },
    };
}

describe('handleStarReaction', () => {
    let starboardChannel;

    beforeEach(() => {
        jest.clearAllMocks();
        starboardChannel = makeStarboardChannel();
        StarboardSchema.findOne.mockResolvedValue(null);
        StarboardSchema.create.mockResolvedValue({});
    });

    test('posts a message that reached the threshold with the unicode star', async () => {
        getGuildConfig.mockResolvedValue({
            starboardEnabled: true, starboardChannelId: 'star1', starboardEmoji: '⭐', starboardThreshold: 3,
        });

        await handleStarReaction(makeReaction({ emoji: { id: null, name: '⭐' }, count: 3, starboardChannel }));

        expect(starboardChannel.send).toHaveBeenCalled();
    });

    test('ignores a message below the threshold', async () => {
        getGuildConfig.mockResolvedValue({
            starboardEnabled: true, starboardChannelId: 'star1', starboardEmoji: '⭐', starboardThreshold: 3,
        });

        await handleStarReaction(makeReaction({ emoji: { id: null, name: '⭐' }, count: 2, starboardChannel }));

        expect(starboardChannel.send).not.toHaveBeenCalled();
    });

    // A custom emoji arrives on the reaction as its id, while /starboard emoji stores whatever the
    // admin typed — normally the full `<:name:id>` mention. Comparing the two raw never matched, so
    // a starboard configured with a custom emoji silently never fired.
    describe('custom emoji', () => {
        test('matches when the config holds the full <:name:id> mention', async () => {
            getGuildConfig.mockResolvedValue({
                starboardEnabled: true, starboardChannelId: 'star1', starboardEmoji: '<:pepe:12345>', starboardThreshold: 2,
            });

            await handleStarReaction(makeReaction({ emoji: { id: '12345', name: 'pepe' }, count: 2, starboardChannel }));

            expect(starboardChannel.send).toHaveBeenCalled();
        });

        test('matches an animated emoji mention', async () => {
            getGuildConfig.mockResolvedValue({
                starboardEnabled: true, starboardChannelId: 'star1', starboardEmoji: '<a:dance:98765>', starboardThreshold: 2,
            });

            await handleStarReaction(makeReaction({ emoji: { id: '98765', name: 'dance' }, count: 2, starboardChannel }));

            expect(starboardChannel.send).toHaveBeenCalled();
        });

        test('matches when the admin typed the emoji name alone', async () => {
            getGuildConfig.mockResolvedValue({
                starboardEnabled: true, starboardChannelId: 'star1', starboardEmoji: 'pepe', starboardThreshold: 2,
            });

            await handleStarReaction(makeReaction({ emoji: { id: '12345', name: 'pepe' }, count: 2, starboardChannel }));

            expect(starboardChannel.send).toHaveBeenCalled();
        });

        test('ignores a different custom emoji', async () => {
            getGuildConfig.mockResolvedValue({
                starboardEnabled: true, starboardChannelId: 'star1', starboardEmoji: '<:pepe:12345>', starboardThreshold: 2,
            });

            await handleStarReaction(makeReaction({ emoji: { id: '99999', name: 'other' }, count: 5, starboardChannel }));

            expect(starboardChannel.send).not.toHaveBeenCalled();
        });
    });
});
