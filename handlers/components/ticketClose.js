const { MessageFlags } = require('discord.js');
const TicketSchema = require('../../models/TicketSchema');
const { getGuildConfig } = require('../../utils/guildConfig');
const { canCloseTicket } = require('../../utils/tickets');
const log = require('../../utils/log');
const logger = log.scope('ticket');

module.exports = {
    type: 'button',
    id: 'ticket_close_btn',

    async execute(interaction) {
        const ticket = await TicketSchema.findOne({ channelId: interaction.channel.id, status: 'open' });

        if (!ticket)
            return interaction.reply({ content: 'Ce ticket est déjà fermé.', flags: MessageFlags.Ephemeral });

        const config = await getGuildConfig(interaction.guild.id).catch(() => null);

        if (!canCloseTicket(interaction.member, interaction.user.id, ticket, config))
            return interaction.reply({ content: 'Tu n\'as pas la permission de fermer ce ticket.', flags: MessageFlags.Ephemeral });

        await interaction.reply({ content: `Ticket fermé par ${interaction.user}. Ce salon sera supprimé dans 5 secondes.` });

        await TicketSchema.findOneAndUpdate({ channelId: interaction.channel.id }, { status: 'closed' });

        setTimeout(() => {
            interaction.channel.delete().catch(err => logger.error('Failed to delete closed ticket channel:', err));
        }, 5000);
    },
};
