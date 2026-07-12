const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('membercount')
        .setDescription('Returns current members of this server')
        .setDescriptionLocalizations({ fr: 'Affiche les membres actuels de ce serveur' }),

    async execute(interaction) {
        const { guild } = interaction;

        const embed = new EmbedBuilder()
            .setTitle(`👥 Membres de ${guild.name}`)
            .setColor(Math.floor(Math.random() * 0xFFFFFF))
            .setDescription(`Ce serveur compte **${guild.memberCount} membres**.`)
            .setThumbnail(guild.iconURL({ dynamic: true }))
            .setTimestamp();

        await interaction.reply({ embeds: [embed] });
    }
};