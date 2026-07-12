const { SlashCommandBuilder } = require('discord.js');
const { truths } = require('../../data/responses');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('truth')
        .setDescription('Sends a random truth question')
        .setDescriptionLocalizations({ fr: 'Envoie une question vérité au hasard' }),

    async execute(interaction) {
        const randomMessage = truths[Math.floor(Math.random() * truths.length)];
        await interaction.reply(`**${randomMessage}**`);
    }
};