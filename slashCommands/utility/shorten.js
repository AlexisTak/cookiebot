const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const axios = require('axios');
const log = require('../../utils/log');
const logger = log.scope('shorten');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('shorten')
        .setDescription('Shortens a URL using is.gd.')
        .setDescriptionLocalizations({ fr: 'Raccourcit une URL avec is.gd.' })
        .addStringOption(option =>
            option.setName('url')
                .setDescription('The URL you want to shorten')
                .setDescriptionLocalizations({ fr: 'L\'URL que tu veux raccourcir' })
                .setRequired(true)),

    async execute(interaction) {
        const url = interaction.options.getString('url');

        let parsedUrl;
        try {
            parsedUrl = new URL(url);
        } catch {
            return interaction.reply({
                content: 'Cela ne ressemble pas à une URL valide. Pense à inclure `http://` ou `https://`.',
                flags: MessageFlags.Ephemeral,
            });
        }

        if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
            return interaction.reply({
                content: 'Seules les URL `http` et `https` sont prises en charge.',
                flags: MessageFlags.Ephemeral,
            });
        }

        await interaction.deferReply();

        try {
            const response = await axios.get('https://is.gd/create.php', {
                params: { format: 'json', url },
                timeout: 5000,
            });

            const shortUrl = response.data.shorturl;
            if (!shortUrl) {
                return interaction.editReply({ content: 'Impossible de raccourcir l\'URL. Le service l\'a peut-être refusée.', flags: MessageFlags.Ephemeral });
            }

            await interaction.editReply(`Here's your shortened URL:\n**${shortUrl}**\n\n> Original: <${url}>`);
        } catch (error) {
            logger.error('Error:', error);
            await interaction.editReply('Une erreur est survenue lors du raccourcissement de l\'URL. Réessaie plus tard.');
        }
    },
};