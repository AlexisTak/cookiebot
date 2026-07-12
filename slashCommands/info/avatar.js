const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('avatar')
        .setDescription("Shows a user's avatar.")
        .setDescriptionLocalizations({ fr: 'Affiche l\'avatar d\'un membre.' })
        .addSubcommand(sub =>
            sub.setName('global')
                .setDescription("Shows the user's global avatar")
                .setDescriptionLocalizations({ fr: 'Affiche l\'avatar global du membre' })
                .addUserOption(option =>
                    option.setName('user')
                        .setDescription('The user to show the avatar for')
                        .setDescriptionLocalizations({ fr: 'Le membre dont afficher l\'avatar' })
                        .setRequired(false)))
        .addSubcommand(sub =>
            sub.setName('server')
                .setDescription("Shows the user's server avatar")
                .setDescriptionLocalizations({ fr: 'Affiche l\'avatar de serveur du membre' })
                .addUserOption(option =>
                    option.setName('user')
                        .setDescription('The user to show the avatar for')
                        .setDescriptionLocalizations({ fr: 'Le membre dont afficher l\'avatar' })
                        .setRequired(true))),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();

        if (sub === 'global') {
            const user = interaction.options.getUser('user') || interaction.user;

            const embed = new EmbedBuilder()
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setTitle('Avatar global')
                .setAuthor({ name: user.tag, iconURL: user.displayAvatarURL({ dynamic: true }) })
                .setDescription(`[png](${user.displayAvatarURL({ size: 2048, extension: 'png' })}) | [jpg](${user.displayAvatarURL({ size: 2048, extension: 'jpg' })}) | [webp](${user.displayAvatarURL({ size: 2048, extension: 'webp' })})`)
                .setImage(user.displayAvatarURL({ dynamic: true, size: 4096 }))
                .setFooter({ text: `Demandé par ${interaction.user.tag}`, iconURL: interaction.user.displayAvatarURL() })
                .setTimestamp();

            return interaction.reply({ embeds: [embed], allowedMentions: { repliedUser: false } });
        }

        if (sub === 'server') {
            const user = interaction.options.getUser('user');
            const member = interaction.guild.members.cache.get(user.id);

            if (!member) {
                return interaction.reply({ content: 'Ce membre n\'est pas sur ce serveur.', flags: MessageFlags.Ephemeral });
            }

            const serverAvatar = member.avatarURL({ dynamic: true, size: 4096 });
            if (!serverAvatar) {
                return interaction.reply({ content: 'Ce membre n\'a pas d\'avatar propre à ce serveur.', flags: MessageFlags.Ephemeral });
            }

            const embed = new EmbedBuilder()
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setTitle('Avatar du serveur')
                .setAuthor({ name: user.tag, iconURL: user.displayAvatarURL({ dynamic: true }) })
                .setDescription(`[png](${member.avatarURL({ size: 2048, extension: 'png' })}) | [jpg](${member.avatarURL({ size: 2048, extension: 'jpg' })}) | [webp](${member.avatarURL({ size: 2048, extension: 'webp' })})`)
                .setImage(serverAvatar)
                .setFooter({ text: `Demandé par ${interaction.user.tag}`, iconURL: interaction.user.displayAvatarURL() })
                .setTimestamp();

            return interaction.reply({ embeds: [embed], allowedMentions: { repliedUser: false } });
        }
    },
};
