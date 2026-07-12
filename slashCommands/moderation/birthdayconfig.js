const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const { updateGuildConfig } = require('../../utils/guildConfig');
const { DEFAULT_BIRTHDAY_MESSAGE } = require('../../utils/birthday');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('birthdayconfig')
        .setDescription('Configure birthday announcements for this server.')
        .setDescriptionLocalizations({ fr: 'Configure les annonces d\'anniversaire de ce serveur.' })
        .addSubcommand(sub =>
            sub.setName('set')
                .setDescription('Set the channel, message, and optional role for birthday announcements.')
                .setDescriptionLocalizations({ fr: 'Définit le salon, le message et le rôle facultatif des annonces d\'anniversaire.' })
                .addChannelOption(option =>
                    option.setName('channel')
                        .setDescription('The text channel to post birthday announcements in')
                        .setDescriptionLocalizations({ fr: 'Le salon textuel où publier les annonces d\'anniversaire' })
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(true))
                .addStringOption(option =>
                    option.setName('message')
                        .setDescription('Custom message. Use {user}, {server}, and {age} (age turned, if birth year was given).')
                        .setDescriptionLocalizations({ fr: 'Message personnalisé. Utilise {user}, {server} et {age} (âge atteint, si l\'année est connue).' })
                        .setRequired(false))
                .addRoleOption(option =>
                    option.setName('role')
                        .setDescription('Role to grant for the day (removed automatically the next day)')
                        .setDescriptionLocalizations({ fr: 'Rôle à accorder pour la journée (retiré automatiquement le lendemain)' })
                        .setRequired(false))
        )
        .addSubcommand(sub =>
            sub.setName('unset')
                .setDescription('Disable birthday announcements for this server.')
                .setDescriptionLocalizations({ fr: 'Désactive les annonces d\'anniversaire de ce serveur.' })
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    permissions: PermissionFlagsBits.ManageGuild,

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        if (sub === 'set') {
            const channel = interaction.options.getChannel('channel');
            const message = interaction.options.getString('message');
            const role = interaction.options.getRole('role');

            const fields = { birthdayChannelId: channel.id };
            if (message) fields.birthdayMessage = message;
            if (role) fields.birthdayRoleId = role.id;

            await updateGuildConfig(interaction.guild.id, fields);

            const preview = message ?? DEFAULT_BIRTHDAY_MESSAGE;
            return interaction.editReply({
                content: `Salon d'anniversaire défini sur ${channel}.\nMessage : \`${preview}\`${role ? `\nRole: ${role}` : ''}`,
            });
        }

        if (sub === 'unset') {
            await updateGuildConfig(interaction.guild.id, { birthdayChannelId: null, birthdayMessage: null, birthdayRoleId: null });

            return interaction.editReply({ content: 'Les annonces d\'anniversaire ont été désactivées.' });
        }
    },
};
