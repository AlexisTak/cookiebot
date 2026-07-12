const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const log = require('../../utils/log');
const { voiceBlocker } = require('../../utils/music');
const logger = log.scope('skipto');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('skipto')
        .setDescription('Skip to a specific position in the queue.')
        .setDescriptionLocalizations({ fr: 'Passe directement à une position précise de la file d\'attente.' })
        .addIntegerOption(option =>
            option.setName('position')
                .setDescription('Queue position to skip to')
                .setDescriptionLocalizations({ fr: 'Position de la file d\'attente à atteindre' })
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

        const target = player.queue.tracks[position - 1];

        try {
            await player.skip(position);

            const embed = new EmbedBuilder()
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setDescription(`⏭️ Passage à **${target.info.title}**.`);

            await interaction.reply({ embeds: [embed] });
        } catch (error) {
            logger.error('Lavalink error:', error);
            await interaction.reply({ content: 'Impossible d\'atteindre cette position. Réessaie.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
    },
};
