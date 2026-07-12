const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const log = require('../../utils/log');
const logger = log.scope('purge');

const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

module.exports = {
    data: new SlashCommandBuilder()
        .setName('purge')
        .setDescription('Deletes messages from this channel, with optional filters.')
        .setDescriptionLocalizations({ fr: 'Supprime des messages de ce salon, avec des filtres facultatifs.' })
        .addIntegerOption(option =>
            option.setName('amount')
                .setDescription('Number of recent messages to scan (1–100)')
                .setDescriptionLocalizations({ fr: 'Nombre de messages récents à analyser (1–100)' })
                .setRequired(true)
                .setMinValue(1)
                .setMaxValue(100))
        .addUserOption(option =>
            option.setName('user')
                .setDescription('Only delete messages from this member')
                .setDescriptionLocalizations({ fr: 'Ne supprime que les messages de ce membre' })
                .setRequired(false))
        .addBooleanOption(option =>
            option.setName('bots')
                .setDescription('Only delete messages sent by bots')
                .setDescriptionLocalizations({ fr: 'Ne supprime que les messages envoyés par des bots' })
                .setRequired(false))
        .addStringOption(option =>
            option.setName('contains')
                .setDescription('Only delete messages containing this text (case-insensitive)')
                .setDescriptionLocalizations({ fr: 'Ne supprime que les messages contenant ce texte (insensible à la casse)' })
                .setRequired(false))
        .addBooleanOption(option =>
            option.setName('attachments')
                .setDescription('Only delete messages that have attachments or embeds')
                .setDescriptionLocalizations({ fr: 'Ne supprime que les messages contenant des pièces jointes ou des embeds' })
                .setRequired(false))
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

    permissions: PermissionFlagsBits.ManageMessages,

    async execute(interaction) {
        const amount      = interaction.options.getInteger('amount');
        const filterUser  = interaction.options.getUser('user');
        const filterBots  = interaction.options.getBoolean('bots');
        const filterText  = interaction.options.getString('contains');
        const filterAttachments = interaction.options.getBoolean('attachments');

        const hasFilters = filterUser !== null || filterBots !== null || filterText !== null || filterAttachments !== null;

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        try {
            if (!hasFilters) {
                // Fast path — no filters, original behaviour.
                const deleted = await interaction.channel.bulkDelete(amount, true);
                return interaction.editReply({ content: `**${deleted.size}** messages supprimés !` });
            }

            // Filtered path: fetch first, then filter, then bulk-delete.
            const fetched = await interaction.channel.messages.fetch({ limit: amount });

            const needle = filterText?.toLowerCase();
            const cutoff = Date.now() - FOURTEEN_DAYS_MS;

            const toDelete = fetched.filter(m => {
                // Discord cannot bulk-delete messages older than 14 days.
                if (m.createdTimestamp < cutoff) return false;

                if (filterUser     && m.author.id !== filterUser.id)                      return false;
                if (filterBots     && !m.author.bot)                                      return false;
                if (needle         && !m.content.toLowerCase().includes(needle))          return false;
                if (filterAttachments && m.attachments.size === 0 && m.embeds.length === 0) return false;

                return true;
            });

            if (toDelete.size === 0) {
                return interaction.editReply({ content: `Aucun message parmi les **${amount}** derniers ne correspond à ces filtres.` });
            }

            const deleted = await interaction.channel.bulkDelete(toDelete, true);
            return interaction.editReply({ content: `**${deleted.size}** messages supprimés sur les **${amount}** derniers correspondant à tes filtres.` });

        } catch (error) {
            logger.error('Error:', error);
            return interaction.editReply({ content: 'Je ne peux pas supprimer de messages de plus de 14 jours, ou je n\'ai pas les permissions nécessaires.' });
        }
    },
};
