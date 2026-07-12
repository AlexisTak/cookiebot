const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const log = require('../../utils/log');
const { voiceBlocker } = require('../../utils/music');
const logger = log.scope('remove');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('remove')
        .setDescription('Remove a track from the queue.')
        .setDescriptionLocalizations({ fr: 'Retire une piste de la file d\'attente.' })
        .addIntegerOption(option =>
            option.setName('position')
                .setDescription('Queue position to remove')
                .setDescriptionLocalizations({ fr: 'Position à retirer de la file d\'attente' })
                .setMinValue(1)
                .setRequired(true)
        ),

    async execute(interaction, client) {
        const blocker = voiceBlocker(interaction);
        if (blocker) {
            return interaction.reply({ content: blocker, flags: MessageFlags.Ephemeral });
        }

        const player = client.lavalink.getPlayer(interaction.guild.id);

        if (!player || !player.queue.current) {
            return interaction.reply({ content: 'Aucune musique n\'est en cours de lecture.', flags: MessageFlags.Ephemeral });
        }

        const position = interaction.options.getInteger('position');

        if (position > player.queue.tracks.length) {
            return interaction.reply({
                content: `La position ${position} n'existe pas. La file contient ${player.queue.tracks.length} piste(s).`,
                flags: MessageFlags.Ephemeral,
            });
        }

        const index = position - 1;
        const removed = player.queue.tracks[index];

        try {
            await player.queue.remove(index);

            const embed = new EmbedBuilder()
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setDescription(`🗑️ **${removed.info.title}** retirée de la file d'attente.`);

            await interaction.reply({ embeds: [embed] });
        } catch (error) {
            logger.error('Lavalink error:', error);
            await interaction.reply({ content: 'Impossible de retirer cette piste. Réessaie.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
    },
};
