const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const log = require('../../utils/log');
const { voiceBlocker } = require('../../utils/music');
const logger = log.scope('loop');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('loop')
        .setDescription('Set the loop mode.')
        .setDescriptionLocalizations({ fr: 'Définit le mode de répétition.' })
        .addStringOption(option =>
            option.setName('mode')
                .setDescription('Loop mode')
                .setDescriptionLocalizations({ fr: 'Mode de répétition' })
                .setRequired(true)
                .addChoices(
                    { name: 'Off', value: 'off' },
                    { name: 'Track', value: 'track' },
                    { name: 'Queue', value: 'queue' },
                )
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

        const mode = interaction.options.getString('mode');

        try {
            await player.setRepeatMode(mode);

            const labels = { off: '➡️ Loop off', track: '🔂 Looping current track', queue: '🔁 Looping queue' };

            const embed = new EmbedBuilder()
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setDescription(labels[mode]);

            await interaction.reply({ embeds: [embed] });
        } catch (error) {
            logger.error('Lavalink error:', error);
            await interaction.reply({ content: 'Impossible de définir le mode de répétition. Réessaie.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
    },
};