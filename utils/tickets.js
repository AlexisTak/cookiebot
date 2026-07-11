const { PermissionFlagsBits } = require('discord.js');

// A ticket can be closed by the member who opened it, by anyone holding the configured support role,
// or by a guild-wide moderator.
//
// The support role only gets ManageChannels through a permission overwrite on the ticket channel,
// and `member.permissions` is the guild-level bitfield — it does not see channel overwrites. So
// checking ManageChannels alone locked support staff out of the very tickets they handle, unless
// they happened to be moderators server-wide.
function canCloseTicket(member, userId, ticket, config) {
    if (ticket.userId === userId) return true;

    const supportRoleId = config?.ticketSupportRoleId;
    if (supportRoleId && member?.roles?.cache?.has(supportRoleId)) return true;

    return Boolean(member?.permissions?.has(PermissionFlagsBits.ManageChannels));
}

module.exports = { canCloseTicket };
