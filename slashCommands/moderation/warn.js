const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const WarnSchema = require('../../models/WarnSchema');
const { getGuildConfig } = require('../../utils/guildConfig');
const { checkWarnThresholds } = require('../../utils/warnThresholds');
const { createCase } = require('../../utils/cases');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('warn')
        .setDescription('Issue a warning to a member.')
        .setDescriptionLocalizations({ fr: 'Donne un avertissement à un membre.' })
        .addUserOption(option =>
            option.setName('user')
                .setDescription('The user to warn')
                .setDescriptionLocalizations({ fr: 'Le membre à avertir' })
                .setRequired(true))
        .addStringOption(option =>
            option.setName('reason')
                .setDescription('Reason for the warning')
                .setDescriptionLocalizations({ fr: 'Raison de l\'avertissement' })
                .setRequired(false))
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

    permissions: PermissionFlagsBits.ModerateMembers,

    async execute(interaction) {
        const target = interaction.options.getMember('user');
        const reason = interaction.options.getString('reason') ?? 'No reason provided';

        if (!target) {
            return interaction.reply({ content: 'Ce membre n\'est pas sur ce serveur.', flags: MessageFlags.Ephemeral });
        }

        if (target.id === interaction.user.id) {
            return interaction.reply({ content: 'Tu ne peux pas t\'avertir toi-même.', flags: MessageFlags.Ephemeral });
        }

        if (target.id === interaction.guild.ownerId) {
            return interaction.reply({ content: 'Tu ne peux pas avertir le propriétaire du serveur.', flags: MessageFlags.Ephemeral });
        }

        if (interaction.member.roles.highest.position <= target.roles.highest.position) {
            return interaction.reply({ content: 'Tu ne peux pas avertir quelqu\'un dont le rôle est égal ou supérieur au tien.', flags: MessageFlags.Ephemeral });
        }

        await WarnSchema.create({
            guildId: interaction.guild.id,
            userId: target.id,
            moderatorId: interaction.user.id,
            reason,
        });

        const [totalWarnings, guildData, modCase] = await Promise.all([
            WarnSchema.countDocuments({ guildId: interaction.guild.id, userId: target.id }),
            getGuildConfig(interaction.guild.id),
            createCase({ guildId: interaction.guild.id, type: 'warn', userId: target.id, moderatorId: interaction.user.id, reason }),
        ]);

        await target.user.send(
            `You have received a warning in **${interaction.guild.name}**.\n**Reason:** ${reason}\n**Total warnings:** ${totalWarnings}`
        ).catch(() => {});

        await checkWarnThresholds(interaction.guild, target, totalWarnings, guildData);

        return interaction.reply({ content: `**${target.user.tag}** averti (avertissement n°${totalWarnings}) — raison : \`${reason}\` | Case #${modCase.caseId}` });
    },
};