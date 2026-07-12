const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { updateGuildConfig } = require('../../utils/guildConfig');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('setmuterole')
        .setDescription('Set the role to assign when a member is muted.')
        .setDescriptionLocalizations({ fr: 'Définit le rôle à attribuer lorsqu\'un membre est mute.' })
        .addRoleOption(option =>
            option.setName('role')
                .setDescription('The muted role')
                .setDescriptionLocalizations({ fr: 'Le rôle de mute' })
                .setRequired(true))
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    permissions: PermissionFlagsBits.ManageGuild,

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const role = interaction.options.getRole('role');

        await updateGuildConfig(interaction.guild.id, { muteRoleId: role.id });

        return interaction.editReply({ content: `Rôle de mute défini sur ${role}.` });
    },
};