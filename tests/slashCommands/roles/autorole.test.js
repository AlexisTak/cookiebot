jest.mock('../../../utils/guildConfig', () => ({
    updateGuildConfig: jest.fn(),
    getGuildConfig: jest.fn(),
}));

const { updateGuildConfig, getGuildConfig } = require('../../../utils/guildConfig');
const autorole = require('../../../slashCommands/roles/autorole');

function makeInteraction({ sub, role = null, members = [], cachedRole = undefined } = {}) {
    return {
        options: {
            getSubcommand: jest.fn().mockReturnValue(sub),
            getRole: jest.fn().mockReturnValue(role),
        },
        member: {
            id: 'mod1',
            guild: { id: 'g1', ownerId: 'owner1' },
            permissions: { has: () => false },
            roles: { highest: { position: 5 } },
        },
        guild: {
            id: 'g1',
            ownerId: 'owner1',
            members: {
                me: { roles: { highest: { position: 10 } } },
                fetch: jest.fn().mockResolvedValue(new Map(members.map(m => [m.id, m]))),
            },
            roles: { cache: { get: jest.fn().mockReturnValue(cachedRole) } },
        },
        deferReply: jest.fn().mockResolvedValue({}),
        editReply: jest.fn().mockResolvedValue({}),
    };
}

function makeMember({ id, bot = false, hasRole = false, addFails = false }) {
    return {
        id,
        user: { bot },
        roles: {
            cache: { has: jest.fn().mockReturnValue(hasRole) },
            add: jest.fn().mockImplementation(() => (addFails ? Promise.reject(new Error('missing permissions')) : Promise.resolve({}))),
        },
    };
}

