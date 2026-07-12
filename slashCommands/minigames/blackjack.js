const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, MessageFlags } = require('discord.js');
const { getWallet, updateBalance, formatBalance } = require('../../utils/economy');
const { buildDeck, isBlackjack, buildEmbed, buildRow, disabledRow, buildPvpEmbed, buildPvpRow } = require('../../utils/blackjack');
const BlackjackGame = require('../../models/BlackjackSchema');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('blackjack')
        .setDescription('Play Blackjack against the dealer and bet your coins.')
        .setDescriptionLocalizations({ fr: 'Joue au Blackjack contre le croupier et mise tes pièces.' })
        .addIntegerOption(opt =>
            opt.setName('bet')
                .setDescription('Amount of coins to bet')
                .setDescriptionLocalizations({ fr: 'Montant de pièces à miser' })
                .setRequired(true)
                .setMinValue(1))
        .addUserOption(opt =>
            opt.setName('opponent')
                .setDescription('Challenge another player to Blackjack')
                .setDescriptionLocalizations({ fr: 'Défie un autre joueur au Blackjack' })
                .setRequired(false)),

    async execute(interaction) {
        await interaction.deferReply();

        const bet = interaction.options.getInteger('bet');
        const opponent = interaction.options.getUser('opponent');

        // PvP mode
        if (opponent) {
            if (opponent.bot) return interaction.editReply({ content: 'Tu ne peux pas défier un bot.' });
            if (opponent.id === interaction.user.id) return interaction.editReply({ content: 'Tu ne peux pas te défier toi-même.' });

            const challengerWallet = await getWallet(interaction.user.id, interaction.guild.id);
            if (challengerWallet.balance < bet) {
                return interaction.editReply({ content: `Tu n'as pas assez de pièces. Ton solde est de **${formatBalance(challengerWallet.balance)}**.` });
            }

            const challengeRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('bj_pvp_accept').setLabel('Accepter').setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId('bj_pvp_decline').setLabel('Refuser').setStyle(ButtonStyle.Danger),
            );

            const challengeEmbed = new EmbedBuilder()
                .setTitle('Défi Blackjack')
                .setDescription(`${interaction.user} te défie au Blackjack pour **${formatBalance(bet)}** pièces ! Tu acceptes ?`)
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setFooter({ text: 'Tu as 30 secondes pour répondre.' });

            const response = await interaction.editReply({ content: `${opponent}`, embeds: [challengeEmbed], components: [challengeRow] });

            const acceptCollector = response.createMessageComponentCollector({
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

            acceptCollector.on('collect', async (i) => {
                if (i.customId === 'bj_pvp_decline') {
                    return i.update({ embeds: [new EmbedBuilder().setTitle('Défi refusé').setDescription(`${opponent} a refusé le défi Blackjack.`).setColor(0xc0392b)], components: [] });
                }

                const opponentWallet = await getWallet(opponent.id, interaction.guild.id);
                if (opponentWallet.balance < bet) {
                    return i.update({ content: `${opponent} n'a pas assez de pièces pour accepter.`, embeds: [], components: [] });
                }

                const deck = buildDeck();
                const playerHand = [deck.pop(), deck.pop()];
                const opponentHand = [deck.pop(), deck.pop()];
                const dealerHand = [deck.pop(), deck.pop()];

                const game = { playerHand, opponentHand, dealerHand, bet, opponentBet: bet };

                // Deduct both bets — if either fails, abort before creating the game record
                const challengerDebit = await updateBalance(interaction.user.id, interaction.guild.id, -bet);
                const opponentDebit = await updateBalance(opponent.id, interaction.guild.id, -bet);

                if (!challengerDebit || !opponentDebit) {
                    if (challengerDebit) await updateBalance(interaction.user.id, interaction.guild.id, bet);
                    if (opponentDebit) await updateBalance(opponent.id, interaction.guild.id, bet);
                    return i.update({ content: 'L\'un des joueurs n\'a plus assez de pièces. Défi annulé et mises remboursées.', embeds: [], components: [] });
                }

                const challengerWallet2 = await getWallet(interaction.user.id, interaction.guild.id);
                const challengerCanDouble = challengerWallet2.balance >= bet;

                const message = await i.update({
                    embeds: [buildPvpEmbed(game, { challenger: interaction.user, opponent })],
                    components: [buildPvpRow(true, challengerCanDouble)],
                    fetchReply: true,
                });

                // Create game record after message exists so messageId is valid
                await BlackjackGame.create({
                    messageId: message.id,
                    userId: interaction.user.id,
                    guildId: interaction.guild.id,
                    bet,
                    deck,
                    playerHand,
                    dealerHand,
                    opponentId: opponent.id,
                    opponentHand,
                    opponentBet: bet,
                });
            });

            acceptCollector.on('end', (collected, reason) => {
                if (reason === 'time' && collected.size === 0) {
                    interaction.editReply({ content: `${opponent} n'a pas répondu à temps. Défi annulé.`, embeds: [], components: [] });
                }
            });

            return;
        }

        // vs dealer mode (original)
        const wallet = await getWallet(interaction.user.id, interaction.guild.id);
        if (wallet.balance < bet) {
            return interaction.editReply({ content: `Tu n'as pas assez de pièces. Ton solde est de **${formatBalance(wallet.balance)}**.` });
        }

        await updateBalance(interaction.user.id, interaction.guild.id, -bet);

        const deck = buildDeck();
        const playerHand = [deck.pop(), deck.pop()];
        const dealerHand = [deck.pop(), deck.pop()];

        const game = { playerHand, dealerHand, bet };

        if (isBlackjack(playerHand)) {
            // If dealer also has blackjack it's a push — return the bet only, no 3:2 bonus
            const dealerAlsoBlackjack = isBlackjack(dealerHand);
            const payout = dealerAlsoBlackjack ? bet : bet + Math.floor(bet * 1.5);
            await updateBalance(interaction.user.id, interaction.guild.id, payout);

            const message = await interaction.editReply({
                embeds: [buildEmbed(game, { outcome: dealerAlsoBlackjack ? 'push' : 'blackjack', dealerFull: true })],
                components: [disabledRow()],
            });

            await BlackjackGame.create({
                messageId: message.id,
                userId: interaction.user.id,
                guildId: interaction.guild.id,
                bet, deck, playerHand, dealerHand,
                finished: true,
            });
            return;
        }

        const wallet2 = await getWallet(interaction.user.id, interaction.guild.id);
        const canDouble = wallet2.balance >= bet;

        const message = await interaction.editReply({
            embeds: [buildEmbed(game)],
            components: [buildRow(canDouble)],
        });

        await BlackjackGame.create({
            messageId: message.id,
            userId: interaction.user.id,
            guildId: interaction.guild.id,
            bet, deck, playerHand, dealerHand,
        });
    },
};
