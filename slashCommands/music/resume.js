const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const log = require('../../utils/log');
const { voiceBlocker } = require('../../utils/music');
const logger = log.scope('resume');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('resume')
        .setDescription('Resume the paused track.')
        .setDescriptionLocalizations({ fr: 'Reprend la piste mise en pause.' }),

    async execute(interaction, client) {
        const blocker = voiceBlocker(interaction);
        if (blocker) {
            return interaction.reply({ content: blocker, flags: MessageFlags.Ephemeral });
        }

        const player = client.lavalink.getPlayer(interaction.guild.id);

        if (!player) {
            return interaction.reply({ content: 'Aucune musique n\'est en cours de lecture.', flags: MessageFlags.Ephemeral });
        }

        if (!player.paused) {
            return interaction.reply({ content: '▶️ La lecture n\'est pas en pause.', flags: MessageFlags.Ephemeral });
        }

        try {
            await player.resume();

            const embed = new EmbedBuilder()
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setDescription('▶️ Resumed.');

            await interaction.reply({ embeds: [embed] });
        } catch (error) {
            logger.error('Lavalink error:', error);
            await interaction.reply({ content: 'Impossible de reprendre la lecture. Réessaie.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
    },
};