describe('autorole command', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('set', () => {
        test('rejects a bot-managed role', async () => {
            const interaction = makeInteraction({ sub: 'set', role: { id: 'role1', managed: true, position: 1 } });

            await autorole.execute(interaction);

            expect(interaction.editReply).toHaveBeenCalledWith(
                expect.objectContaining({ content: expect.stringContaining('Un rôle géré par un bot') })
            );
            expect(updateGuildConfig).not.toHaveBeenCalled();
        });

        test('rejects the @everyone role', async () => {
            const interaction = makeInteraction({ sub: 'set', role: { id: 'g1', managed: false, position: 0 } });

            await autorole.execute(interaction);

            expect(interaction.editReply).toHaveBeenCalledWith(
                expect.objectContaining({ content: expect.stringContaining('rôle @everyone ne peut pas servir') })
            );
        });

        test("rejects a role at or above the bot's highest role", async () => {
            const interaction = makeInteraction({ sub: 'set', role: { id: 'role1', managed: false, position: 10 } });

            await autorole.execute(interaction);

            expect(interaction.editReply).toHaveBeenCalledWith(
                expect.objectContaining({ content: expect.stringContaining("égal ou supérieur à mon rôle le plus élevé") })
            );
        });

        test('saves the autorole when all checks pass', async () => {
            const role = { id: 'role1', managed: false, position: 1, toString: () => '@Member' };
            const interaction = makeInteraction({ sub: 'set', role });

            await autorole.execute(interaction);

            expect(updateGuildConfig).toHaveBeenCalledWith('g1', { autoroleId: 'role1' });
            expect(interaction.editReply).toHaveBeenCalledWith(
                expect.objectContaining({ content: expect.stringContaining('Autorôle défini sur') })
            );
        });
    });

    // Reconciling existing members used to run on every boot, refetching every member of every
    // guild. It is an explicit admin action now, so the bot comes up without hammering the API.
    describe('sync', () => {
        test('reports when no autorole is configured', async () => {
            const interaction = makeInteraction({ sub: 'sync' });
            getGuildConfig.mockResolvedValue({ autoroleId: null });

            await autorole.execute(interaction);

            expect(interaction.guild.members.fetch).not.toHaveBeenCalled();
            expect(interaction.editReply).toHaveBeenCalledWith(
                expect.objectContaining({ content: expect.stringContaining('Aucun autorôle défini') })
            );
        });

        test('reports when the configured role n\'existe plus', async () => {
            const interaction = makeInteraction({ sub: 'sync', cachedRole: undefined });
            getGuildConfig.mockResolvedValue({ autoroleId: 'gone-role' });

            await autorole.execute(interaction);

            expect(interaction.guild.members.fetch).not.toHaveBeenCalled();
            expect(interaction.editReply).toHaveBeenCalledWith(
                expect.objectContaining({ content: expect.stringContaining('n\'existe plus') })
            );
        });

        test('assigns the role to members missing it, skipping bots and members who already have it', async () => {
            const missing = makeMember({ id: 'u1' });
            const alreadyHas = makeMember({ id: 'u2', hasRole: true });
            const bot = makeMember({ id: 'u3', bot: true });
            const role = { id: 'role1', position: 1, toString: () => '@Member' };
            const interaction = makeInteraction({ sub: 'sync', members: [missing, alreadyHas, bot], cachedRole: role });
            getGuildConfig.mockResolvedValue({ autoroleId: 'role1' });

            await autorole.execute(interaction);

            expect(missing.roles.add).toHaveBeenCalledWith(role, expect.any(String));
            expect(alreadyHas.roles.add).not.toHaveBeenCalled();
            expect(bot.roles.add).not.toHaveBeenCalled();
            expect(interaction.editReply).toHaveBeenCalledWith(
                expect.objectContaining({ content: expect.stringContaining('1 member') })
            );
        });

        test('keeps going and counts failures when a member cannot be given the role', async () => {
            const ok = makeMember({ id: 'u1' });
            const fails = makeMember({ id: 'u2', addFails: true });
            const role = { id: 'role1', position: 1, toString: () => '@Member' };
            const interaction = makeInteraction({ sub: 'sync', members: [fails, ok], cachedRole: role });
            getGuildConfig.mockResolvedValue({ autoroleId: 'role1' });

            await autorole.execute(interaction);

            expect(ok.roles.add).toHaveBeenCalled();
            expect(interaction.editReply).toHaveBeenCalledWith(
                expect.objectContaining({ content: expect.stringContaining('1 failed') })
            );
        });
    });

    describe('remove', () => {
        test('disables the autorole', async () => {
            const interaction = makeInteraction({ sub: 'remove' });

            await autorole.execute(interaction);

            expect(updateGuildConfig).toHaveBeenCalledWith('g1', { autoroleId: null });
            expect(interaction.editReply).toHaveBeenCalledWith(
                expect.objectContaining({ content: 'L\'autorôle a été désactivé.' })
            );
        });
    });

    describe('view', () => {
        test('reports no autorole set', async () => {
            const interaction = makeInteraction({ sub: 'view' });
            getGuildConfig.mockResolvedValue({});

            await autorole.execute(interaction);

            expect(interaction.editReply).toHaveBeenCalledWith(
                expect.objectContaining({ content: expect.stringContaining('Aucun autorôle défini') })
            );
        });

        test('reports no autorole set when the configured role n\'existe plus', async () => {
            const interaction = makeInteraction({ sub: 'view' });
            getGuildConfig.mockResolvedValue({ autoroleId: 'gone1' });
            interaction.guild.roles.cache.get.mockReturnValue(undefined);

            await autorole.execute(interaction);

            expect(interaction.editReply).toHaveBeenCalledWith(
                expect.objectContaining({ content: expect.stringContaining('Aucun autorôle défini') })
            );
        });

        test('shows the current autorole when configured and existing', async () => {
            const interaction = makeInteraction({ sub: 'view' });
            getGuildConfig.mockResolvedValue({ autoroleId: 'role1' });
            interaction.guild.roles.cache.get.mockReturnValue({ id: 'role1', toString: () => '@Member' });

            await autorole.execute(interaction);

            expect(interaction.editReply).toHaveBeenCalledWith(
                expect.objectContaining({ content: expect.stringContaining('Current autorole:') })
            );
        });
    });

    test('set: refuses a role above the moderator running the command', async () => {
        const interaction = makeInteraction({ sub: 'set', role: { id: 'role1', managed: false, position: 7, toString: () => '@Staff' } });

        await autorole.execute(interaction);

        expect(interaction.editReply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('supérieur à ton rôle le plus élevé') })
        );
        expect(updateGuildConfig).not.toHaveBeenCalled();
    });
});
