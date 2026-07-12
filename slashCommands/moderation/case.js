const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, MessageFlags } = require('discord.js');
const CaseSchema = require('../../models/CaseSchema');

const TYPE_LABELS = {
    warn: '⚠️ Warn',
    kick: '👢 Kick',
    ban: '🔨 Ban',
    mute: '🔇 Mute',
    timeout: '⏱️ Timeout',
    timeout_remove: '✅ Timeout Removed',
    unban: '✅ Unban',
    unmute: '✅ Unmute',
};

module.exports = {
    data: new SlashCommandBuilder()
        .setName('case')
        .setDescription('Look up a moderation case.')
        .setDescriptionLocalizations({ fr: 'Consulte une sanction de modération.' })
        .addSubcommand(sub =>
            sub.setName('lookup')
                .setDescription('View a specific case by ID.')
                .setDescriptionLocalizations({ fr: 'Affiche une sanction précise par son identifiant.' })
                .addIntegerOption(opt =>
                    opt.setName('id')
                        .setDescription('The case ID')
                        .setDescriptionLocalizations({ fr: 'L\'identifiant de la sanction' })
                        .setRequired(true)
                        .setMinValue(1))
        )
        .addSubcommand(sub =>
            sub.setName('history')
                .setDescription("View a user's case history.")
                .setDescriptionLocalizations({ fr: 'Affiche l\'historique des sanctions d\'un membre.' })
                .addUserOption(opt =>
                    opt.setName('user')
                        .setDescription('The user to look up')
                        .setDescriptionLocalizations({ fr: 'Le membre à consulter' })
                        .setRequired(true))
        )
        .addSubcommand(sub =>
            sub.setName('delete')
                .setDescription('Delete a case by ID.')
                .setDescriptionLocalizations({ fr: 'Supprime une sanction par son identifiant.' })
                .addIntegerOption(opt =>
                    opt.setName('id')
                        .setDescription('The case ID to delete')
                        .setDescriptionLocalizations({ fr: 'L\'identifiant de la sanction à supprimer' })
                        .setRequired(true)
                        .setMinValue(1))
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

    permissions: PermissionFlagsBits.ModerateMembers,

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();

        if (sub === 'lookup') {
            const caseId = interaction.options.getInteger('id');
            const modCase = await CaseSchema.findOne({ guildId: interaction.guild.id, caseId });

            if (!modCase) {
                return interaction.reply({ content: `Aucune sanction n°${caseId} sur ce serveur.`, flags: MessageFlags.Ephemeral });
            }

            const embed = new EmbedBuilder()
                .setTitle(`Sanction n°${modCase.caseId} — ${TYPE_LABELS[modCase.type] ?? modCase.type}`)
                .addFields(
                    { name: 'User', value: `<@${modCase.userId}> (\`${modCase.userId}\`)`, inline: true },
                    { name: 'Moderator', value: `<@${modCase.moderatorId}>`, inline: true },
                    { name: 'Reason', value: modCase.reason },
                )
                .setTimestamp(modCase.createdAt)
                .setColor(0x5865f2);

            if (modCase.duration) embed.addFields({ name: 'Duration', value: modCase.duration, inline: true });

            return interaction.reply({ embeds: [embed] });
        }

        if (sub === 'history') {
            const target = interaction.options.getUser('user');
            const cases = await CaseSchema.find({ guildId: interaction.guild.id, userId: target.id }).sort({ caseId: -1 }).limit(10).lean();

            if (!cases.length) {
                return interaction.reply({ content: `Aucune sanction trouvée pour **${target.tag}**.`, flags: MessageFlags.Ephemeral });
            }

            const lines = cases.map(c => {
                const label = TYPE_LABELS[c.type] ?? c.type;
                const ts = Math.floor(new Date(c.createdAt).getTime() / 1000);
                return `**#${c.caseId}** ${label} — <t:${ts}:d> — ${c.reason}`;
            });

            const embed = new EmbedBuilder()
                .setTitle(`Historique des sanctions de ${target.tag}`)
                .setDescription(lines.join('\n'))
                .setColor(0x5865f2)
                .setFooter({ text: `Showing up to 10 most recent cases` });

            return interaction.reply({ embeds: [embed] });
        }

        if (sub === 'delete') {
            const caseId = interaction.options.getInteger('id');
            const deleted = await CaseSchema.findOneAndDelete({ guildId: interaction.guild.id, caseId });

            if (!deleted) {
                return interaction.reply({ content: `Aucune sanction n°${caseId} sur ce serveur.`, flags: MessageFlags.Ephemeral });
            }

            return interaction.reply({ content: `Sanction n°${caseId} supprimée (${TYPE_LABELS[deleted.type] ?? deleted.type} sur <@${deleted.userId}>).` });
        }
    },
};
