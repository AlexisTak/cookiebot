const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const TriggerSchema = require('../../models/TriggerSchema');
const { invalidateTriggers } = require('../../utils/triggers');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('addtrigger')
        .setDescription('Add a trigger word and the bot\'s response to it.')
        .setDescriptionLocalizations({ fr: 'Ajoute un mot déclencheur et la réponse du bot associée.' })
        .addStringOption(option =>
            option.setName('trigger')
                .setDescription('The word that triggers the response')
                .setDescriptionLocalizations({ fr: 'Le mot qui déclenche la réponse' })
                .setRequired(true))
        .addStringOption(option =>
            option.setName('response')
                .setDescription('What the bot replies with')
                .setDescriptionLocalizations({ fr: 'Ce que le bot répond' })
                .setRequired(true))
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

    permissions: PermissionFlagsBits.ManageMessages,

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const trigger = interaction.options.getString('trigger').toLowerCase();
        const response = interaction.options.getString('response');

        const existing = await TriggerSchema.findOne({ guildId: interaction.guild.id, trigger });
        if (existing) {
            return interaction.editReply({ content: `Un déclencheur pour \`${trigger}\` already exists. Remove it first with \`/removetrigger\`.` });
        }

        await TriggerSchema.create({ guildId: interaction.guild.id, trigger, response });
        invalidateTriggers(interaction.guild.id);
        return interaction.editReply({ content: `Déclencheur ajouté : \`${trigger}\` → ${response}` });
    },
};