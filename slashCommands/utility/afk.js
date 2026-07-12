const { SlashCommandBuilder } = require('discord.js');
const AfkSchema = require('../../models/AfkSchema');
const { markAfk, clearAfk } = require('../../utils/afk');
const log = require('../../utils/log');
const logger = log.scope('afk');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('afk')
        .setDescription('Set your AFK status. The bot will notify people who mention you.')
        .setDescriptionLocalizations({ fr: 'Définit ton statut AFK. Le bot préviendra les personnes qui te mentionnent.' })
        .addStringOption(option =>
            option.setName('reason')
                .setDescription('Why are you going AFK? (optional)')
                .setDescriptionLocalizations({ fr: 'Pourquoi passes-tu AFK ? (facultatif)' })
                .setMaxLength(100)
                .setRequired(false)),

    async execute(interaction) {
        const reason = (interaction.options.getString('reason') || 'Aucune raison fournie').trim().slice(0, 100);

        // Both outcomes are public, so the deferral is too. The error path below loses
        // its ephemerality as a result — an acceptable trade for an interaction that
        // cannot expire mid-write.
        await interaction.deferReply();

        try {
            const existing = await AfkSchema.findOne({
                userId: interaction.user.id,
                guildId: interaction.guild.id,
            });

            if (existing) {
                await AfkSchema.deleteOne({ userId: interaction.user.id, guildId: interaction.guild.id });
                clearAfk(interaction.guild.id, interaction.user.id);
                return interaction.editReply({
                    content: `Bon retour, ${interaction.user} ! Ton statut AFK a été retiré.`,
                    allowedMentions: { users: [] },
                });
            }

            await AfkSchema.create({
                userId: interaction.user.id,
                guildId: interaction.guild.id,
                reason,
                since: new Date(),
            });
            markAfk(interaction.guild.id, interaction.user.id);

            await interaction.editReply({
                content: `Tu es désormais AFK : **${reason}**`,
                allowedMentions: { users: [] },
            });
        } catch (error) {
            logger.error('DB error:', error);
            await interaction.editReply({ content: 'Une erreur est survenue. Réessaie.' }).catch(() => {});
        }
    },
};