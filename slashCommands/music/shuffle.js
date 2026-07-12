const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const log = require('../../utils/log');
const { voiceBlocker } = require('../../utils/music');
const logger = log.scope('shuffle');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('shuffle')
        .setDescription('Shuffle the upcoming tracks in the queue.')
        .setDescriptionLocalizations({ fr: 'Mélange les pistes à venir dans la file d\'attente.' }),

    async execute(interaction, client) {
        const blocker = voiceBlocker(interaction);
        if (blocker) {
            return interaction.reply({ content: blocker, flags: MessageFlags.Ephemeral });
        }

        const player = client.lavalink.getPlayer(interaction.guild.id);

        if (!player || !player.queue.current) {
            return interaction.reply({ content: 'Aucune musique n\'est en cours de lecture.', flags: MessageFlags.Ephemeral });
        }

        if (player.queue.tracks.length < 2) {
            return interaction.reply({ content: 'Pas assez de pistes dans la file d\'attente pour mélanger.', flags: MessageFlags.Ephemeral });
        }

        try {
            const count = await player.queue.shuffle();

            const embed = new EmbedBuilder()
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setDescription(`🔀 **${count}** piste(s) mélangée(s) dans la file d'attente.`);

            await interaction.reply({ embeds: [embed] });
        } catch (error) {
            logger.error('Lavalink error:', error);
            await interaction.reply({ content: 'Impossible de mélanger la file d\'attente. Réessaie.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
    },
};
