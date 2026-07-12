const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, MessageFlags } = require('discord.js');
const { getWallet, updateBalance, formatBalance } = require('../../utils/economy');

const choices = { rock: '🪨', paper: '📄', scissors: '✂️' };

const outcomes = {
    rock:     { rock: 'tie', paper: 'lose', scissors: 'win' },
    paper:    { rock: 'win', paper: 'tie',  scissors: 'lose' },
    scissors: { rock: 'lose', paper: 'win', scissors: 'tie' },
};

function moveRow(prefix) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`${prefix}_rock`).setLabel('Pierre').setEmoji('🪨').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`${prefix}_paper`).setLabel('Feuille').setEmoji('📄').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`${prefix}_scissors`).setLabel('Ciseaux').setEmoji('✂️').setStyle(ButtonStyle.Secondary),
    );
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('rps')
        .setDescription('Play Rock Paper Scissors against the bot or another player.')
        .setDescriptionLocalizations({ fr: 'Joue à pierre-feuille-ciseaux contre le bot ou un autre joueur.' })
        .addIntegerOption(option =>
            option.setName('amount')
                .setDescription('Credits to bet (optional)')
                .setDescriptionLocalizations({ fr: 'Crédits à miser (facultatif)' })
                .setRequired(false)
                .setMinValue(1))
        .addUserOption(option =>
            option.setName('opponent')
                .setDescription('Challenge another player')
                .setDescriptionLocalizations({ fr: 'Défie un autre joueur' })
                .setRequired(false)),

    async execute(interaction) {
        await interaction.deferReply();

        const bet = interaction.options.getInteger('amount');
        const opponent = interaction.options.getUser('opponent');

        // PvP mode
        if (opponent) {
            if (opponent.bot) return interaction.editReply({ content: 'Tu ne peux pas défier un bot.' });
            if (opponent.id === interaction.user.id) return interaction.editReply({ content: 'Tu ne peux pas te défier toi-même.' });

            if (bet) {
                const challengerWallet = await getWallet(interaction.user.id, interaction.guild.id);
                if (challengerWallet.balance < bet) {
                    return interaction.editReply({ content: `Tu n'as pas assez de crédits. Ton solde est de **${formatBalance(challengerWallet.balance)}**.` });
                }
            }

            const prefix = `rps_${interaction.id}`;
            const challengeRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(`${prefix}_accept`).setLabel('Accepter').setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId(`${prefix}_decline`).setLabel('Refuser').setStyle(ButtonStyle.Danger),
            );

            const challengeEmbed = new EmbedBuilder()
                .setTitle('Défi pierre-feuille-ciseaux')
                .setDescription(`${interaction.user} has challenged you to Rock Paper Scissors${bet ? ` for **${formatBalance(bet)}** credits` : ''}! Do you accept?`)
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
                if (i.customId === `${prefix}_decline`) {
                    return i.update({ embeds: [new EmbedBuilder().setTitle('Défi refusé').setDescription(`${opponent} a refusé le défi.`).setColor(0xc0392b)], components: [] });
                }

                if (bet) {
                    const opponentWallet = await getWallet(opponent.id, interaction.guild.id);
                    if (opponentWallet.balance < bet) {
                        return i.update({ content: `${opponent} n'a pas assez de crédits pour accepter.`, embeds: [], components: [] });
                    }
                }

                // Both players pick their move — show each player their own pick row ephemerally via a shared message
                await i.update({
                    embeds: [
                        new EmbedBuilder()
                            .setTitle('PFC — Choisis ton coup !')
                            .setDescription(`Les deux joueurs : choisissez votre coup ci-dessous.\n${interaction.user} contre ${opponent}`)
                            .setColor(Math.floor(Math.random() * 0xFFFFFF))
                            .setFooter({ text: 'Tu as 30 secondes pour choisir.' }),
                    ],
                    components: [moveRow(prefix)],
                });

                const picks = {};

                const moveCollector = response.createMessageComponentCollector({
                    componentType: ComponentType.Button,
                    time: 30_000,
                    filter: async (j) => {
                        if (j.user.id !== interaction.user.id && j.user.id !== opponent.id) {
                            await j.reply({ content: 'Cette partie ne t\'est pas destinée !', flags: MessageFlags.Ephemeral });
                            return false;
                        }
                        if (picks[j.user.id]) {
                            await j.reply({ content: 'Tu as déjà choisi ton coup !', flags: MessageFlags.Ephemeral });
                            return false;
                        }
                        return true;
                    },
                });

                moveCollector.on('collect', async (j) => {
                    const move = j.customId.replace(`${prefix}_`, '');
                    picks[j.user.id] = move;
                    await j.reply({ content: `Tu as choisi ${choices[move]} **${move}**. En attente de l'autre joueur...`, flags: MessageFlags.Ephemeral });

                    if (Object.keys(picks).length === 2) {
                        moveCollector.stop('done');
                    }
                });

                moveCollector.on('end', async (collected, reason) => {
                    if (reason === 'time' && Object.keys(picks).length < 2) {
                        const missing = [interaction.user, opponent].find(u => !picks[u.id]);
                        return interaction.editReply({ content: `${missing} n'a pas choisi à temps. Partie annulée.`, embeds: [], components: [] });
                    }

                    const challengerMove = picks[interaction.user.id];
                    const opponentMove = picks[opponent.id];
                    const outcome = outcomes[challengerMove][opponentMove];

                    const titles = { win: `🎉 ${interaction.user.username} wins!`, lose: `🎉 ${opponent.username} wins!`, tie: '🤝 It\'s a Tie!' };
                    const colors = { win: 0x538d4e, lose: 0xc0392b, tie: 0xe3a015 };

                    const fields = [
                        { name: interaction.user.username, value: `${choices[challengerMove]} ${challengerMove}`, inline: true },
                        { name: opponent.username, value: `${choices[opponentMove]} ${opponentMove}`, inline: true },
                    ];

                    if (bet) {
                        if (outcome === 'tie') {
                            fields.push({ name: 'Result', value: '🤝 Tie — no coins exchanged', inline: false });
                        } else {
                            // Deduct both bets up front, then credit the winner
                            const challengerDebit = await updateBalance(interaction.user.id, interaction.guild.id, -bet);
                            const opponentDebit = await updateBalance(opponent.id, interaction.guild.id, -bet);

                            if (!challengerDebit || !opponentDebit) {
                                if (challengerDebit) await updateBalance(interaction.user.id, interaction.guild.id, bet);
                                if (opponentDebit) await updateBalance(opponent.id, interaction.guild.id, bet);
                                return interaction.editReply({ content: 'L\'un des joueurs n\'a plus assez de crédits. Partie annulée et mises remboursées.', embeds: [], components: [] });
                            }

                            const winnerId = outcome === 'win' ? interaction.user.id : opponent.id;
                            await updateBalance(winnerId, interaction.guild.id, bet * 2);

                            if (outcome === 'win') {
                                fields.push({ name: 'Result', value: `${interaction.user}: 💰 +${formatBalance(bet)}\n${opponent}: 💸 -${formatBalance(bet)}`, inline: false });
                            } else {
                                fields.push({ name: 'Result', value: `${interaction.user}: 💸 -${formatBalance(bet)}\n${opponent}: 💰 +${formatBalance(bet)}`, inline: false });
                            }
                        }
                    }

                    await interaction.editReply({
                        embeds: [new EmbedBuilder().setTitle(titles[outcome]).addFields(fields).setColor(colors[outcome])],
                        components: [],
                    });
                });
            });

            acceptCollector.on('end', (collected, reason) => {
                if (reason === 'time' && collected.size === 0) {
                    interaction.editReply({ content: `${opponent} n'a pas répondu à temps. Défi annulé.`, embeds: [], components: [] });
                }
            });

            return;
        }

        // vs bot mode (original)
        if (bet) {
            const wallet = await getWallet(interaction.user.id, interaction.guild.id);
            if (wallet.balance < bet) {
                return interaction.editReply({ content: `Tu n'as pas assez de crédits. Ton solde est de **${formatBalance(wallet.balance)}**.` });
            }
        }

        const botPrefix = `rps_${interaction.id}`;
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`${botPrefix}_rock`).setLabel('Pierre').setEmoji('🪨').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId(`${botPrefix}_paper`).setLabel('Feuille').setEmoji('📄').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId(`${botPrefix}_scissors`).setLabel('Ciseaux').setEmoji('✂️').setStyle(ButtonStyle.Secondary),
        );

        const response = await interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setTitle('Pierre-feuille-ciseaux')
                    .setDescription(bet ? `Betting **${formatBalance(bet)}** credits — choose your move!` : 'Choose your move!')
                    .setColor(Math.floor(Math.random() * 0xFFFFFF)),
            ],
            components: [row],
        });

        const collector = response.createMessageComponentCollector({
            componentType: ComponentType.Button,
            time: 30000,
            filter: i => i.user.id === interaction.user.id,
            max: 1,
        });

        collector.on('collect', async (i) => {
            const userChoice = i.customId.replace(`${botPrefix}_`, '');
            const botChoice = Object.keys(choices)[Math.floor(Math.random() * 3)];
            const outcome = outcomes[userChoice][botChoice];

            const titles = { win: '🎉 You Win!', lose: '💀 You Lose!', tie: '🤝 It\'s a Tie!' };
            const colors = { win: 0x538d4e, lose: 0xc0392b, tie: 0xe3a015 };

            const fields = [
                { name: 'Your Choice', value: `${choices[userChoice]} ${userChoice.charAt(0).toUpperCase() + userChoice.slice(1)}`, inline: true },
                { name: 'Bot\'s Choice', value: `${choices[botChoice]} ${botChoice.charAt(0).toUpperCase() + botChoice.slice(1)}`, inline: true },
            ];

            if (bet) {
                let newBalance;
                if (outcome === 'win') {
                    const updated = await updateBalance(interaction.user.id, interaction.guild.id, bet);
                    newBalance = updated.balance;
                    fields.push({ name: 'Result', value: `💰 +${formatBalance(bet)} → 💳 ${formatBalance(newBalance)}`, inline: false });
                } else if (outcome === 'lose') {
                    const updated = await updateBalance(interaction.user.id, interaction.guild.id, -bet);
                    newBalance = updated ? updated.balance : 0;
                    fields.push({ name: 'Result', value: `💸 -${formatBalance(bet)} → 💳 ${formatBalance(newBalance)}`, inline: false });
                } else {
                    const wallet = await getWallet(interaction.user.id, interaction.guild.id);
                    fields.push({ name: 'Result', value: `🤝 Tie — bet returned → 💳 ${formatBalance(wallet.balance)}`, inline: false });
                }
            } else {
                const wallet = await getWallet(interaction.user.id, interaction.guild.id);
                fields.push({ name: 'Your Balance', value: `💳 ${formatBalance(wallet.balance)} credits`, inline: false });
            }

            await i.update({ embeds: [new EmbedBuilder().setTitle(titles[outcome]).addFields(fields).setColor(colors[outcome])], components: [] });
        });

        collector.on('end', (collected, reason) => {
            if (reason === 'time' && collected.size === 0) {
                interaction.editReply({ content: '⏰ Temps écoulé ! Partie annulée.', embeds: [], components: [] });
            }
        });
    },
};
