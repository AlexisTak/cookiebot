const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('invite')
        .setDescription('Generate a 7-day invite link for this server.')
        .setDescriptionLocalizations({ fr: 'Génère un lien d\'invitation de 7 jours pour ce serveur.' }),

    async execute(interaction) {
        const invite = await interaction.channel.createInvite({
            maxAge: 7 * 24 * 60 * 60,
            maxUses: 0,
            reason: `Demandé par ${interaction.user.tag}`,
        });

        const embed = new EmbedBuilder()
            .setTitle(`Invitation vers ${interaction.guild.name}`)
            .setDescription(`[Clique ici pour rejoindre](${invite.url})\n\nOu copie le lien ci-dessous :`)
            .addFields({ name: '🔗 Invite Link', value: `\`\`\`${invite.url}\`\`\`` })
            .addFields({ name: '⏳ Expires', value: '7 days', inline: true }, { name: '🔢 Max Uses', value: 'Unlimited', inline: true })
            .setColor(Math.floor(Math.random() * 0xFFFFFF))
            .setThumbnail(interaction.guild.iconURL())
            .setTimestamp();

        await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    },
};
