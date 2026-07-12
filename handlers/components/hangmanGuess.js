const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, MessageFlags } = require('discord.js');
const HangmanGame = require('../../models/HangmanSchema');

module.exports = [
    {
        type: 'button',
        id: 'hangman_guess',

        async execute(interaction) {
            const game = await HangmanGame.findOne({ messageId: interaction.message.id });
            if (!game) return interaction.reply({ content: 'Partie introuvable.', flags: MessageFlags.Ephemeral });
            if (game.userId !== interaction.user.id) return interaction.reply({ content: 'Cette partie ne t\'est pas destinée !', flags: MessageFlags.Ephemeral });
            if (game.finished) return interaction.reply({ content: 'Cette partie est déjà terminée.', flags: MessageFlags.Ephemeral });

            const modal = new ModalBuilder()
                .setCustomId(`hangman_modal_${interaction.message.id}`)
                .setTitle('Proposer une lettre')
                .addComponents(
                    new ActionRowBuilder().addComponents(
                        new TextInputBuilder()
                            .setCustomId('letter')
                            .setLabel('Saisis une seule lettre')
                            .setStyle(TextInputStyle.Short)
                            .setMinLength(1)
                            .setMaxLength(1)
                            .setRequired(true)
                    )
                );

            await interaction.showModal(modal);
        },
    },
    {
        type: 'button',
        id: 'hangman_quit',

        async execute(interaction) {
            const game = await HangmanGame.findOne({ messageId: interaction.message.id });
            if (!game) return interaction.reply({ content: 'Partie introuvable.', flags: MessageFlags.Ephemeral });
            if (game.userId !== interaction.user.id) return interaction.reply({ content: 'Cette partie ne t\'est pas destinée !', flags: MessageFlags.Ephemeral });
            if (game.finished) return interaction.reply({ content: 'Cette partie est déjà terminée.', flags: MessageFlags.Ephemeral });

            const { buildEmbed, buildRow } = require('../../utils/hangman');

            game.finished = true;
            game.won = false;
            await game.save();

            await interaction.update({
                embeds: [buildEmbed(game)],
                components: [buildRow(true)],
            });
        },
    },
];
