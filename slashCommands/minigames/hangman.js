const { SlashCommandBuilder } = require('discord.js');
const HangmanGame = require('../../models/HangmanSchema');
const { pickWord, buildEmbed, buildRow } = require('../../utils/hangman');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('hangman')
        .setDescription('Start a game of Hangman and earn coins for guessing the word.')
        .setDescriptionLocalizations({ fr: 'Lance une partie du pendu et gagne des pièces en devinant le mot.' }),

    async execute(interaction) {
        await interaction.deferReply();

        // Block starting a new game while one is already active — prevents multi-game reward farming
        const existing = await HangmanGame.findOne({ userId: interaction.user.id, guildId: interaction.guild.id, finished: false });
        if (existing) {
            return interaction.editReply({ content: 'Tu as déjà une partie du pendu en cours ! Termine-la avant d\'en lancer une nouvelle.' });
        }

        const word = pickWord();
        const game = { word, guessed: [], wrong: 0, won: false, finished: false };

        const message = await interaction.editReply({
            embeds: [buildEmbed(game)],
            components: [buildRow(false)],
        });

        await HangmanGame.create({
            messageId: message.id,
            userId: interaction.user.id,
            guildId: interaction.guild.id,
            word,
        });
    },
};
