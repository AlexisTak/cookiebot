const stop = require('../../../slashCommands/music/stop');

function makeInteraction() {
    return { guild: { id: 'g1', members: { me: { voice: { channel: { id: 'vc1' } } } } }, member: { voice: { channel: { id: 'vc1' } } }, reply: jest.fn().mockResolvedValue({}) };
}

function makeClient(player) {
    return { lavalink: { getPlayer: jest.fn().mockReturnValue(player) } };
}

describe('stop command', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('rejects when nothing is playing', async () => {
        const interaction = makeInteraction();
        const client = makeClient(null);

        await stop.execute(interaction, client);

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: 'Aucune musique n\'est en cours de lecture.' })
        );
    });

    test('flags a manual stop, clears the queue, and destroys the player', async () => {
        const interaction = makeInteraction();
        const player = {
            setData: jest.fn(),
            stopPlaying: jest.fn().mockResolvedValue({}),
            destroy: jest.fn().mockResolvedValue({}),
        };
        const client = makeClient(player);

        await stop.execute(interaction, client);

        expect(player.setData).toHaveBeenCalledWith('manual_stop', true);
        expect(player.stopPlaying).toHaveBeenCalledWith(true, true);
        expect(player.destroy).toHaveBeenCalled();
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ embeds: expect.any(Array) })
        );
    });

    test('reports failure when stopping throws', async () => {
        const interaction = makeInteraction();
        const player = { setData: jest.fn(), stopPlaying: jest.fn().mockRejectedValue(new Error('fail')), destroy: jest.fn() };
        const client = makeClient(player);

        await expect(stop.execute(interaction, client)).resolves.not.toThrow();
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('Impossible d\'arrêter la lecture') })
        );
    });

    // Playback controls used to run for anyone in the guild — including someone who was not even
    // listening. They now require sitting in the voice channel the bot is playing in.
    test('refuses a member who is not in the voice channel', async () => {
        const interaction = makeInteraction();
        interaction.member.voice.channel = { id: 'other-vc' };

        await stop.execute(interaction, makeClient({ playing: true, paused: false, queue: { current: { info: { title: 't' } }, tracks: [] }, volume: 50 }));

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('same voice channel') })
        );
    });
});
