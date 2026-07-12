const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const TriggerSchema = require('../../models/TriggerSchema');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('triggers')
        .setDescription('List all trigger words configured for this server.')
        .setDescriptionLocalizations({ fr: 'Liste tous les mots déclencheurs configurés sur ce serveur.' })
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

    permissions: PermissionFlagsBits.ManageMessages,
        
    async execute(interaction) {
        await interaction.deferReply();

        const triggers = await TriggerSchema.find({ guildId: interaction.guild.id });

        if (triggers.length === 0) {
            return interaction.editReply({ content: 'Aucun déclencheur configuré. Ajoutes-en un avec `/addtrigger`.' });
        }

        const embed = new EmbedBuilder()
            .setTitle(`Déclencheurs de ${interaction.guild.name}`)
            .setColor(0x5865F2)
            .setDescription(
                triggers.map((t, i) => `**${i + 1}.** \`${t.trigger}\` → ${t.response}`).join('\n')
            )
            .setFooter({ text: `${triggers.length} trigger${triggers.length === 1 ? '' : 's'} total` });

        return interaction.editReply({ embeds: [embed] });
    },
};