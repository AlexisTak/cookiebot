const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { getGuildConfig } = require('../../utils/guildConfig');
const { createCase } = require('../../utils/cases');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('unmute')
        .setDescription('Unmute a member by removing the mute role.')
        .setDescriptionLocalizations({ fr: 'Démute un membre en lui retirant le rôle de mute.' })
        .addUserOption(option =>
            option.setName('user')
                .setDescription('The user to unmute')
                .setDescriptionLocalizations({ fr: 'Le membre à démute' })
                .setRequired(true))
        .addStringOption(option =>
            option.setName('reason')
                .setDescription('Reason for the unmute')
                .setDescriptionLocalizations({ fr: 'Raison du démute' })
                .setRequired(false))
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

    permissions: PermissionFlagsBits.ModerateMembers,

    async execute(interaction) {
        await interaction.deferReply();

        const target = interaction.options.getMember('user');
        const reason = interaction.options.getString('reason') ?? 'No reason provided';

        if (!target) {
            return interaction.editReply({ content: 'Ce membre n\'est pas sur ce serveur.' });
        }

        const guildData = await getGuildConfig(interaction.guild.id);

        if (!guildData?.muteRoleId) {
            return interaction.editReply({ content: 'Aucun rôle de mute défini. Utilise d\'abord `/setmuterole`.' });
        }

        const muteRole = interaction.guild.roles.cache.get(guildData.muteRoleId);

        if (!muteRole) {
            return interaction.editReply({ content: 'Le rôle de mute configuré n\'existe plus. Utilise `/setmuterole` pour en définir un nouveau.' });
        }

        if (!target.roles.cache.has(muteRole.id)) {
            return interaction.editReply({ content: 'Ce membre n\'est pas mute.' });
        }

        const [, modCase] = await Promise.all([
            target.roles.remove(muteRole, reason),
            createCase({ guildId: interaction.guild.id, type: 'unmute', userId: target.id, moderatorId: interaction.user.id, reason }),
        ]);
        return interaction.editReply({ content: `**${target.user.tag}** démute — raison : \`${reason}\` | Case #${modCase.caseId}` });
    },
};