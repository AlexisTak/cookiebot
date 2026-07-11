const { PermissionFlagsBits } = require('discord.js');
const { memberOutranks } = require('../../utils/roles');

function makeMember({ highest = 5, admin = false, owner = false, guildId = 'g1' } = {}) {
    return {
        id: owner ? 'owner1' : 'mod1',
        guild: { ownerId: 'owner1', id: guildId },
        permissions: { has: (perm) => admin && perm === PermissionFlagsBits.Administrator },
        roles: { highest: { position: highest } },
    };
}

// The bot can hand out any role below its own. Without this check, a moderator with Manage Guild —
// who cannot grant themselves roles directly, because that needs Manage Roles and Discord enforces
// hierarchy — could bind a role above their own to an autorole, a level-up or a reaction, and let
// the bot promote them.
describe('memberOutranks', () => {
    test('allows a role below the member', () => {
        expect(memberOutranks(makeMember({ highest: 5 }), { position: 3 })).toBe(true);
    });

    test('refuses a role above the member', () => {
        expect(memberOutranks(makeMember({ highest: 5 }), { position: 7 })).toBe(false);
    });

    test('refuses a role at the same height as the member', () => {
        expect(memberOutranks(makeMember({ highest: 5 }), { position: 5 })).toBe(false);
    });

    test('lets the guild owner assign anything', () => {
        expect(memberOutranks(makeMember({ owner: true, highest: 1 }), { position: 9 })).toBe(true);
    });

    test('lets an administrator assign anything', () => {
        expect(memberOutranks(makeMember({ admin: true, highest: 1 }), { position: 9 })).toBe(true);
    });
});
