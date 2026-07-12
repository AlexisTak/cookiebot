const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('userinfo')
        .setDescription('Shows detailed information about a user.')
        .setDescriptionLocalizations({ fr: 'Affiche des informations détaillées sur un membre.' })
        .addUserOption(option =>
            option.setName('user')
                .setDescription('The user to look up')
                .setDescriptionLocalizations({ fr: 'Le membre à consulter' })
                .setRequired(false)),

    async execute(interaction) {
        // Three Discord round trips below, one of which fetches the *entire* member
        // list to compute the join rank. On a large guild that alone can outlast the
        // 3s deadline, so acknowledge first.
        await interaction.deferReply();

        const user = interaction.options.getUser('user') || interaction.user;
        const fetchedUser = await user.fetch();
        const member = await interaction.guild?.members.fetch(user.id).catch(() => null);

        const createdAt = `<t:${Math.floor(user.createdTimestamp / 1000)}:D>`;
        const joinedAt = member ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:D>` : 'N/A';

        const roles = member
            ? member.roles.cache
                .filter(r => r.id !== interaction.guild.id)
                .sort((a, b) => b.position - a.position)
                .map(r => `${r}`)
                .join(', ') || 'None'
            : 'N/A';

        const flags = fetchedUser.flags?.toArray();
        const badges = flags?.length ? flags.map(f => f.replace(/_/g, ' ')).join(', ') : 'None';

        const voiceChannel = member?.voice?.channel;
        const voiceLine = voiceChannel
            ? `${voiceChannel} ${member.voice.mute ? '🔇' : ''}${member.voice.deaf ? '🔕' : ''}`.trim()
            : 'Not in a voice channel';

        const boostingSince = member?.premiumSinceTimestamp
            ? `<t:${Math.floor(member.premiumSinceTimestamp / 1000)}:D>`
            : null;

        const joinPosition = member
            ? await interaction.guild.members.fetch()
                .then(members => members
                    .sort((a, b) => a.joinedTimestamp - b.joinedTimestamp)
                    .map(m => m.id)
                    .indexOf(user.id) + 1)
                .catch(() => null)
            : null;

        const embed = new EmbedBuilder()
            .setColor(fetchedUser.accentColor ?? Math.floor(Math.random() * 0xFFFFFF))
            .setTitle(user.tag)
            .setThumbnail(member?.displayAvatarURL({ dynamic: true, size: 256 }) ?? user.displayAvatarURL({ dynamic: true, size: 256 }))
            .addFields(
                // Row 1
                { name: '🆔 User ID', value: `\`${user.id}\``, inline: true },
                { name: '🤖 Bot', value: user.bot ? '✅' : '❌', inline: true },
                { name: '🏅 Badges', value: `\`${badges}\``, inline: true },
                // Row 2
                { name: '📅 Account Created', value: createdAt, inline: true },
                { name: '📥 Joined Server', value: joinedAt, inline: true },
                { name: '📊 Join Position', value: `\`${joinPosition ? `#${joinPosition}` : 'N/A'}\``, inline: true },
                // Row 3
                { name: '🏷️ Nickname', value: `\`${member?.nickname ?? 'None'}\``, inline: true },
                { name: '💎 Boosting', value: boostingSince ? `Since ${boostingSince}` : '`Not boosting`', inline: true },
                { name: '🎤 Voice', value: member?.voice?.channel ? voiceLine : '`None`', inline: true },
                // Row 4
                { name: `🎭 Roles [${member?.roles.cache.size - 1 || 0}]`, value: roles === 'None' ? '`None`' : roles, inline: true },
            )
            .setFooter({ text: `Demandé par ${interaction.user.tag}`, iconURL: interaction.user.displayAvatarURL() })
            .setTimestamp();

        if (fetchedUser.banner) {
            embed.setImage(fetchedUser.bannerURL({ size: 1024 }));
        }

        await interaction.editReply({ embeds: [embed], allowedMentions: { repliedUser: false } });
    },
};
