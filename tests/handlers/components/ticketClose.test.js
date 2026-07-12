jest.mock('../../../models/TicketSchema', () => ({ findOne: jest.fn(), findOneAndUpdate: jest.fn() }));
jest.mock('../../../utils/guildConfig', () => ({ getGuildConfig: jest.fn() }));

const { PermissionFlagsBits } = require('discord.js');
const TicketSchema = require('../../../models/TicketSchema');
const { getGuildConfig } = require('../../../utils/guildConfig');
const ticketClose = require('../../../handlers/components/ticketClose');

function makeInteraction({ userId = 'owner1', permissions = [], roles = [] } = {}) {
    return {
        user: { id: userId, toString: () => `<@${userId}>` },
        guild: { id: 'g1' },
        channel: { id: 'chan1', delete: jest.fn().mockResolvedValue({}) },
        member: {
            permissions: { has: (perm) => permissions.includes(perm) },
            roles: { cache: { has: (roleId) => roles.includes(roleId) } },
        },
        reply: jest.fn().mockResolvedValue({}),
    };
}

describe('ticket close button', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.useFakeTimers();
        TicketSchema.findOne.mockResolvedValue({ channelId: 'chan1', userId: 'owner1', status: 'open' });
        TicketSchema.findOneAndUpdate.mockResolvedValue({});
        getGuildConfig.mockResolvedValue({ ticketSupportRoleId: 'support1' });
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    test('lets the ticket owner close their own ticket', async () => {
        await ticketClose.execute(makeInteraction({ userId: 'owner1' }));

        expect(TicketSchema.findOneAndUpdate).toHaveBeenCalledWith({ channelId: 'chan1' }, { status: 'closed' });
    });

    // member.permissions is the guild-level bitfield: it does not see the ManageChannels the ticket
    // channel grants the support role through an overwrite. Checking it alone locked support staff
    // out of the very tickets they are meant to handle, unless they were guild-wide moderators.
    test('lets a member of the support role close the ticket', async () => {
        await ticketClose.execute(makeInteraction({ userId: 'helper1', roles: ['support1'] }));

        expect(TicketSchema.findOneAndUpdate).toHaveBeenCalledWith({ channelId: 'chan1' }, { status: 'closed' });
    });

    test('lets a guild-wide moderator close the ticket', async () => {
        await ticketClose.execute(
            makeInteraction({ userId: 'mod1', permissions: [PermissionFlagsBits.ManageChannels] })
        );

        expect(TicketSchema.findOneAndUpdate).toHaveBeenCalledWith({ channelId: 'chan1' }, { status: 'closed' });
    });

    test('refuses an unrelated member', async () => {
        const interaction = makeInteraction({ userId: 'stranger1' });

        await ticketClose.execute(interaction);

        expect(TicketSchema.findOneAndUpdate).not.toHaveBeenCalled();
        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('n\'as pas la permission') })
        );
    });

    test('reports an already-closed ticket', async () => {
        TicketSchema.findOne.mockResolvedValue(null);
        const interaction = makeInteraction();

        await ticketClose.execute(interaction);

        expect(interaction.reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: expect.stringContaining('est déjà fermé') })
        );
    });
});
