const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { createCase } = require('../../utils/cases');
const log = require('../../utils/log');
const logger = log.scope('kick');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('kick')
        .setDescription('Kick a member from the server')
        .setDescriptionLocalizations({ fr: 'Expulse un membre du serveur' })
        .addUserOption(option =>
            option.setName('user')
                .setDescription('The user to kick')
                .setDescriptionLocalizations({ fr: 'Le membre à expulser' })
                .setRequired(true))
        .addStringOption(option =>
            option.setName('reason')
                .setDescription('Reason for the kick')
                .setDescriptionLocalizations({ fr: 'Raison de l\'expulsion' })
                .setRequired(false))
        .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers),

    permissions: PermissionFlagsBits.KickMembers,

    async execute(interaction) {
        try {
            const target = interaction.options.getMember('user');
            const reason = interaction.options.getString('reason') ?? 'No reason provided';

            if (!target) {
                return interaction.reply({ content: 'Ce membre n\'est pas sur ce serveur.', flags: MessageFlags.Ephemeral });
            }

            if (interaction.member.roles.highest.position <= target.roles.highest.position) {
                return interaction.reply({ content: 'Tu ne peux pas expulser quelqu\'un dont le rôle est égal ou supérieur au tien.', flags: MessageFlags.Ephemeral });
            }

            if (!target.kickable) {
                return interaction.reply({ content: 'Je ne peux pas expulser ce membre (vérifie la position de mon rôle).', flags: MessageFlags.Ephemeral });
            }

            const [, modCase] = await Promise.all([
                target.kick(reason),
                createCase({ guildId: interaction.guild.id, type: 'kick', userId: target.id, moderatorId: interaction.user.id, reason }),
            ]);
            return interaction.reply({ content: `**${target.user.tag}** expulsé — raison : \`${reason}\` | Case #${modCase.caseId}` });
        } catch (err) {
            logger.error('Error:', err);
            const method = interaction.replied || interaction.deferred ? 'editReply' : 'reply';
            await interaction[method]({ content: 'Une erreur est survenue en tentant d\'expulser ce membre.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
    },
};