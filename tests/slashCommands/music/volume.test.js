const volume = require('../../../slashCommands/music/volume');

function makeInteraction({ level = null } = {}) {
    return {
        options: { getInteger: jest.fn().mockReturnValue(level) },
        guild: { id: 'g1', members: { me: { voice: { channel: { id: 'vc1' } } } } }, member: { voice: { channel: { id: 'vc1' } } },
        reply: jest.fn().mockResolvedValue({}),
    };
}

function makeClient(player) {
    return { lavalink: { getPlayer: jest.fn().mockReturnValue(player) } };
}

describe('volume command', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('rejects when nothing is playing', async () => {
        const interaction = makeInteraction();
        const client = makeClient(null);

        await volume.execute(interaction, client);

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: 'Aucune musique n\'est en cours de lecture.' })
        );
    });

    test('reports the current volume when no level is given', async () => {
        const interaction = makeInteraction({ level: null });
        const client = makeClient({ volume: 75 });

        await volume.execute(interaction, client);

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('75 %') })
        );
    });

    test('sets the volume when a level is given', async () => {
        const interaction = makeInteraction({ level: 50 });
        const player = { volume: 100, setVolume: jest.fn().mockResolvedValue({}) };
        const client = makeClient(player);

        await volume.execute(interaction, client);

        expect(player.setVolume).toHaveBeenCalledWith(50);
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ embeds: expect.any(Array) })
        );
    });

    test('reports failure when setting volume throws', async () => {
        const interaction = makeInteraction({ level: 50 });
        const player = { volume: 100, setVolume: jest.fn().mockRejectedValue(new Error('fail')) };
        const client = makeClient(player);

        await expect(volume.execute(interaction, client)).resolves.not.toThrow();
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('Impossible de régler le volume') })
        );
    });

    // Playback controls used to run for anyone in the guild — including someone who was not even
    // listening. They now require sitting in the voice channel the bot is playing in.
    test('refuses a member who is not in the voice channel', async () => {
        const interaction = makeInteraction();
        interaction.member.voice.channel = { id: 'other-vc' };

        await volume.execute(interaction, makeClient({ playing: true, paused: false, queue: { current: { info: { title: 't' } }, tracks: [] }, volume: 50 }));

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('same voice channel') })
        );
    });
});
