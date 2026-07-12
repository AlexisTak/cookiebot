const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const EconomySchema = require('../../models/EconomySchema');
const { claimCooldown, formatBalance, DAILY_COOLDOWN_MS, DAILY_STREAK_WINDOW_MS, dailyStreakAmount } = require('../../utils/economy');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('daily')
        .setDescription('Claim your daily credits. Consecutive days increase your payout!')
        .setDescriptionLocalizations({ fr: 'Récupère tes crédits quotidiens. Les jours consécutifs augmentent le gain !' }),

    async execute(interaction) {
        await interaction.deferReply();

        // Read current state for cooldown check and streak calculation
        const wallet = await EconomySchema.findOneAndUpdate(
            { userId: interaction.user.id, guildId: interaction.guild.id },
            { $setOnInsert: { userId: interaction.user.id, guildId: interaction.guild.id } },
            { upsert: true, returnDocument: 'after' }
        );

        const now = Date.now();
        const lastDaily = wallet.lastDailyAt ? wallet.lastDailyAt.getTime() : 0;
        const remaining = DAILY_COOLDOWN_MS - (now - lastDaily);

        if (remaining > 0) {
            const availableAt = Math.floor((now + remaining) / 1000);
            const streakMsg = wallet.dailyStreak > 0
                ? ` Your current streak is **${wallet.dailyStreak} day${wallet.dailyStreak === 1 ? '' : 's'}** 🔥`
                : '';
            return interaction.editReply({
                content: `Tu as déjà récupéré tes crédits quotidiens. Reviens <t:${availableAt}:R>.${streakMsg}`,
            });
        }

        // Streak: still alive if last claim was within the 48h window, otherwise reset to 1.
        const streakAlive = lastDaily > 0 && (now - lastDaily) < DAILY_STREAK_WINDOW_MS;
        const newStreak = streakAlive ? wallet.dailyStreak + 1 : 1;
        const earned = dailyStreakAmount(newStreak);

        // Atomic: stamp cooldown, update streak, and credit coins in one operation.
        // This prevents a crash between steps from locking the user out without paying them,
        // and closes the first-claim race where two concurrent calls both pass the cooldown check.
        const updated = await claimCooldown(interaction.user.id, interaction.guild.id, 'lastDailyAt', DAILY_COOLDOWN_MS, {
            $set: { dailyStreak: newStreak },
            $inc: { balance: earned },
        });

        if (!updated) {
            // Another concurrent claim beat us — re-fetch for the cooldown timestamp
            const fresh = await EconomySchema.findOne({ userId: interaction.user.id, guildId: interaction.guild.id });
            const availableAt = Math.floor((fresh.lastDailyAt.getTime() + DAILY_COOLDOWN_MS) / 1000);
            return interaction.editReply({ content: `Tu as déjà récupéré tes crédits quotidiens. Reviens <t:${availableAt}:R>.` });
        }

        const streakBroken = lastDaily > 0 && !streakAlive && wallet.dailyStreak > 1;

        const embed = new EmbedBuilder()
            .setColor(0x57F287)
            .setTitle('Crédits quotidiens récupérés !')
            .addFields(
                { name: 'Received',    value: `💰 **+${formatBalance(earned)}** credits`,           inline: true },
                { name: 'New Balance', value: `💳 **${formatBalance(updated.balance)}** credits`, inline: true },
                { name: 'Streak',      value: `🔥 Day **${newStreak}**`,                            inline: true },
            );

        if (streakBroken) {
            embed.setDescription('⚠️ Your streak was reset! Claim daily to keep it going.');
        } else if (newStreak >= 7) {
            embed.setDescription('🏆 Max streak! You\'re earning **3.5×** the base payout.');
        } else {
            embed.setFooter({ text: `Reviens sous 48 h pour conserver ta série ! Prochain gain : ${formatBalance(dailyStreakAmount(newStreak + 1))} crédits.` });
        }

        return interaction.editReply({ embeds: [embed] });
    },
};
