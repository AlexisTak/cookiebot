jest.mock('../../../models/AfkSchema', () => ({
    findOne: jest.fn(),
    deleteOne: jest.fn(),
    create: jest.fn(),
}));

jest.mock('../../../utils/afk', () => ({ markAfk: jest.fn(), clearAfk: jest.fn() }));

const AfkSchema = require('../../../models/AfkSchema');
const { markAfk, clearAfk } = require('../../../utils/afk');
const afk = require('../../../slashCommands/utility/afk');

function makeInteraction({ reason = null } = {}) {
    return {
        options: { getString: jest.fn().mockReturnValue(reason) },
        user: { id: 'user1', toString: () => '<@user1>' },
        guild: { id: 'g1' },
        replied: false,
        deferred: false,
        deferReply: jest.fn().mockResolvedValue({}),
        reply: jest.fn().mockResolvedValue({}),
        editReply: jest.fn().mockResolvedValue({}),
    };
}

describe('afk command', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('removes AFK status when already AFK', async () => {
        const interaction = makeInteraction();
        AfkSchema.findOne.mockResolvedValue({ userId: 'user1', guildId: 'g1' });

        await afk.execute(interaction);

        expect(AfkSchema.deleteOne).toHaveBeenCalledWith({ userId: 'user1', guildId: 'g1' });
        expect(interaction.editReply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('Bon retour') })
        );
    });

    test('sets AFK status with a default reason when none given', async () => {
        const interaction = makeInteraction({ reason: null });
        AfkSchema.findOne.mockResolvedValue(null);

        await afk.execute(interaction);

        expect(AfkSchema.create).toHaveBeenCalledWith(
            expect.objectContaining({ userId: 'user1', guildId: 'g1', reason: 'Aucune raison fournie' })
        );
        expect(interaction.editReply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('Tu es désormais AFK') })
        );
    });

    test('sets AFK status with the given reason', async () => {
        const interaction = makeInteraction({ reason: 'lunch' });
        AfkSchema.findOne.mockResolvedValue(null);

        await afk.execute(interaction);

        expect(AfkSchema.create).toHaveBeenCalledWith(
            expect.objectContaining({ reason: 'lunch' })
        );
    });

    test('replies with a generic error when the database lookup fails', async () => {
        const interaction = makeInteraction();
        AfkSchema.findOne.mockRejectedValue(new Error('db down'));

        await expect(afk.execute(interaction)).resolves.not.toThrow();
        expect(interaction.editReply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('Une erreur est survenue') })
        );
    });

    test('defers first, so every answer goes through editReply and never reply', async () => {
        const interaction = makeInteraction();
        AfkSchema.findOne.mockRejectedValue(new Error('db down'));

        await afk.execute(interaction);

        expect(interaction.deferReply).toHaveBeenCalled();
        expect(interaction.editReply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('Une erreur est survenue') })
        );
        expect(interaction.reply).not.toHaveBeenCalled();
    });

    // messageCreate trusts the in-memory AFK set to decide whether to query Mongo at all, so both
    // branches of /afk have to keep it in step with the collection.
    test('adds the user to the AFK cache when going AFK', async () => {
        AfkSchema.findOne.mockResolvedValue(null);
        AfkSchema.create.mockResolvedValue({});

        await afk.execute(makeInteraction({ reason: 'lunch' }));

        expect(markAfk).toHaveBeenCalledWith('g1', 'user1');
    });

    test('removes the user from the AFK cache when clearing their status', async () => {
        AfkSchema.findOne.mockResolvedValue({ reason: 'lunch' });
        AfkSchema.deleteOne.mockResolvedValue({ deletedCount: 1 });

        await afk.execute(makeInteraction());

        expect(clearAfk).toHaveBeenCalledWith('g1', 'user1');
    });
});
