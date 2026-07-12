const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const InventorySchema = require('../../models/InventorySchema');

const PAGE_SIZE = 5;

module.exports = {
    data: new SlashCommandBuilder()
        .setName('inventory')
        .setDescription('View your owned shop items.')
        .setDescriptionLocalizations({ fr: 'Affiche les articles que tu possèdes.' }),

    async execute(interaction) {
        await interaction.deferReply();

        const inv = await InventorySchema.findOne({ userId: interaction.user.id, guildId: interaction.guild.id });
        const items = inv?.items ?? [];

        if (!items.length) {
            return interaction.editReply({ content: 'Ton inventaire est vide. Achète des articles dans la `/shop`.' });
        }

        const totalPages = Math.ceil(items.length / PAGE_SIZE);

        function buildEmbed(page) {
            const slice = items.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
            const lines = slice.map((item, idx) => {
                const typeTag = item.type === 'badge' ? `${item.emoji} Badge` : '🎭 Role';
                const acquired = `<t:${Math.floor(new Date(item.acquiredAt).getTime() / 1000)}:D>`;
                return `**${page * PAGE_SIZE + idx + 1}. ${item.name}** (${typeTag})\n> Acquired: ${acquired}`;
            });

            return new EmbedBuilder()
                .setTitle(`Inventaire de ${interaction.user.username}`)
                .setDescription(lines.join('\n\n'))
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setFooter({ text: `Page ${page + 1} sur ${totalPages} • ${items.length} article(s)` });
        }

        function buildRow(page) {
            return new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`inv_prev_${interaction.user.id}_${page}`)
                    .setLabel('Précédent')
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(page === 0),
                new ButtonBuilder()
                    .setCustomId(`inv_next_${interaction.user.id}_${page}`)
                    .setLabel('Suivant')
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(page === totalPages - 1),
            );
        }

        let page = 0;
        const message = await interaction.editReply({
            embeds: [buildEmbed(page)],
            components: totalPages > 1 ? [buildRow(page)] : [],
        });

        if (totalPages <= 1) return;

        const collector = message.createMessageComponentCollector({ time: 120_000 });

        collector.on('collect', async (i) => {
            if (i.user.id !== interaction.user.id) {
                return i.reply({ content: 'Ce n\'est pas ton inventaire.', flags: MessageFlags.Ephemeral });
            }

            if (i.customId.startsWith('inv_prev_')) page = Math.max(0, page - 1);
            if (i.customId.startsWith('inv_next_')) page = Math.min(totalPages - 1, page + 1);

            await i.update({ embeds: [buildEmbed(page)], components: [buildRow(page)] });
        });

        collector.on('end', () => {
            interaction.editReply({ components: [] }).catch(() => {});
        });
    },
};
