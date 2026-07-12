const { EmbedBuilder } = require('discord.js');

const PLATFORM_COLOR = {
    tiktok: 0x000000,
    instagram: 0xe1306c,
};

const PLATFORM_LABEL = {
    tiktok: 'TikTok',
    instagram: 'Instagram',
};

const PLATFORM_AUTHOR_ICON = {
    tiktok: 'https://sf16-website-login.neutral.ttwstatic.com/obj/tiktok_web_login_static/tiktok/static/images/logo-whole-food.png',
    instagram: 'https://www.instagram.com/static/images/ico/apple-touch-icon-180x180-precomposed.png',
};

function truncate(text, max) {
    if (!text) return '';
    if (text.length <= max) return text;
    return text.slice(0, max) + '…';
}

function buildSocialEmbed(post, account) {
    const { platform, username } = account;
    const link = post.webpage_url || post.url;

    const embed = new EmbedBuilder()
        .setAuthor({
            name: `@${username}`,
            iconURL: PLATFORM_AUTHOR_ICON[platform],
        })
        .setTitle(truncate(post.title || 'New post', 79))
        .setURL(link)
        .setDescription(truncate(post.description || post.title || '', 1023))
        .setColor(PLATFORM_COLOR[platform] || 0x000000)
        .setFooter({ text: PLATFORM_LABEL[platform] || platform });

    if (post.thumbnail) {
        try {
            embed.setImage(post.thumbnail);
        } catch (_) {
            // invalid URL — skip the image rather than failing the whole embed
        }
    }

    if (post.timestamp) {
        embed.setTimestamp(new Date(post.timestamp * 1000));
    } else {
        embed.setTimestamp(new Date());
    }

    return embed;
}

module.exports = { buildSocialEmbed, truncate };
