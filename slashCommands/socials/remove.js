const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { removeAccount } = require('../../src/services/socials');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('socials-remove')
        .setDescription('Supprimer un compte TikTok ou Instagram surveillé')
        .setDescriptionLocalizations({ fr: 'Supprimer un compte TikTok ou Instagram surveillé' })
        .addStringOption((opt) =>
            opt
                .setName('platform')
                .setDescription('Plateforme')
                .setDescriptionLocalizations({ fr: 'Plateforme' })
                .setRequired(true)
                .addChoices(
                    { name: 'TikTok', value: 'tiktok' },
                    { name: 'Instagram', value: 'instagram' }
                )
        )
        .addStringOption((opt) =>
            opt
                .setName('username')
                .setDescription("Nom d'utilisateur (sans le @)")
                .setDescriptionLocalizations({ fr: "Nom d'utilisateur (sans le @)" })
                .setRequired(true)
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    permissions: PermissionFlagsBits.ManageGuild,
    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const platform = interaction.options.getString('platform', true);
        const username = interaction.options.getString('username', true).replace(/^@/, '').trim();
        const result = await removeAccount(interaction.guildId, platform, username);
        if (result.deletedCount === 0) {
            return interaction.editReply({ content: `Aucun compte ${platform} @${username} trouvé.` });
        }
        await interaction.editReply({ content: `Compte ${platform} @${username} supprimé.` });
    },
};
