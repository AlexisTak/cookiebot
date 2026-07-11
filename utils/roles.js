const { PermissionFlagsBits } = require('discord.js');

// Whether `member` is allowed to put `role` in the bot's hands — as an autorole, a level reward or a
// reaction role. The bot happily assigns anything below its own top role, so without this check a
// moderator with Manage Guild could bind a role above their own and have the bot promote them.
// Discord itself would never let them: granting a role requires Manage Roles *and* outranking it.
//
// The guild owner and administrators already outrank everything, so they are not restricted.
function memberOutranks(member, role) {
    if (!member || !role) return false;
    if (member.id === member.guild?.ownerId) return true;
    if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;

    return member.roles.highest.position > role.position;
}

module.exports = { memberOutranks };
