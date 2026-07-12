const { MessageFlags, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getWallet, updateBalance, formatBalance } = require('../../utils/economy');
const { launchHeist } = require('../../utils/heist');
const HeistSchema = require('../../models/HeistSchema');
const log = require('../../utils/log');
const logger = log.scope('heist');

function lobbyEmbed(heist) {
    const memberList = heist.members.length
        ? heist.members.map(m => `• ${m.username}`).join('\n')
        : '*No one yet — be the first!*';

    return new EmbedBuilder()
        .setTitle('Braquage — Salle d\'attente ouverte')
        .setDescription(
            `Un braquage se prépare ! Paie les frais de participation pour rejoindre l'équipe.\n\n` +
            `**Entry Fee:** ${formatBalance(heist.entryFee)} coins\n` +
            `**Crew (${heist.members.length}):**\n${memberList}`
        )
        .setColor(Math.floor(Math.random() * 0xFFFFFF))
        .setFooter({ text: `Le braquage démarre dans 60 s — 2 complices minimum requis` });
}

function lobbyRow(memberCount = 1) {
    const canBegin = memberCount >= 2;
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('heist_join')
            .setLabel('Rejoindre le braquage')
            .setEmoji('🔫')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId('heist_begin')
            .setLabel('Démarrer plus tôt')
            .setEmoji('🚀')
            .setStyle(ButtonStyle.Success)
            .setDisabled(!canBegin),
        new ButtonBuilder()
            .setCustomId('heist_cancel')
            .setLabel('Annuler')
            .setStyle(ButtonStyle.Danger),
    );
}

const DISABLED_ROW = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('heist_join').setLabel('Rejoindre le braquage').setEmoji('🔫').setStyle(ButtonStyle.Primary).setDisabled(true),
    new ButtonBuilder().setCustomId('heist_begin').setLabel('Démarrer plus tôt').setEmoji('🚀').setStyle(ButtonStyle.Success).setDisabled(true),
    new ButtonBuilder().setCustomId('heist_cancel').setLabel('Annuler').setStyle(ButtonStyle.Danger).setDisabled(true),
);

module.exports = [
    {
        type: 'button',
        id: 'heist_join',

        async execute(interaction) {
            const heist = await HeistSchema.findOne({ messageId: interaction.message.id, finished: false });
            if (!heist) {
                return interaction.reply({ content: 'Ce braquage n\'est plus actif.', flags: MessageFlags.Ephemeral });
            }

            const wallet = await getWallet(interaction.user.id, interaction.guild.id);
            if (wallet.balance < heist.entryFee) {
                return interaction.reply({
                    content: `Tu n'as pas assez de pièces pour participer. Les frais sont de **${formatBalance(heist.entryFee)}** et ton solde est de **${formatBalance(wallet.balance)}**.`,
                    flags: MessageFlags.Ephemeral,
                });
            }

            // Atomically add member — rejects if already in the list, preventing duplicate joins and double fee charges
            const updated = await HeistSchema.findOneAndUpdate(
                { messageId: interaction.message.id, finished: false, 'members.userId': { $ne: interaction.user.id } },
                { $push: { members: { userId: interaction.user.id, username: interaction.user.username } } },
                { returnDocument: 'after' }
            );

            if (!updated) {
                return interaction.reply({ content: 'Tu as déjà rejoint ce braquage.', flags: MessageFlags.Ephemeral });
            }

            // Fee deducted only after confirmed membership — no lost coins if the save had failed
            await updateBalance(interaction.user.id, interaction.guild.id, -heist.entryFee);

            await interaction.update({ embeds: [lobbyEmbed(updated)], components: [lobbyRow(updated.members.length)] });
        },
    },
    {
        type: 'button',
        id: 'heist_cancel',

        async execute(interaction) {
            const heist = await HeistSchema.findOne({ messageId: interaction.message.id, finished: false });
            if (!heist) {
                return interaction.reply({ content: 'Ce braquage n\'est plus actif.', flags: MessageFlags.Ephemeral });
            }

            if (heist.leaderId !== interaction.user.id) {
                return interaction.reply({ content: 'Seul l\'organisateur peut annuler le braquage.', flags: MessageFlags.Ephemeral });
            }

            heist.finished = true;
            await heist.save();

            // Refund all members
            await Promise.all(heist.members.map(m => updateBalance(m.userId, interaction.guild.id, heist.entryFee)));

            const embed = new EmbedBuilder()
                .setTitle('Braquage annulé')
                .setDescription('The organizer called off the heist. All entry fees have been refunded.')
                .setColor(0xc0392b);

            await interaction.update({ embeds: [embed], components: [DISABLED_ROW] });
        },
    },
    {
        type: 'button',
        id: 'heist_begin',

        async execute(interaction) {
            const heist = await HeistSchema.findOne({ messageId: interaction.message.id, finished: false });
            if (!heist) {
                return interaction.reply({ content: 'Ce braquage n\'est plus actif.', flags: MessageFlags.Ephemeral });
            }

            if (heist.leaderId !== interaction.user.id) {
                return interaction.reply({ content: 'Seul l\'organisateur peut démarrer le braquage plus tôt.', flags: MessageFlags.Ephemeral });
            }

            if (heist.members.length < 2) {
                return interaction.reply({ content: 'Il faut au moins 2 complices pour démarrer le braquage.', flags: MessageFlags.Ephemeral });
            }

            await interaction.update({ components: [DISABLED_ROW] });
            try {
                await launchHeist(interaction.message, interaction.guild);
            } catch (err) {
                logger.error('launchHeist failed after begin button:', err);
                // Refund all members since the heist can't proceed
                const fresh = await HeistSchema.findOne({ messageId: interaction.message.id });
                if (fresh) {
                    await Promise.all(fresh.members.map(m => updateBalance(m.userId, interaction.guild.id, fresh.entryFee)));
                    await HeistSchema.updateOne({ _id: fresh._id }, { $set: { finished: true } });
                }
                await interaction.message.edit({ content: 'Le braquage n\'a pas pu démarrer à cause d\'une erreur. Tous les frais de participation ont été remboursés.', components: [DISABLED_ROW] });
            }
        },
    },
];
