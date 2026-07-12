const { EmbedBuilder, MessageFlags } = require('discord.js');
const GiveawaySchema = require('../../models/GiveawaySchema');
const log = require('../../utils/log');
const logger = log.scope('giveaway');

module.exports = {
    type: 'button',
    id: 'giveaway_enter',

    async execute(interaction) {
        const giveaway = await GiveawaySchema.findOne({ messageId: interaction.message.id, ended: false });

        if (!giveaway)
            return interaction.reply({ content: 'Ce giveaway est déjà terminé.', flags: MessageFlags.Ephemeral });

        if (giveaway.requireRoleId) {
            const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
            if (!member || !member.roles.cache.has(giveaway.requireRoleId)) {
                return interaction.reply({ content: `Tu as besoin du rôle <@&${giveaway.requireRoleId}> pour participer à ce giveaway.`, flags: MessageFlags.Ephemeral });
            }
        }

        const userId = interaction.user.id;
        const already = giveaway.entrants.includes(userId);

        const op = already
            ? { $pull: { entrants: userId } }
            : { $addToSet: { entrants: userId } };

        const updated = await GiveawaySchema.findOneAndUpdate(
            { messageId: interaction.message.id, ended: false },
            op,
            { new: true },
        );

        if (!updated) {
            return interaction.reply({ content: 'Ce giveaway est déjà terminé.', flags: MessageFlags.Ephemeral });
        }

        await interaction.reply({
            content: already
                ? 'Tu ne participes plus à ce giveaway.'
                : 'Tu participes au giveaway ! Clique à nouveau pour te retirer.',
            flags: MessageFlags.Ephemeral,
        });

        // Index 3 is the Participations field — see giveawayEmbed in slashCommands/utility/giveaway.js.
        const currentEmbed = interaction.message.embeds[0];
        const updatedEmbed = EmbedBuilder.from(currentEmbed).spliceFields(3, 1, { name: 'Participations', value: `${updated.entrants.length}`, inline: true });
        await interaction.message.edit({ embeds: [updatedEmbed] })
            .catch(err => logger.error('Failed to update entry count on giveaway embed:', err));
    },
};
