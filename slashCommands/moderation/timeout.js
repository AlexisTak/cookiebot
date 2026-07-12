const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { createCase } = require('../../utils/cases');

const DURATION_CHOICES = [
    { name: '60 seconds', value: 60 },
    { name: '5 minutes', value: 300 },
    { name: '10 minutes', value: 600 },
    { name: '1 hour', value: 3600 },
    { name: '1 day', value: 86400 },
    { name: '1 week', value: 604800 },
];

module.exports = {
    data: new SlashCommandBuilder()
        .setName('timeout')
        .setDescription('Manage member timeouts.')
        .setDescriptionLocalizations({ fr: 'Gère les exclusions temporaires des membres.' })
        .addSubcommand(sub =>
            sub.setName('add')
                .setDescription('Timeout a member, preventing them from sending messages.')
                .setDescriptionLocalizations({ fr: 'Exclut temporairement un membre, l\'empêchant d\'envoyer des messages.' })
                .addUserOption(option =>
                    option.setName('user')
                        .setDescription('The user to timeout')
                        .setDescriptionLocalizations({ fr: 'Le membre à exclure temporairement' })
                        .setRequired(true))
                .addIntegerOption(option =>
                    option.setName('duration')
                        .setDescription('Timeout duration')
                        .setDescriptionLocalizations({ fr: 'Durée de l\'exclusion' })
                        .setRequired(true)
                        .addChoices(...DURATION_CHOICES))
                .addStringOption(option =>
                    option.setName('reason')
                        .setDescription('Reason for the timeout')
                        .setDescriptionLocalizations({ fr: 'Raison de l\'exclusion temporaire' })
                        .setRequired(false))
        )
        .addSubcommand(sub =>
            sub.setName('edit')
                .setDescription('Change the duration of an active timeout.')
                .setDescriptionLocalizations({ fr: 'Modifie la durée d\'une exclusion temporaire en cours.' })
                .addUserOption(option =>
                    option.setName('user')
                        .setDescription('The timed-out user')
                        .setDescriptionLocalizations({ fr: 'Le membre exclu temporairement' })
                        .setRequired(true))
                .addIntegerOption(option =>
                    option.setName('duration')
                        .setDescription('New timeout duration')
                        .setDescriptionLocalizations({ fr: 'Nouvelle durée d\'exclusion' })
                        .setRequired(true)
                        .addChoices(...DURATION_CHOICES))
                .addStringOption(option =>
                    option.setName('reason')
                        .setDescription('Reason for the change')
                        .setDescriptionLocalizations({ fr: 'Raison de la modification' })
                        .setRequired(false))
        )
        .addSubcommand(sub =>
            sub.setName('remove')
                .setDescription('Remove an active timeout from a member.')
                .setDescriptionLocalizations({ fr: 'Retire l\'exclusion temporaire en cours d\'un membre.' })
                .addUserOption(option =>
                    option.setName('user')
                        .setDescription('The timed-out user')
                        .setDescriptionLocalizations({ fr: 'Le membre exclu temporairement' })
                        .setRequired(true))
                .addStringOption(option =>
                    option.setName('reason')
                        .setDescription('Reason for the removal')
                        .setDescriptionLocalizations({ fr: 'Raison du retrait' })
                        .setRequired(false))
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

    permissions: PermissionFlagsBits.ModerateMembers,

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        const target = interaction.options.getMember('user');
        const reason = interaction.options.getString('reason') ?? 'No reason provided';

        if (!target) {
            return interaction.reply({ content: 'Ce membre n\'est pas sur ce serveur.', flags: MessageFlags.Ephemeral });
        }

        if (interaction.member.roles.highest.position <= target.roles.highest.position) {
            return interaction.reply({ content: 'Tu ne peux pas gérer l\'exclusion de quelqu\'un dont le rôle est égal ou supérieur au tien.', flags: MessageFlags.Ephemeral });
        }

        if (!target.moderatable) {
            return interaction.reply({ content: 'Je ne peux pas gérer ce membre\'s timeout (check my role position).', flags: MessageFlags.Ephemeral });
        }

        if (sub === 'add' || sub === 'edit') {
            if (sub === 'edit' && !target.isCommunicationDisabled()) {
                return interaction.reply({ content: 'Ce membre n\'a pas d\'exclusion en cours. Utilise plutôt `/timeout add`.', flags: MessageFlags.Ephemeral });
            }

            const duration = interaction.options.getInteger('duration');
            const durationLabel = DURATION_CHOICES.find(c => c.value === duration)?.name ?? `${duration}s`;
            const untilTs = Math.floor((Date.now() + duration * 1000) / 1000);

            const [, modCase] = await Promise.all([
                target.timeout(duration * 1000, reason),
                createCase({ guildId: interaction.guild.id, type: 'timeout', userId: target.id, moderatorId: interaction.user.id, reason, duration: durationLabel }),
            ]);

            const verb = sub === 'add' ? 'Timed out' : 'Updated timeout for';
            return interaction.reply({ content: `${verb} **${target.user.tag}** jusqu'à <t:${untilTs}:R> — raison : \`${reason}\` | Case #${modCase.caseId}` });
        }

        if (sub === 'remove') {
            if (!target.isCommunicationDisabled()) {
                return interaction.reply({ content: 'Ce membre n\'a pas d\'exclusion en cours.', flags: MessageFlags.Ephemeral });
            }

            const [, modCase] = await Promise.all([
                target.timeout(null, reason),
                createCase({ guildId: interaction.guild.id, type: 'timeout_remove', userId: target.id, moderatorId: interaction.user.id, reason }),
            ]);
            return interaction.reply({ content: `Exclusion retirée à **${target.user.tag}** — raison : \`${reason}\` | Case #${modCase.caseId}` });
        }
    },
};
