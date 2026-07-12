const axios = require('axios');
const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ComponentType, MessageFlags } = require('discord.js');
const log = require('../../utils/log');
const logger = log.scope('weather');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('weather')
        .setDescription('Shows weather for a city (Visible to everyone)')
        .setDescriptionLocalizations({ fr: 'Affiche la météo d\'une ville (visible par tout le monde)' })
        .addStringOption(option =>
            option.setName('location')
                .setDescription('City name (e.g., Athens)')
                .setDescriptionLocalizations({ fr: 'Nom de la ville (ex. Athènes)' })
                .setRequired(true)),

    async execute(interaction) {
        const location = interaction.options.getString('location');
        const apiKey = process.env.WEATHER_API_KEY;

        // Two OpenWeatherMap round trips, each allowed 5s — well past Discord's 3s
        // deadline for a first response. Deferring buys 15 minutes; without it a slow
        // API means the interaction token is already dead when the answer arrives.
        await interaction.deferReply();

        if (!apiKey) {
            return interaction.editReply({ content: '❌ La météo n\'est pas configurée sur ce bot (clé API manquante).' });
        }

        try {
            const geoRes = await axios.get(`https://api.openweathermap.org/geo/1.0/direct?q=${encodeURIComponent(location)}&limit=5&appid=${apiKey}`, { timeout: 5000 });

            if (!geoRes.data.length) {
                return interaction.editReply({ content: '❌ Ville introuvable.' });
            }

            const places = geoRes.data;

            if (places.length === 1) {
                return await sendWeather(interaction, places[0], apiKey);
            }

            const selectMenu = new StringSelectMenuBuilder()
                .setCustomId('weather_select')
                .setPlaceholder('📍 Sélectionne le bon lieu...')
                .addOptions(
                    places.map((place, index) => ({
                        label: `${place.name}, ${place.state || ''} ${place.country}`.replace('  ', ' '),
                        description: `Lat: ${place.lat.toFixed(2)}, Lon: ${place.lon.toFixed(2)}`,
                        value: `${index}`,
                    }))
                );

            const row = new ActionRowBuilder().addComponents(selectMenu);
            const response = await interaction.editReply({
                content: `🔍 J'ai trouvé **${places.length}** lieux pour "${location}". Choisis le bon :`,
                components: [row]
            });

            const collector = response.createMessageComponentCollector({ componentType: ComponentType.StringSelect, time: 60000 });

            collector.on('collect', async i => {
                if (i.user.id !== interaction.user.id) {
                    return i.reply({ content: '❌ Ce menu ne t\'est pas destiné !', flags: MessageFlags.Ephemeral });
                }
                const selectedPlace = places[parseInt(i.values[0])];
                await sendWeather(i, selectedPlace, apiKey);
            });

            collector.on('end', collected => {
                if (collected.size === 0) {
                    interaction.editReply({ content: '❌ Temps écoulé.', components: [] });
                }
            });

        } catch (err) {
            logger.error('Error:', err);
            await interaction.editReply({ content: '❌ Erreur lors de la récupération des données météo.', components: [] }).catch(() => {});
        }
    }
};

async function sendWeather(interaction, place, apiKey) {
    try {
        const { lat, lon, name, country, state } = place;
        const weatherRes = await axios.get(`https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&appid=${apiKey}&units=metric&lang=en`, { timeout: 5000 });
        const weather = weatherRes.data;
        const locationString = state ? `${name}, ${state}, ${country}` : `${name}, ${country}`;

        const embed = new EmbedBuilder()
            .setTitle(`☁️ Météo à ${locationString}`)
            .setDescription(
                `🌡️ Température : **${Math.round(weather.main.temp)} °C**\n` +
                `💧 Humidité : **${weather.main.humidity} %**\n` +
                `🌬️ Vent : **${weather.wind.speed} km/h**\n` +
                `🌥️ Conditions : **${weather.weather[0].description}**`
            )
            .setColor(Math.floor(Math.random() * 0xFFFFFF))
            .setThumbnail(`https://openweathermap.org/img/wn/${weather.weather[0].icon}@2x.png`)
            .setFooter({ text: `Demandé par ${interaction.user.tag}`, iconURL: interaction.user.displayAvatarURL({ dynamic: true }) })
            .setTimestamp();

        // Two callers: the select menu (a fresh, un-acknowledged component interaction,
        // so `update` edits the menu message in place) and the command itself, which is
        // already deferred and must therefore be answered with editReply, never reply.
        if (interaction.isStringSelectMenu()) {
            await interaction.update({ content: null, embeds: [embed], components: [] });
        } else {
            await interaction.editReply({ content: null, embeds: [embed], components: [] });
        }
    } catch (error) {
        logger.error('sendWeather error:', error);
        await interaction.followUp({ content: '❌ Impossible de charger les détails météo.', flags: MessageFlags.Ephemeral }).catch(() => {});
    }
};