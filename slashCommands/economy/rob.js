const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const EconomySchema = require('../../models/EconomySchema');
const { getWallet, updateBalance, claimCooldown, formatBalance } = require('../../utils/economy');

const ROB_COOLDOWN_MS = 3_600_000; // 1 hour
const ROB_SUCCESS_CHANCE = 0.45;   // 45% success rate
const ROB_MIN_BALANCE = 100;       // target needs at least this many credits
const ROB_FINE_RATE = 0.25;        // on fail, robber pays 25% of attempted steal as fine

module.exports = {
    data: new SlashCommandBuilder()
        .setName('rob')
        .setDescription('Attempt to steal credits from another member (risky!).')
        .setDescriptionLocalizations({ fr: 'Tente de voler des crédits à un autre membre (risqué !).' })
        .addUserOption(option =>
            option.setName('user')
                .setDescription('The user to rob')
                .setDescriptionLocalizations({ fr: 'Le membre à voler' })
                .setRequired(true)),

    async execute(interaction) {
        const target = interaction.options.getUser('user');

        if (target.id === interaction.user.id) {
            return interaction.reply({ content: 'Tu ne peux pas te voler toi-même.', flags: MessageFlags.Ephemeral });
        }
        if (target.bot) {
            return interaction.reply({ content: 'Tu ne peux pas voler un bot.', flags: MessageFlags.Ephemeral });
        }

        await interaction.deferReply();

        const robberWallet = await getWallet(interaction.user.id, interaction.guild.id);
        const lastRob = robberWallet.lastRobAt ? robberWallet.lastRobAt.getTime() : 0;
        const remaining = ROB_COOLDOWN_MS - (Date.now() - lastRob);

        if (remaining > 0) {
            const availableAt = Math.floor((Date.now() + remaining) / 1000);
            return interaction.editReply({ content: `Tu fais profil bas après ton dernier vol. Tu pourras voler de nouveau <t:${availableAt}:R>.` });
        }

        const targetWallet = await getWallet(target.id, interaction.guild.id);

        if (targetWallet.balance < ROB_MIN_BALANCE) {
            return interaction.editReply({ content: `**${target.username}** n'a pas assez de crédits à voler (minimum ${formatBalance(ROB_MIN_BALANCE)}).` });
        }

        // Atomically re-check and stamp the cooldown so two concurrent /rob calls can't both pass.
        const claimed = await claimCooldown(interaction.user.id, interaction.guild.id, 'lastRobAt', ROB_COOLDOWN_MS);
        if (!claimed) {
            const fresh = await EconomySchema.findOne({ userId: interaction.user.id, guildId: interaction.guild.id });
            const availableAt = Math.floor((fresh.lastRobAt.getTime() + ROB_COOLDOWN_MS) / 1000);
            return interaction.editReply({ content: `Tu fais profil bas après ton dernier vol. Tu pourras voler de nouveau <t:${availableAt}:R>.` });
        }

        const success = Math.random() < ROB_SUCCESS_CHANCE;

        // Steal between 10%–40% of target's balance
        const stealAmount = Math.floor(targetWallet.balance * (0.1 + Math.random() * 0.3));

        if (success) {
            // Atomically deduct from target — may return null if they were drained concurrently
            const targetUpdated = await updateBalance(target.id, interaction.guild.id, -stealAmount);
            if (!targetUpdated) {
                return interaction.editReply({ content: `**${target.username}** n'a plus assez de crédits à voler.` });
            }
            const updated = await updateBalance(interaction.user.id, interaction.guild.id, stealAmount);

            const embed = new EmbedBuilder()
                .setColor(0xF1C40F)
                .setTitle('🦹 Vol réussi !')
                .setDescription(`You successfully robbed **${target.username}**!`)
                .addFields(
                    { name: 'Stolen',      value: `💰 **+${formatBalance(stealAmount)}** credits`, inline: true },
                    { name: 'Your Balance', value: `💳 **${formatBalance(updated.balance)}** credits`, inline: true },
                )
                .setFooter({ text: 'Tu pourras voler de nouveau dans 1 heure.' });

            return interaction.editReply({ embeds: [embed] });
        } else {
            const fine = Math.floor(stealAmount * ROB_FINE_RATE);
            const fineResult = await updateBalance(interaction.user.id, interaction.guild.id, -fine);
            const newBalance = fineResult ? fineResult.balance : claimed.balance;

            const embed = new EmbedBuilder()
                .setColor(0xED4245)
                .setTitle('🚔 Pris la main dans le sac !')
                .setDescription(`You tried to rob **${target.username}** but got caught!`)
                .addFields(
                    { name: 'Fine',        value: `💸 **-${formatBalance(fine)}** credits`,        inline: true },
                    { name: 'Your Balance', value: `💳 **${formatBalance(newBalance)}** credits`,   inline: true },
                )
                .setFooter({ text: 'Tu pourras réessayer dans 1 heure.' });

            return interaction.editReply({ embeds: [embed] });
        }
    },
};
