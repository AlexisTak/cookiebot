const remove = require('../../../slashCommands/music/remove');

function makeInteraction({ position = 1 } = {}) {
    return {
        options: { getInteger: jest.fn().mockReturnValue(position) },
        guild: { id: 'g1', members: { me: { voice: { channel: { id: 'vc1' } } } } }, member: { voice: { channel: { id: 'vc1' } } },
        reply: jest.fn().mockResolvedValue({}),
    };
}

function makeClient(player) {
    return { lavalink: { getPlayer: jest.fn().mockReturnValue(player) } };
}

describe('remove command', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('rejects when nothing is playing', async () => {
        const interaction = makeInteraction();
        const client = makeClient(null);

        await remove.execute(interaction, client);

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: 'Aucune musique n\'est en cours de lecture.' })
        );
    });

    test('rejects a position beyond the queue length', async () => {
        const interaction = makeInteraction({ position: 5 });
        const player = { queue: { current: { info: { title: 'Now' } }, tracks: [{ info: { title: 'A' } }], remove: jest.fn() } };
        const client = makeClient(player);

        await remove.execute(interaction, client);

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining("n'existe pas") })
        );
        expect(player.queue.remove).not.toHaveBeenCalled();
    });

    test('removes the track at the given 1-indexed position', async () => {
        const interaction = makeInteraction({ position: 2 });
        const tracks = [{ info: { title: 'A' } }, { info: { title: 'B' } }];
        const player = { queue: { current: { info: { title: 'Now' } }, tracks, remove: jest.fn().mockResolvedValue({}) } };
        const client = makeClient(player);

        await remove.execute(interaction, client);

        expect(player.queue.remove).toHaveBeenCalledWith(1);
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ embeds: expect.any(Array) })
        );
    });

    test('reports failure when removal throws', async () => {
        const interaction = makeInteraction({ position: 1 });
        const player = { queue: { current: { info: {} }, tracks: [{ info: { title: 'A' } }], remove: jest.fn().mockRejectedValue(new Error('fail')) } };
        const client = makeClient(player);

        await expect(remove.execute(interaction, client)).resolves.not.toThrow();
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('Impossible de retirer cette piste') })
        );
    });

    // Playback controls used to run for anyone in the guild — including someone who was not even
    // listening. They now require sitting in the voice channel the bot is playing in.
    test('refuses a member who is not in the voice channel', async () => {
        const interaction = makeInteraction();
        interaction.member.voice.channel = { id: 'other-vc' };

        await remove.execute(interaction, makeClient({ playing: true, paused: false, queue: { current: { info: { title: 't' } }, tracks: [] }, volume: 50 }));

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('same voice channel') })
        );
    });
});
