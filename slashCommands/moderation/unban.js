const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { createCase } = require('../../utils/cases');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('unban')
        .setDescription('Unban a user from the server.')
        .setDescriptionLocalizations({ fr: 'Débannit un membre du serveur.' })
        .addStringOption(option =>
            option.setName('user_id')
                .setDescription('The ID of the user to unban')
                .setDescriptionLocalizations({ fr: 'Identifiant du membre à débannir' })
                .setRequired(true))
        .addStringOption(option =>
            option.setName('reason')
                .setDescription('Reason for the unban')
                .setDescriptionLocalizations({ fr: 'Raison du débannissement' })
                .setRequired(false))
        .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),

    permissions: PermissionFlagsBits.BanMembers,

    async execute(interaction) {
        const userId = interaction.options.getString('user_id');
        const reason = interaction.options.getString('reason') ?? 'No reason provided';

        let ban;
        try {
            ban = await interaction.guild.bans.fetch(userId);
        } catch {
            return interaction.reply({ content: 'Ce membre n\'est pas banni.', flags: MessageFlags.Ephemeral });
        }

        const [, modCase] = await Promise.all([
            interaction.guild.members.unban(userId, reason),
            createCase({ guildId: interaction.guild.id, type: 'unban', userId, moderatorId: interaction.user.id, reason }),
        ]);
        return interaction.reply({ content: `**${ban.user.tag}** débanni — raison : \`${reason}\` | Case #${modCase.caseId}` });
    },
};