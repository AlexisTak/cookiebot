const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType } = require('discord.js');
const { updateBalance, formatBalance } = require('../../utils/economy');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('gamble')
        .setDescription('Bet your credits on a high-low roll!')
        .addIntegerOption(option =>
            option.setName('amount')
                .setDescription('The amount of credits to bet')
                .setRequired(true)
                .setMinValue(1)),

    async execute(interaction) {
        await interaction.deferReply();

        const bet = interaction.options.getInteger('amount');

        // Take the stake now, not when the player loses. The debit is a conditional atomic write, so
        // a player who opens several games at once can only ever stake credits they actually hold.
        // The stake comes back on a win, a tie, or if they walk away from the buttons.
        const staked = await updateBalance(interaction.user.id, interaction.guild.id, -bet);
        if (!staked) {
            return interaction.editReply({
                content: `You don't have enough credits to bet **${formatBalance(bet)}**.`,
            });
        }

        const firstNumber = Math.floor(Math.random() * 100) + 1;

        const embed = new EmbedBuilder()
            .setTitle('🎲 High-Low Gamble')
            .setDescription(`The first number is **${firstNumber}**.\nWill the next number (1-100) be **Higher** or **Lower**?`)
            .addFields(
                { name: 'Your Bet',     value: `💰 ${formatBalance(bet)} credits`,     inline: true },
                { name: 'Your Balance', value: `💳 ${formatBalance(staked.balance)} credits`, inline: true },
            )
            .setColor(Math.floor(Math.random() * 0xFFFFFF))
            .setFooter({ text: 'You have 30 seconds to decide!' });

        const prefix = `gamble_${interaction.id}`;
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`${prefix}_higher`).setLabel('Higher').setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(`${prefix}_lower`).setLabel('Lower').setStyle(ButtonStyle.Danger)
        );

        const response = await interaction.editReply({ embeds: [embed], components: [row] });

        // Guards the refund in the 'end' handler: it must not fire once the game has paid out.
        let resolved = false;

        const collector = response.createMessageComponentCollector({
            componentType: ComponentType.Button,
            time: 30000,
            filter: i => i.user.id === interaction.user.id,
            max: 1,
        });

        collector.on('collect', async (i) => {
            const secondNumber = Math.floor(Math.random() * 100) + 1;
            const result = secondNumber > firstNumber ? `${prefix}_higher` : `${prefix}_lower`;
            const userWon = i.customId === result;

            resolved = true;

            if (secondNumber === firstNumber) {
                await updateBalance(interaction.user.id, interaction.guild.id, bet);
                return i.update({
                    content: `😲 It was a tie (**${secondNumber}**)! Your bet was returned.`,
                    embeds: [],
                    components: [],
                });
            }

            // The stake is already out of the wallet: a win returns it along with the winnings, a
            // loss simply keeps it.
            let newBalance = staked.balance;
            if (userWon) {
                const updated = await updateBalance(interaction.user.id, interaction.guild.id, bet * 2);
                newBalance = updated.balance;
            }

            const resultEmbed = new EmbedBuilder()
                .setTitle(userWon ? '🎉 You Won!' : '💀 You Lost!')
                .setDescription(`The second number was **${secondNumber}**!`)
                .addFields(
                    { name: 'Your Choice',  value: i.customId.replace(`${prefix}_`, '').toUpperCase(),            inline: true },
                    { name: 'Result',       value: userWon ? `💰 +${formatBalance(bet)}` : `💸 -${formatBalance(bet)}`, inline: true },
                    { name: 'New Balance',  value: `💳 ${formatBalance(newBalance)} credits`,                     inline: true },
                )
                .setColor(userWon ? 'Green' : 'Red');

            await i.update({ embeds: [resultEmbed], components: [] });
        });

        collector.on('end', async (collected, reason) => {
            // Give the stake back if the game never resolved — otherwise walking away from the
            // buttons would quietly cost the player their bet.
            if (!resolved) {
                await updateBalance(interaction.user.id, interaction.guild.id, bet);
            }

            if (reason === 'time' && !resolved) {
                interaction.editReply({ content: '⏰ Time is up! Gamble cancelled — your bet was returned.', embeds: [], components: [] });
            }
        });
    },
};
