const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const WarnSchema = require('../../models/WarnSchema');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('clearwarnings')
        .setDescription('Clear all warnings for a member.')
        .setDescriptionLocalizations({ fr: 'Efface tous les avertissements d\'un membre.' })
        .addUserOption(option =>
            option.setName('user')
                .setDescription('The user to clear warnings for')
                .setDescriptionLocalizations({ fr: 'Le membre dont les avertissements doivent être effacés' })
                .setRequired(true))
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

    permissions: PermissionFlagsBits.ModerateMembers,

    async execute(interaction) {
        await interaction.deferReply();

        const target = interaction.options.getUser('user');
        const result = await WarnSchema.deleteMany({ guildId: interaction.guild.id, userId: target.id });

        if (result.deletedCount === 0) {
            return interaction.editReply({ content: `**${target.tag}** n'a aucun avertissement à effacer.` });
        }

        return interaction.editReply({ content: `**${result.deletedCount}** avertissement${result.deletedCount === 1 ? '' : 's'} effacé${result.deletedCount === 1 ? '' : 's'} pour **${target.tag}**.` });
    },
};