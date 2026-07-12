const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, ChannelType } = require('discord.js');
const { setChannel } = require('../../src/services/socials');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('socials-setup')
        .setDescription('Configure le salon où le bot enverra les notifications TikTok/Instagram')
        .setDescriptionLocalizations({ fr: 'Configure le salon où le bot enverra les notifications TikTok/Instagram' })
        .addChannelOption((opt) =>
            opt
                .setName('channel')
                .setDescription('Salon de notification')
                .addChannelTypes(ChannelType.GuildText)
                .setRequired(true)
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    permissions: PermissionFlagsBits.ManageGuild,
    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const channel = interaction.options.getChannel('channel', true);
        await setChannel(interaction.guildId, channel.id);
        await interaction.editReply({
            content: `Salon de notification configuré sur ${channel}. Tu peux maintenant ajouter des comptes avec /socials add.`,
        });
    },
};
