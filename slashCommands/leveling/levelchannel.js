const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const { updateGuildConfig } = require('../../utils/guildConfig');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('levelchannel')
        .setDescription('Set or reset the channel where level-up announcements are posted.')
        .setDescriptionLocalizations({ fr: 'Définit ou réinitialise le salon où sont publiées les annonces de passage de niveau.' })
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(sub =>
            sub.setName('set')
                .setDescription('Send level-up announcements to a specific channel.')
                .setDescriptionLocalizations({ fr: 'Envoie les annonces de passage de niveau dans un salon précis.' })
                .addChannelOption(o =>
                    o.setName('channel')
                        .setDescription('Channel to post level-up messages in.')
                        .setDescriptionLocalizations({ fr: 'Salon où publier les messages de passage de niveau.' })
                        .addChannelTypes(ChannelType.GuildText)
                        .setRequired(true)))
        .addSubcommand(sub =>
            sub.setName('reset')
                .setDescription('Remove the dedicated level-up channel (announcements post where the user chatted).')
                .setDescriptionLocalizations({ fr: 'Retire le salon dédié aux passages de niveau (les annonces sont publiées là où le membre a écrit).' })),

    permissions: PermissionFlagsBits.ManageGuild,

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const sub = interaction.options.getSubcommand();

        if (sub === 'set') {
            const channel = interaction.options.getChannel('channel');
            await updateGuildConfig(interaction.guild.id, { levelUpChannelId: channel.id });
            return interaction.editReply({ content: `Les annonces de passage de niveau seront désormais publiées dans ${channel}.` });
        }

        if (sub === 'reset') {
            await updateGuildConfig(interaction.guild.id, { levelUpChannelId: null });
            return interaction.editReply({ content: 'Les annonces de passage de niveau seront désormais publiées là où le membre a écrit.' });
        }
    },
};
