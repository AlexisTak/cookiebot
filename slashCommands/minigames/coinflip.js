const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, MessageFlags } = require('discord.js');
const { getWallet, updateBalance, formatBalance } = require('../../utils/economy');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('coinflip')
        .setDescription('Flip a coin and optionally bet credits on it.')
        .setDescriptionLocalizations({ fr: 'Lance une pièce et mise éventuellement des crédits dessus.' })
        .addStringOption(option =>
            option.setName('guess')
                .setDescription('Your guess')
                .setDescriptionLocalizations({ fr: 'Ta proposition' })
                .setRequired(false)
                .addChoices(
                    { name: 'Heads', value: 'heads' },
                    { name: 'Tails', value: 'tails' }
                ))
        .addIntegerOption(option =>
            option.setName('amount')
                .setDescription('Credits to bet (optional)')
                .setDescriptionLocalizations({ fr: 'Crédits à miser (facultatif)' })
                .setRequired(false)
                .setMinValue(1))
        .addUserOption(option =>
            option.setName('opponent')
                .setDescription('Challenge another player to a coinflip')
                .setDescriptionLocalizations({ fr: 'Défie un autre joueur à pile ou face' })
                .setRequired(false)),

    async execute(interaction) {
        await interaction.deferReply();

        const guess = interaction.options.getString('guess');
        const bet = interaction.options.getInteger('amount');
        const opponent = interaction.options.getUser('opponent');

        // PvP mode
        if (opponent) {
            if (opponent.bot) return interaction.editReply({ content: 'Tu ne peux pas défier un bot.' });
            if (opponent.id === interaction.user.id) return interaction.editReply({ content: 'Tu ne peux pas te défier toi-même.' });
            if (!bet) return interaction.editReply({ content: 'Tu dois fixer une mise pour défier un autre joueur.' });

            const challengerWallet = await getWallet(interaction.user.id, interaction.guild.id);
            if (challengerWallet.balance < bet) {
                return interaction.editReply({ content: `Tu n'as pas assez de crédits. Ton solde est de **${formatBalance(challengerWallet.balance)}**.` });
            }

            const challengeRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('cf_accept').setLabel('Accepter').setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId('cf_decline').setLabel('Refuser').setStyle(ButtonStyle.Danger),
            );

            const challengeEmbed = new EmbedBuilder()
                .setTitle('Défi pile ou face')
                .setDescription(`${interaction.user} te défie à pile ou face pour **${formatBalance(bet)}** crédits ! Tu acceptes ?`)
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setFooter({ text: 'Tu as 30 secondes pour répondre.' });

            const response = await interaction.editReply({ content: `${opponent}`, embeds: [challengeEmbed], components: [challengeRow] });

            const collector = response.createMessageComponentCollector({
                componentType: ComponentType.Button,
                time: 30_000,
                max: 1,
                filter: async (i) => {
                    if (i.user.id !== opponent.id) {
                        await i.reply({ content: 'Ce défi ne t\'est pas destiné !', flags: MessageFlags.Ephemeral });
                        return false;
                    }
                    return true;
                },
            });

            collector.on('collect', async (i) => {
                if (i.customId === 'cf_decline') {
                    return i.update({ embeds: [new EmbedBuilder().setTitle('Défi refusé').setDescription(`${opponent} a refusé le pile ou face.`).setColor(0xc0392b)], components: [] });
                }

                const opponentWallet = await getWallet(opponent.id, interaction.guild.id);
                if (opponentWallet.balance < bet) {
                    return i.update({ content: `${opponent} n'a pas assez de crédits pour accepter.`, embeds: [], components: [] });
                }

                const result = Math.random() < 0.5 ? 'heads' : 'tails';
                const emoji = result === 'heads' ? '🪙' : '🟤';
                // Challenger picks their guess (from the optional guess option), random if not provided
                const challengerGuess = guess ?? (Math.random() < 0.5 ? 'heads' : 'tails');
                const challengerWon = challengerGuess === result;

                // Deduct both bets up front, then credit the winner — prevents one side paying if the other spent coins after accepting
                const challengerDebit = await updateBalance(interaction.user.id, interaction.guild.id, -bet);
                const opponentDebit = await updateBalance(opponent.id, interaction.guild.id, -bet);

                if (!challengerDebit || !opponentDebit) {
                    if (challengerDebit) await updateBalance(interaction.user.id, interaction.guild.id, bet);
                    if (opponentDebit) await updateBalance(opponent.id, interaction.guild.id, bet);
                    return i.update({ content: 'L\'un des joueurs n\'a plus assez de crédits. Partie annulée et mises remboursées.', embeds: [], components: [] });
                }

                await updateBalance(challengerWon ? interaction.user.id : opponent.id, interaction.guild.id, bet * 2);

                const guessLabel = challengerGuess.charAt(0).toUpperCase() + challengerGuess.slice(1);
                const resultEmbed = new EmbedBuilder()
                    .setTitle(`${challengerWon ? interaction.user.username : opponent.username} gagne !`)
                    .setDescription(`The coin landed on **${result.charAt(0).toUpperCase() + result.slice(1)}**! ${emoji}\n\n${interaction.user} called **${guessLabel}** — ${challengerWon ? '✅ correct!' : '❌ wrong!'}`)
                    .addFields(
                        { name: interaction.user.username, value: challengerWon ? `💰 +${formatBalance(bet)}` : `💸 -${formatBalance(bet)}`, inline: true },
                        { name: opponent.username, value: challengerWon ? `💸 -${formatBalance(bet)}` : `💰 +${formatBalance(bet)}`, inline: true },
                    )
                    .setColor(challengerWon ? 0x538d4e : 0xc0392b);

                await i.update({ embeds: [resultEmbed], components: [] });
            });

            collector.on('end', (collected, reason) => {
                if (reason === 'time' && collected.size === 0) {
                    interaction.editReply({ content: `${opponent} n'a pas répondu à temps. Défi annulé.`, embeds: [], components: [] });
                }
            });

            return;
        }

        // vs bot mode (original)
        const result = Math.random() < 0.5 ? 'heads' : 'tails';
        const emoji = result === 'heads' ? '🪙' : '🟤';

        if (!bet) {
            let description = `La pièce est tombée sur **${result.charAt(0).toUpperCase() + result.slice(1)}** ! ${emoji}`;
            let color = Math.floor(Math.random() * 0xFFFFFF);

            if (guess) {
                const won = guess === result;
                description += won ? '\n\n✅ You guessed correctly!' : '\n\n❌ Wrong guess!';
                color = won ? 0x538d4e : 0xc0392b;
            }

            const wallet = await getWallet(interaction.user.id, interaction.guild.id);
            return interaction.editReply({
                embeds: [
                    new EmbedBuilder()
                        .setTitle('Pile ou face')
                        .setDescription(description)
                        .setColor(color)
                        .setFooter({ text: `Ton solde : ${formatBalance(wallet.balance)} crédits` }),
                ],
            });
        }

        if (!guess) return interaction.editReply({ content: 'Tu dois choisir pile ou face pour miser des crédits.' });

        // Take the stake first, like blackjack. Deducting only on a loss would let a player run
        // several flips against the same credits: the wins all pay, and the losing debits fail
        // silently once the balance is empty.
        const staked = await updateBalance(interaction.user.id, interaction.guild.id, -bet);
        if (!staked) {
            return interaction.editReply({ content: `Tu n'as pas assez de crédits pour miser **${formatBalance(bet)}**.` });
        }

        const won = guess === result;
        let newBalance = staked.balance;
        if (won) {
            const updated = await updateBalance(interaction.user.id, interaction.guild.id, bet * 2);
            newBalance = updated.balance;
        }

        return interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setTitle(won ? '🎉 You Won!' : '💀 You Lost!')
                    .setDescription(`La pièce est tombée sur **${result.charAt(0).toUpperCase() + result.slice(1)}** ! ${emoji}`)
                    .addFields(
                        { name: 'Result',      value: won ? `💰 +${formatBalance(bet)}` : `💸 -${formatBalance(bet)}`, inline: true },
                        { name: 'New Balance', value: `💳 ${formatBalance(newBalance)} credits`,                       inline: true },
                    )
                    .setColor(won ? 0x538d4e : 0xc0392b),
            ],
        });
    },
};
