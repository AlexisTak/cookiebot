const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { updateBalance, getWallet, formatBalance } = require('../../utils/economy');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('transfer')
        .setDescription('Transfer credits to another member.')
        .setDescriptionLocalizations({ fr: 'Transfère des crédits à un autre membre.' })
        .addUserOption(option =>
            option.setName('user')
                .setDescription('The user to transfer credits to')
                .setDescriptionLocalizations({ fr: 'Le membre à qui transférer des crédits' })
                .setRequired(true))
        .addIntegerOption(option =>
            option.setName('amount')
                .setDescription('The amount of credits to transfer')
                .setDescriptionLocalizations({ fr: 'Le montant de crédits à transférer' })
                .setRequired(true)
                .setMinValue(1)),

    async execute(interaction) {
        const target = interaction.options.getUser('user');
        const amount = interaction.options.getInteger('amount');

        if (target.id === interaction.user.id) {
            return interaction.reply({ content: 'Tu ne peux pas te transférer des crédits à toi-même.', flags: MessageFlags.Ephemeral });
        }

        if (target.bot) {
            return interaction.reply({ content: 'Tu ne peux pas transférer de crédits à un bot.', flags: MessageFlags.Ephemeral });
        }

        await interaction.deferReply();

        const senderWallet = await updateBalance(interaction.user.id, interaction.guild.id, -amount);

        if (!senderWallet) {
            const current = await getWallet(interaction.user.id, interaction.guild.id);
            return interaction.editReply({
                content: `Tu n'as pas assez de crédits. Ton solde est de **${formatBalance(current.balance)}**.`,
            });
        }

        const receiverWallet = await updateBalance(target.id, interaction.guild.id, amount);
        if (!receiverWallet) {
            // Receiver credit failed — reverse the sender debit so no coins are lost
            await updateBalance(interaction.user.id, interaction.guild.id, amount);
            return interaction.editReply({ content: 'Transfert échoué : impossible de créditer le destinataire. Tes pièces ont été rendues.' });
        }

        const embed = new EmbedBuilder()
            .setColor(Math.floor(Math.random() * 0xFFFFFF))
            .setTitle('Transfert effectué')
            .addFields(
                { name: 'To',          value: `${target}`,                                    inline: true },
                { name: 'Amount',      value: `💰 **${formatBalance(amount)}** credits`,      inline: true },
                { name: 'Your Balance', value: `💳 **${formatBalance(senderWallet.balance)}** credits`, inline: true },
            );

        return interaction.editReply({ embeds: [embed] });
    },
};
