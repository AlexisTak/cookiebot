const shuffle = require('../../../slashCommands/music/shuffle');

function makeInteraction() {
    return { guild: { id: 'g1', members: { me: { voice: { channel: { id: 'vc1' } } } } }, member: { voice: { channel: { id: 'vc1' } } }, reply: jest.fn().mockResolvedValue({}) };
}

function makeClient(player) {
    return { lavalink: { getPlayer: jest.fn().mockReturnValue(player) } };
}

describe('shuffle command', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('rejects when nothing is playing', async () => {
        const interaction = makeInteraction();
        const client = makeClient(null);

        await shuffle.execute(interaction, client);

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: 'Aucune musique n\'est en cours de lecture.' })
        );
    });

    test('rejects when fewer than 2 tracks are queued', async () => {
        const interaction = makeInteraction();
        const player = { queue: { current: { info: {} }, tracks: [{ info: {} }] } };
        const client = makeClient(player);

        await shuffle.execute(interaction, client);

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('Pas assez de pistes') })
        );
    });

    test('shuffles the queue and reports the count', async () => {
        const interaction = makeInteraction();
        const player = { queue: { current: { info: {} }, tracks: [{ info: {} }, { info: {} }], shuffle: jest.fn().mockResolvedValue(2) } };
        const client = makeClient(player);

        await shuffle.execute(interaction, client);

        expect(player.queue.shuffle).toHaveBeenCalled();
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ embeds: expect.any(Array) })
        );
    });

    test('reports failure when shuffling throws', async () => {
        const interaction = makeInteraction();
        const player = { queue: { current: { info: {} }, tracks: [{ info: {} }, { info: {} }], shuffle: jest.fn().mockRejectedValue(new Error('fail')) } };
        const client = makeClient(player);

        await expect(shuffle.execute(interaction, client)).resolves.not.toThrow();
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('Impossible de mélanger la file d\'attente') })
        );
    });

    // Playback controls used to run for anyone in the guild — including someone who was not even
    // listening. They now require sitting in the voice channel the bot is playing in.
    test('refuses a member who is not in the voice channel', async () => {
        const interaction = makeInteraction();
        interaction.member.voice.channel = { id: 'other-vc' };

        await shuffle.execute(interaction, makeClient({ playing: true, paused: false, queue: { current: { info: { title: 't' } }, tracks: [] }, volume: 50 }));

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('same voice channel') })
        );
    });
});
