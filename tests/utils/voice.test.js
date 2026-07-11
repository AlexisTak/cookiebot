const { voiceBlocker } = require('../../utils/music');

function makeInteraction({ userChannelId = null, botChannelId = null } = {}) {
    return {
        member: { voice: { channel: userChannelId ? { id: userChannelId } : null } },
        guild: {
            members: { me: { voice: { channel: botChannelId ? { id: botChannelId } : null } } },
        },
    };
}

// Playback controls used to run for anyone in the guild: a user who was not even in the voice
// channel could skip or stop what everyone else was listening to.
describe('voiceBlocker', () => {
    test('blocks a member who is not in a voice channel', () => {
        const blocker = voiceBlocker(makeInteraction({ botChannelId: 'vc1' }));

        expect(blocker).toMatch(/voice channel/i);
    });

    test('blocks a member sitting in a different voice channel from the bot', () => {
        const blocker = voiceBlocker(makeInteraction({ userChannelId: 'vc2', botChannelId: 'vc1' }));

        expect(blocker).toMatch(/same voice channel/i);
    });

    test('allows a member in the same voice channel as the bot', () => {
        const blocker = voiceBlocker(makeInteraction({ userChannelId: 'vc1', botChannelId: 'vc1' }));

        expect(blocker).toBeNull();
    });

    // The bot is idle: any member in a voice channel may act (this is how /play starts a session).
    test('allows a member in a voice channel when the bot is not connected', () => {
        const blocker = voiceBlocker(makeInteraction({ userChannelId: 'vc2' }));

        expect(blocker).toBeNull();
    });
});
