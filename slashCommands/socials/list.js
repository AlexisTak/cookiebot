const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { getAccounts } = require('../../src/services/socials');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('socials-list')
        .setDescription('Lister les comptes TikTok/Instagram surveillés sur ce serveur')
        .setDescriptionLocalizations({ fr: 'Lister les comptes TikTok/Instagram surveillés sur ce serveur' })
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    permissions: PermissionFlagsBits.ManageGuild,
    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const accounts = await getAccounts(interaction.guildId);
        if (accounts.length === 0) {
            return interaction.editReply({ content: 'Aucun compte surveillé. Utilise `/socials-add` pour commencer.' });
        }
        const lines = accounts.map((a) => `- **${a.platform}** @${a.username} ${a.lastPostId ? `(dernier post: ${a.lastPostId})` : '(pas encore vérifié)'}`);
        await interaction.editReply({ content: `Comptes surveillés :\n${lines.join('\n')}` });
    },
};
