const resume = require('../../../slashCommands/music/resume');

function makeInteraction() {
    return { guild: { id: 'g1', members: { me: { voice: { channel: { id: 'vc1' } } } } }, member: { voice: { channel: { id: 'vc1' } } }, reply: jest.fn().mockResolvedValue({}) };
}

function makeClient(player) {
    return { lavalink: { getPlayer: jest.fn().mockReturnValue(player) } };
}

describe('resume command', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('rejects when nothing is playing', async () => {
        const interaction = makeInteraction();
        const client = makeClient(null);

        await resume.execute(interaction, client);

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: 'Aucune musique n\'est en cours de lecture.' })
        );
    });

    test('rejects when the player is n\'est pas en pause', async () => {
        const interaction = makeInteraction();
        const client = makeClient({ paused: false });

        await resume.execute(interaction, client);

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('n\'est pas en pause') })
        );
    });

    test('resumes playback', async () => {
        const interaction = makeInteraction();
        const player = { paused: true, resume: jest.fn().mockResolvedValue({}) };
        const client = makeClient(player);

        await resume.execute(interaction, client);

        expect(player.resume).toHaveBeenCalled();
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ embeds: expect.any(Array) })
        );
    });

    test('reports failure when resuming throws', async () => {
        const interaction = makeInteraction();
        const player = { paused: true, resume: jest.fn().mockRejectedValue(new Error('fail')) };
        const client = makeClient(player);

        await expect(resume.execute(interaction, client)).resolves.not.toThrow();
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('Impossible de reprendre la lecture') })
        );
    });

    // Playback controls used to run for anyone in the guild — including someone who was not even
    // listening. They now require sitting in the voice channel the bot is playing in.
    test('refuses a member who is not in the voice channel', async () => {
        const interaction = makeInteraction();
        interaction.member.voice.channel = { id: 'other-vc' };

        await resume.execute(interaction, makeClient({ playing: true, paused: false, queue: { current: { info: { title: 't' } }, tracks: [] }, volume: 50 }));

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('same voice channel') })
        );
    });
});
