const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const TriggerSchema = require('../../models/TriggerSchema');
const { invalidateTriggers } = require('../../utils/triggers');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('removetrigger')
        .setDescription('Remove a trigger word.')
        .setDescriptionLocalizations({ fr: 'Retire un mot déclencheur.' })
        .addStringOption(option =>
            option.setName('trigger')
                .setDescription('The trigger word to remove')
                .setDescriptionLocalizations({ fr: 'Le mot déclencheur à retirer' })
                .setRequired(true))
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

    permissions: PermissionFlagsBits.ManageMessages,

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const trigger = interaction.options.getString('trigger').toLowerCase();
        const result = await TriggerSchema.deleteOne({ guildId: interaction.guild.id, trigger });

        if (result.deletedCount === 0) {
            return interaction.editReply({ content: `Aucun déclencheur trouvé pour \`${trigger}\`.` });
        }

        invalidateTriggers(interaction.guild.id);
        return interaction.editReply({ content: `Déclencheur retiré \`${trigger}\`.` });
    },
};