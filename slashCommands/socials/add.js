const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { addAccount } = require('../../src/services/socials');
const { getGuildConfig } = require('../../utils/guildConfig');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('socials-add')
        .setDescription('Ajouter un compte TikTok ou Instagram à surveiller')
        .setDescriptionLocalizations({ fr: 'Ajouter un compte TikTok ou Instagram à surveiller' })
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

        if (!username) {
            return interaction.editReply({ content: 'Username invalide.' });
        }

        const cfg = await getGuildConfig(interaction.guildId);
        if (!cfg.socials || !cfg.socials.channelId) {
            return interaction.editReply({
                content: "Configure d'abord le salon de notification avec /socials-setup.",
            });
        }

        await addAccount(interaction.guildId, platform, username, interaction.user.id);
        await interaction.editReply({
            content: `Compte ${platform} @${username} ajouté. Le bot vérifiera toutes les 5 minutes.`,
        });
    },
};
