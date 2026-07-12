const loop = require('../../../slashCommands/music/loop');

function makeInteraction({ mode = 'track' } = {}) {
    return {
        options: { getString: jest.fn().mockReturnValue(mode) },
        guild: { id: 'g1', members: { me: { voice: { channel: { id: 'vc1' } } } } }, member: { voice: { channel: { id: 'vc1' } } },
        reply: jest.fn().mockResolvedValue({}),
    };
}

function makeClient(player) {
    return { lavalink: { getPlayer: jest.fn().mockReturnValue(player) } };
}

describe('loop command', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('rejects when nothing is playing', async () => {
        const interaction = makeInteraction();
        const client = makeClient(null);

        await loop.execute(interaction, client);

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: 'Aucune musique n\'est en cours de lecture.' })
        );
    });

    test.each(['off', 'track', 'queue'])('sets loop mode to %s', async (mode) => {
        const interaction = makeInteraction({ mode });
        const player = { setRepeatMode: jest.fn().mockResolvedValue({}) };
        const client = makeClient(player);

        await loop.execute(interaction, client);

        expect(player.setRepeatMode).toHaveBeenCalledWith(mode);
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ embeds: expect.any(Array) })
        );
    });

    test('reports failure when setting loop mode throws', async () => {
        const interaction = makeInteraction();
        const player = { setRepeatMode: jest.fn().mockRejectedValue(new Error('fail')) };
        const client = makeClient(player);

        await expect(loop.execute(interaction, client)).resolves.not.toThrow();
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('Impossible de définir le mode de répétition') })
        );
    });

    // Playback controls used to run for anyone in the guild — including someone who was not even
    // listening. They now require sitting in the voice channel the bot is playing in.
    test('refuses a member who is not in the voice channel', async () => {
        const interaction = makeInteraction();
        interaction.member.voice.channel = { id: 'other-vc' };

        await loop.execute(interaction, makeClient({ playing: true, paused: false, queue: { current: { info: { title: 't' } }, tracks: [] }, volume: 50 }));

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('same voice channel') })
        );
    });
});
