const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const EconomySchema = require('../../models/EconomySchema');
const { getWallet, updateBalance, formatBalance } = require('../../utils/economy');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('eco')
        .setDescription('Admin tools for managing the server economy.')
        .setDescriptionLocalizations({ fr: 'Outils d\'administration de l\'économie du serveur.' })
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(sub =>
            sub.setName('give')
                .setDescription('Add credits to a member\'s balance.')
                .setDescriptionLocalizations({ fr: 'Ajoute des crédits au solde d\'un membre.' })
                .addUserOption(o => o.setName('user').setDescription('Target user')
.setDescriptionLocalizations({ fr: 'Membre ciblé' }).setRequired(true))
                .addIntegerOption(o => o.setName('amount').setDescription('Amount to give')
.setDescriptionLocalizations({ fr: 'Montant à donner' }).setRequired(true).setMinValue(1)))
        .addSubcommand(sub =>
            sub.setName('take')
                .setDescription('Remove credits from a member\'s balance.')
                .setDescriptionLocalizations({ fr: 'Retire des crédits du solde d\'un membre.' })
                .addUserOption(o => o.setName('user').setDescription('Target user')
.setDescriptionLocalizations({ fr: 'Membre ciblé' }).setRequired(true))
                .addIntegerOption(o => o.setName('amount').setDescription('Amount to take')
.setDescriptionLocalizations({ fr: 'Montant à retirer' }).setRequired(true).setMinValue(1)))
        .addSubcommand(sub =>
            sub.setName('set')
                .setDescription('Set a member\'s balance to an exact amount.')
                .setDescriptionLocalizations({ fr: 'Définit le solde d\'un membre à un montant exact.' })
                .addUserOption(o => o.setName('user').setDescription('Target user')
.setDescriptionLocalizations({ fr: 'Membre ciblé' }).setRequired(true))
                .addIntegerOption(o => o.setName('amount').setDescription('New balance')
.setDescriptionLocalizations({ fr: 'Nouveau solde' }).setRequired(true).setMinValue(0)))
        .addSubcommand(sub =>
            sub.setName('reset')
                .setDescription('Reset a member\'s balance and stats to zero.')
                .setDescriptionLocalizations({ fr: 'Remet à zéro le solde et les statistiques d\'un membre.' })
                .addUserOption(o => o.setName('user').setDescription('Target user')
.setDescriptionLocalizations({ fr: 'Membre ciblé' }).setRequired(true))),

    permissions: PermissionFlagsBits.ManageGuild,

    async execute(interaction) {
        await interaction.deferReply();

        const sub = interaction.options.getSubcommand();
        const target = interaction.options.getUser('user');
        const amount = interaction.options.getInteger('amount');

        if (sub === 'give') {
            const updated = await updateBalance(target.id, interaction.guild.id, amount);
            return interaction.editReply({
                content: `**${formatBalance(amount)}** crédits donnés à **${target.username}**. Nouveau solde : **${formatBalance(updated.balance)}**.`,
            });
        }

        if (sub === 'take') {
            const updated = await updateBalance(target.id, interaction.guild.id, -amount);
            if (!updated) {
                const wallet = await getWallet(target.id, interaction.guild.id);
                return interaction.editReply({
                    content: `**${target.username}** n'a que **${formatBalance(wallet.balance)}** crédits (pas assez pour en retirer ${formatBalance(amount)}).`,
                });
            }
            return interaction.editReply({
                content: `**${formatBalance(amount)}** crédits retirés à **${target.username}**. Nouveau solde : **${formatBalance(updated.balance)}**.`,
            });
        }

        if (sub === 'set') {
            await EconomySchema.findOneAndUpdate(
                { userId: target.id, guildId: interaction.guild.id },
                { $set: { balance: amount }, $setOnInsert: { userId: target.id, guildId: interaction.guild.id } },
                { upsert: true }
            );
            return interaction.editReply({
                content: `Solde de **${target.username}** fixé à **${formatBalance(amount)}** crédits.`,
            });
        }

        if (sub === 'reset') {
            await EconomySchema.findOneAndUpdate(
                { userId: target.id, guildId: interaction.guild.id },
                { $set: { balance: 0, lastDailyAt: null, lastWorkAt: null, lastRobAt: null, dailyStreak: 0 } },
                { upsert: true }
            );
            return interaction.editReply({
                content: `Statistiques économiques de **${target.username}** remises à zéro (solde, série et tous les délais d'attente).`,
            });
        }
    },
};
