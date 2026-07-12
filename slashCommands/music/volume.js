const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const log = require('../../utils/log');
const { voiceBlocker } = require('../../utils/music');
const logger = log.scope('volume');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('volume')
        .setDescription('Set or check the playback volume.')
        .setDescriptionLocalizations({ fr: 'Règle ou consulte le volume de lecture.' })
        .addIntegerOption(option =>
            option.setName('level')
                .setDescription('Volume level (1–100)')
                .setDescriptionLocalizations({ fr: 'Niveau de volume (1–100)' })
                .setMinValue(1)
                .setMaxValue(100)
        ),

    async execute(interaction, client) {
        const blocker = voiceBlocker(interaction);
        if (blocker) {
            return interaction.reply({ content: blocker, flags: MessageFlags.Ephemeral });
        }

        const player = client.lavalink.getPlayer(interaction.guild.id);

        if (!player) {
            return interaction.reply({ content: 'Aucune musique n\'est en cours de lecture.', flags: MessageFlags.Ephemeral });
        }

        const level = interaction.options.getInteger('level');

        if (level === null) {
            return interaction.reply({ content: `🔊 Volume actuel : **${player.volume} %**` });
        }

        try {
            await player.setVolume(level);

            const embed = new EmbedBuilder()
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setDescription(`🔊 Volume réglé sur **${level} %**`);

            await interaction.reply({ embeds: [embed] });
        } catch (error) {
            logger.error('Lavalink error:', error);
            await interaction.reply({ content: 'Impossible de régler le volume. Réessaie.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
    },
};