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

        try {
            const geoRes = await axios.get(`https://api.openweathermap.org/geo/1.0/direct?q=${encodeURIComponent(location)}&limit=5&appid=${apiKey}`, { timeout: 5000 });

            if (!geoRes.data.length) {
                return interaction.reply({ content: '❌ Ville introuvable.', flags: MessageFlags.Ephemeral });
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
            const response = await interaction.reply({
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
            if (!interaction.replied) {
                await interaction.reply({ content: '❌ Erreur lors de la récupération des données météo.', flags: MessageFlags.Ephemeral });
            }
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
                `💧 Humidity: **${weather.main.humidity}%**\n` +
                `🌬️ Wind: **${weather.wind.speed} km/h**\n` +
                `🌥️ Description: **${weather.weather[0].description}**`
            )
            .setColor(Math.floor(Math.random() * 0xFFFFFF))
            .setThumbnail(`https://openweathermap.org/img/wn/${weather.weather[0].icon}@2x.png`)
            .setFooter({ text: `Demandé par ${interaction.user.tag}`, iconURL: interaction.user.displayAvatarURL({ dynamic: true }) })
            .setTimestamp();

        if (interaction.isStringSelectMenu()) {
            await interaction.update({ content: null, embeds: [embed], components: [] });
        } else {
            await interaction.reply({ embeds: [embed] });
        }
    } catch (error) {
        logger.error('sendWeather error:', error);
        await interaction.followUp({ content: '❌ Impossible de charger les détails météo.', flags: MessageFlags.Ephemeral });
    }
};