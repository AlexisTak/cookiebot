const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { voiceBlocker } = require('../../utils/music');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('skip')
        .setDescription('Skip the current track.')
        .setDescriptionLocalizations({ fr: 'Passe la piste en cours.' }),

    async execute(interaction, client) {
        const blocker = voiceBlocker(interaction);
        if (blocker) {
            return interaction.reply({ content: blocker, flags: MessageFlags.Ephemeral });
        }

        const player = client.lavalink.getPlayer(interaction.guild.id);

        if (!player || !player.playing) {
            return interaction.reply({ content: 'Aucune musique n\'est en cours de lecture.', flags: MessageFlags.Ephemeral });
        }

        const skipped = player.queue.current;
        if (player.queue.tracks.length === 0) {
            await player.stopPlaying(false, false);
        } else {
            await player.skip();
        }

        const embed = new EmbedBuilder()
            .setColor(Math.floor(Math.random() * 0xFFFFFF))
            .setDescription(`⏭️ **${skipped?.info.title ?? 'piste actuelle'}** passée.`);

        await interaction.reply({ embeds: [embed] });
    },
};