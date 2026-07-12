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
        const reason = interaction.options.getString('reason') ?? 'Aucune raison fournie';

        // Fetching the ban list, unbanning and allocating a case number are three
        // round trips (Discord, Discord, Mongo). Deferring keeps the interaction alive
        // past the 3s deadline.
        await interaction.deferReply();

        let ban;
        try {
            ban = await interaction.guild.bans.fetch(userId);
        } catch {
            return interaction.editReply({ content: 'Ce membre n\'est pas banni.' });
        }

        const [, modCase] = await Promise.all([
            interaction.guild.members.unban(userId, reason),
            createCase({ guildId: interaction.guild.id, type: 'unban', userId, moderatorId: interaction.user.id, reason }),
        ]);
        return interaction.editReply({ content: `**${ban.user.tag}** débanni — raison : \`${reason}\` | Sanction #${modCase.caseId}` });
    },
};