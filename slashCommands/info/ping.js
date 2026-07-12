const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ping')
        .setDescription('Returns the bot latency and API ping.')
        .setDescriptionLocalizations({ fr: 'Affiche la latence du bot et le ping de l\'API.' }),

    async execute(interaction) {
        const apiLatency = Math.round(interaction.client.ws.ping);
        const botLatency = Math.round(Date.now() - interaction.createdTimestamp);

        const embed = new EmbedBuilder()
            .setTitle('🏓 | Pong !')
            .setColor(Math.floor(Math.random() * 0xFFFFFF))
            .addFields(
                { name: 'API Latency', value: `\`${apiLatency} ms\`` },
                { name: 'Bot Latency', value: `\`${botLatency} ms\`` }
            )
            .setTimestamp();

        await interaction.reply({ embeds: [embed] });
    }
};