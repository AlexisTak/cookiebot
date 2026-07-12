const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits, MessageFlags } = require('discord.js');
const GiveawaySchema = require('../../models/GiveawaySchema');
const { scheduleIn } = require('../../utils/schedule');

function formatTimeLeft(endsAt) {
    const ms = endsAt.getTime() - Date.now();
    if (ms <= 0) return 'ended';
    const s = Math.floor(ms / 1000);
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ${m % 60}m`;
    return `${Math.floor(h / 24)}d ${h % 24}h`;
}

function parseDuration(str) {
    const match = str.match(/^(\d+)(s|m|h|d)$/);
    if (!match) return null;
    const value = parseInt(match[1]);
    const units = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
    return value * units[match[2]];
}

function scheduleGiveawayEnd(client, giveaway, remaining) {
    scheduleIn(() => endGiveaway(client, giveaway), remaining);
}

function giveawayEmbed(prize, hostId, endsAt, winnerCount, entrantCount = 0, ended = false, winners = [], requireRoleId = null) {
    const embed = new EmbedBuilder()
        .setTitle('🎉 Giveaway')
        .setColor(ended ? 0x95a5a6 : 0xf1c40f)
        // Field order matters: giveawayEnter.js rewrites index 3 (Participations) in
        // place with spliceFields(3, 1, …) each time someone joins or leaves.
        .addFields(
            { name: 'Lot', value: prize, inline: true },
            { name: 'Gagnants', value: `${winnerCount}`, inline: true },
            { name: 'Organisé par', value: `<@${hostId}>`, inline: true },
            { name: 'Participations', value: `${entrantCount}`, inline: true },
            { name: ended ? 'Terminé' : 'Se termine', value: `<t:${Math.floor(endsAt.getTime() / 1000)}:R>`, inline: true },
        );

    if (requireRoleId) {
        embed.addFields({ name: 'Required Role', value: `<@&${requireRoleId}>`, inline: true });
    }

    if (ended) {
        embed.addFields({
            name: 'Winner(s)',
            value: winners.length ? winners.map(id => `<@${id}>`).join(', ') : 'No valid entrants.',
        });
    }

    return embed;
}

function entryRow(ended = false) {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('giveaway_enter')
            .setLabel(ended ? 'Giveaway Ended' : 'Enter Giveaway')
            .setEmoji('🎉')
            .setStyle(ended ? ButtonStyle.Secondary : ButtonStyle.Primary)
            .setDisabled(ended)
    );
}

function pickWinners(entrants, hostId, count) {
    const pool = entrants.filter(id => id !== hostId);
    const winners = [];
    const available = [...pool];
    while (winners.length < count && available.length > 0) {
        const idx = Math.floor(Math.random() * available.length);
        winners.push(available.splice(idx, 1)[0]);
    }
    return winners;
}

// Entrants who still hold the required role, if the giveaway has one.
async function eligibleEntrants(client, giveaway) {
    if (!giveaway.requireRoleId) return giveaway.entrants;

    const guild = await client.guilds.fetch(giveaway.guildId).catch(() => null);
    if (!guild) return giveaway.entrants;

    const members = await guild.members.fetch({ user: giveaway.entrants }).catch(() => new Map());
    return giveaway.entrants.filter(id => {
        const member = members.get(id);
        return member && member.roles.cache.has(giveaway.requireRoleId);
    });
}

// Redraws the winners of an already-ended giveaway. Called both by /giveaway reroll and by the
// dashboard through the internal API — keep it the single source of truth for how winners are picked.
async function rerollGiveaway(client, giveaway) {
    const winners = pickWinners(await eligibleEntrants(client, giveaway), giveaway.hostId, giveaway.winnerCount);

    giveaway.winners = winners;
    await giveaway.save();

    const channel = await client.channels.fetch(giveaway.channelId).catch(() => null);
    if (!channel) return winners;

    const message = await channel.messages.fetch(giveaway.messageId).catch(() => null);
    if (message) {
        const embed = giveawayEmbed(giveaway.prize, giveaway.hostId, giveaway.endsAt, giveaway.winnerCount, giveaway.entrants.length, true, winners, giveaway.requireRoleId);
        await message.edit({ embeds: [embed] }).catch(() => {});
    }

    const mention = winners.length
        ? `🎉 Reroll! Congratulations ${winners.map(id => `<@${id}>`).join(', ')}! You won **${giveaway.prize}**!`
        : `No valid entrants for the reroll of **${giveaway.prize}**. (The host cannot win their own giveaway.)`;
    await channel.send({ content: mention }).catch(() => {});

    return winners;
}

async function endGiveaway(client, giveaway) {
    const winners = pickWinners(await eligibleEntrants(client, giveaway), giveaway.hostId, giveaway.winnerCount);

    giveaway.ended = true;
    giveaway.winners = winners;
    await giveaway.save();

    const channel = await client.channels.fetch(giveaway.channelId).catch(() => null);
    if (!channel) return;

    const message = await channel.messages.fetch(giveaway.messageId).catch(() => null);
    if (message) {
        const embed = giveawayEmbed(giveaway.prize, giveaway.hostId, giveaway.endsAt, giveaway.winnerCount, giveaway.entrants.length, true, winners, giveaway.requireRoleId);
        await message.edit({ embeds: [embed], components: [entryRow(true)] }).catch(() => {});
    }

    const mention = winners.length
        ? `Congratulations ${winners.map(id => `<@${id}>`).join(', ')}! You won **${giveaway.prize}**!`
        : `No valid entrants for **${giveaway.prize}**. (The host cannot win their own giveaway.)`;

    await channel.send({ content: mention, reply: message ? { messageReference: giveaway.messageId } : undefined }).catch(() => {});
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('giveaway')
        .setDescription('Manage giveaways.')
        .setDescriptionLocalizations({ fr: 'Gère les giveaways.' })
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(sub =>
            sub.setName('start')
                .setDescription('Start a giveaway in this channel.')
                .setDescriptionLocalizations({ fr: 'Lance un giveaway dans ce salon.' })
                .addStringOption(o => o.setName('prize').setDescription('What are you giving away?')
.setDescriptionLocalizations({ fr: 'Que mets-tu en jeu ?' }).setRequired(true))
                .addStringOption(o => o.setName('duration').setDescription('Duration e.g. 10m, 2h, 1d')
.setDescriptionLocalizations({ fr: 'Durée, ex. 10m, 2h, 1d' }).setRequired(true))
                .addIntegerOption(o => o.setName('winners').setDescription('Number of winners (default 1)')
.setDescriptionLocalizations({ fr: 'Nombre de gagnants (1 par défaut)' }).setMinValue(1).setMaxValue(20))
                .addRoleOption(o => o.setName('require_role').setDescription('Only members with this role can enter')
.setDescriptionLocalizations({ fr: 'Seuls les membres ayant ce rôle peuvent entrer' })))
        .addSubcommand(sub =>
            sub.setName('end')
                .setDescription('End an active giveaway early.')
                .setDescriptionLocalizations({ fr: 'Termine un giveaway en cours avant l\'heure.' })
                .addStringOption(o => o.setName('message_id').setDescription('Message ID of the giveaway')
.setDescriptionLocalizations({ fr: 'Identifiant du message du giveaway' }).setRequired(true)))
        .addSubcommand(sub =>
            sub.setName('reroll')
                .setDescription('Reroll winners for an ended giveaway.')
                .setDescriptionLocalizations({ fr: 'Retire au sort les gagnants d\'un giveaway terminé.' })
                .addStringOption(o => o.setName('message_id').setDescription('Message ID of the giveaway')
.setDescriptionLocalizations({ fr: 'Identifiant du message du giveaway' }).setRequired(true)))
        .addSubcommand(sub =>
            sub.setName('list')
                .setDescription('List active giveaways in this server.')
                .setDescriptionLocalizations({ fr: 'Liste les giveaways en cours sur ce serveur.' })),

    permissions: PermissionFlagsBits.ManageGuild,

    endGiveaway,
    rerollGiveaway,
    scheduleGiveawayEnd,

    async execute(interaction, client) {
        const sub = interaction.options.getSubcommand();

        if (sub === 'start') {
            const prize = interaction.options.getString('prize');
            const durationStr = interaction.options.getString('duration');
            const winnerCount = interaction.options.getInteger('winners') ?? 1;
            const requireRole = interaction.options.getRole('require_role');

            const ms = parseDuration(durationStr);
            if (!ms) return interaction.reply({ content: 'Durée invalide. Utilise des formats comme `10m`, `2h`, `1d`.', flags: MessageFlags.Ephemeral });
            if (ms < 10000) return interaction.reply({ content: 'La durée doit être d\'au moins 10 secondes.', flags: MessageFlags.Ephemeral });

            const endsAt = new Date(Date.now() + ms);

            await interaction.deferReply({ flags: MessageFlags.Ephemeral });

            const embed = giveawayEmbed(prize, interaction.user.id, endsAt, winnerCount, 0, false, [], requireRole?.id ?? null);
            const msg = await interaction.channel.send({ embeds: [embed], components: [entryRow(false)] });

            const giveaway = await GiveawaySchema.create({
                guildId: interaction.guild.id,
                channelId: interaction.channel.id,
                messageId: msg.id,
                hostId: interaction.user.id,
                prize,
                winnerCount,
                endsAt,
                requireRoleId: requireRole?.id ?? null,
            });

            scheduleGiveawayEnd(client, giveaway, ms);

            return interaction.editReply({ content: `Giveaway lancé ! [Aller au message](https://discord.com/channels/${interaction.guild.id}/${interaction.channel.id}/${msg.id})` });
        }

        if (sub === 'end') {
            const messageId = interaction.options.getString('message_id');
            const giveaway = await GiveawaySchema.findOne({ messageId, guildId: interaction.guild.id });

            if (!giveaway) return interaction.reply({ content: 'Aucun giveaway en cours avec cet identifiant de message.', flags: MessageFlags.Ephemeral });
            if (giveaway.ended) return interaction.reply({ content: 'Ce giveaway est déjà terminé.', flags: MessageFlags.Ephemeral });

            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            await endGiveaway(client, giveaway);
            return interaction.editReply({ content: 'Giveaway terminé et gagnant(s) sélectionné(s).' });
        }

        if (sub === 'reroll') {
            const messageId = interaction.options.getString('message_id');
            const giveaway = await GiveawaySchema.findOne({ messageId, guildId: interaction.guild.id });

            if (!giveaway) return interaction.reply({ content: 'Aucun giveaway trouvé avec cet identifiant de message.', flags: MessageFlags.Ephemeral });
            if (!giveaway.ended) return interaction.reply({ content: 'Ce giveaway n\'est pas encore terminé. Utilise d\'abord `/giveaway end`.', flags: MessageFlags.Ephemeral });

            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            await rerollGiveaway(client, giveaway);

            return interaction.editReply({ content: 'Nouveau tirage effectué.' });
        }

        if (sub === 'list') {
            const giveaways = await GiveawaySchema.find({ guildId: interaction.guild.id, ended: false }).sort({ endsAt: 1 });

            if (!giveaways.length) {
                return interaction.reply({ content: 'Aucun giveaway en cours sur ce serveur.', flags: MessageFlags.Ephemeral });
            }

            const lines = giveaways.map(g => {
                const jump = `https://discord.com/channels/${g.guildId}/${g.channelId}/${g.messageId}`;
                const timeLeft = formatTimeLeft(g.endsAt);
                const winners = g.winnerCount === 1 ? '1 winner' : `${g.winnerCount} winners`;
                return `• **${g.prize}** — ${winners} — ends in **${timeLeft}** — [Jump](${jump})`;
            });

            const embed = new EmbedBuilder()
                .setTitle('🎉 Giveaways en cours')
                .setColor(0xf1c40f)
                .setDescription(lines.join('\n'));

            return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
        }
    },
};
