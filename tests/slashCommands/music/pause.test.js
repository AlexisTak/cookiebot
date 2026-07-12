const pause = require('../../../slashCommands/music/pause');

function makeInteraction() {
    return { guild: { id: 'g1', members: { me: { voice: { channel: { id: 'vc1' } } } } }, member: { voice: { channel: { id: 'vc1' } } }, reply: jest.fn().mockResolvedValue({}) };
}

function makeClient(player) {
    return { lavalink: { getPlayer: jest.fn().mockReturnValue(player) } };
}

describe('pause command', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('rejects when nothing is playing', async () => {
        const interaction = makeInteraction();
        const client = makeClient(null);

        await pause.execute(interaction, client);

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: 'Aucune musique n\'est en cours de lecture.' })
        );
    });

    test('rejects when the player exists but is not playing', async () => {
        const interaction = makeInteraction();
        const client = makeClient({ playing: false });

        await pause.execute(interaction, client);

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: 'Aucune musique n\'est en cours de lecture.' })
        );
    });

    test('rejects when déjà en pause', async () => {
        const interaction = makeInteraction();
        const client = makeClient({ playing: true, paused: true });

        await pause.execute(interaction, client);

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('déjà en pause') })
        );
    });

    test('pauses the player', async () => {
        const interaction = makeInteraction();
        const player = { playing: true, paused: false, pause: jest.fn().mockResolvedValue({}) };
        const client = makeClient(player);

        await pause.execute(interaction, client);

        expect(player.pause).toHaveBeenCalled();
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ embeds: expect.any(Array) })
        );
    });

    test('reports failure when pausing throws', async () => {
        const interaction = makeInteraction();
        const player = { playing: true, paused: false, pause: jest.fn().mockRejectedValue(new Error('fail')) };
        const client = makeClient(player);

        await expect(pause.execute(interaction, client)).resolves.not.toThrow();
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('Impossible de mettre en pause') })
        );
    });

    // Playback controls used to run for anyone in the guild — including someone who was not even
    // listening. They now require sitting in the voice channel the bot is playing in.
    test('refuses a member who is not in the voice channel', async () => {
        const interaction = makeInteraction();
        interaction.member.voice.channel = { id: 'other-vc' };

        await pause.execute(interaction, makeClient({ playing: true, paused: false, queue: { current: { info: { title: 't' } }, tracks: [] }, volume: 50 }));

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('same voice channel') })
        );
    });
});
