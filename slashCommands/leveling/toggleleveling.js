const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { ensureGuildConfig, invalidateGuildConfig } = require('../../utils/guildConfig');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('toggleleveling')
        .setDescription('Enable or disable the XP leveling system for this server.')
        .setDescriptionLocalizations({ fr: 'Active ou désactive le système de niveaux XP de ce serveur.' })
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    permissions: PermissionFlagsBits.Administrator,

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const { guild } = interaction;

        const guildData = await ensureGuildConfig(guild.id);

        guildData.levelingEnabled = !guildData.levelingEnabled;
        await guildData.save();
        // save() bypasses updateGuildConfig, so drop the cached snapshot by hand.
        invalidateGuildConfig(guild.id);

        const status = guildData.levelingEnabled ? '**activé**' : '**désactivé**';
        return interaction.editReply({ content: `Le système de niveaux est désormais ${status} sur **${guild.name}**.` });
    },
};