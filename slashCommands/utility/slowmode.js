const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const log = require('../../utils/log');
const logger = log.scope('slowmode');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('slowmode')
        .setDescription('Set the slowmode delay for the current channel. Use 0 to disable.')
        .setDescriptionLocalizations({ fr: 'Définit le délai du mode lent pour le salon actuel. Utilise 0 pour le désactiver.' })
        .addIntegerOption(option =>
            option.setName('seconds')
                .setDescription('Slowmode delay in seconds (0 to disable, max 21600)')
                .setDescriptionLocalizations({ fr: 'Délai du mode lent en secondes (0 pour désactiver, max 21600)' })
                .setRequired(true)
                .setMinValue(0)
                .setMaxValue(21600))
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),

    permissions: PermissionFlagsBits.ManageChannels,

    async execute(interaction) {
        const seconds = interaction.options.getInteger('seconds');

        try {
            await interaction.channel.setRateLimitPerUser(seconds);

            if (seconds === 0) {
                await interaction.reply('Slowmode has been **disabled** for this channel.');
            } else {
                const minutes = Math.floor(seconds / 60);
                const remainingSeconds = seconds % 60;
                const parts = [];
                if (minutes > 0) parts.push(`${minutes} minute${minutes !== 1 ? 's' : ''}`);
                if (remainingSeconds > 0) parts.push(`${remainingSeconds} second${remainingSeconds !== 1 ? 's' : ''}`);
                await interaction.reply(`Slowmode set to **${parts.join(' ')}** for this channel.`);
            }
        } catch (error) {
            logger.error('Error:', error);
            await interaction.reply({
                content: 'Impossible d\'activer le mode lent. Vérifie que j\'ai la permission **Gérer les salons**.',
                flags: MessageFlags.Ephemeral,
            });
        }
    },
};