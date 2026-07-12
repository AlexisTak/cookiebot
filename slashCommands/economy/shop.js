const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getWallet, updateBalance, formatBalance } = require('../../utils/economy');
const ShopSchema = require('../../models/ShopSchema');
const InventorySchema = require('../../models/InventorySchema');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('shop')
        .setDescription('Browse or buy items from the server shop.')
        .setDescriptionLocalizations({ fr: 'Parcourt ou achète des articles de la boutique du serveur.' })
        .addSubcommand(sub =>
            sub.setName('browse')
                .setDescription('Browse all available items in the shop')
                .setDescriptionLocalizations({ fr: 'Parcourt tous les articles disponibles en boutique' }))
        .addSubcommand(sub =>
            sub.setName('buy')
                .setDescription('Buy an item from the shop')
                .setDescriptionLocalizations({ fr: 'Achète un article de la boutique' })
                .addStringOption(opt =>
                    opt.setName('item')
                        .setDescription('Item name to buy')
                        .setDescriptionLocalizations({ fr: 'Nom de l\'article à acheter' })
                        .setRequired(true)
                        .setAutocomplete(true)))
        .addSubcommand(sub =>
            sub.setName('sell')
                .setDescription('Sell an item from your inventory for 50% of its original price')
                .setDescriptionLocalizations({ fr: 'Vend un article de ton inventaire pour 50 % de son prix d\'origine' })
                .addStringOption(opt =>
                    opt.setName('item')
                        .setDescription('Item to sell')
                        .setDescriptionLocalizations({ fr: 'Article à vendre' })
                        .setRequired(true)
                        .setAutocomplete(true))),

    async autocomplete(interaction) {
        const focused = interaction.options.getFocused().toLowerCase();
        const sub = interaction.options.getSubcommand(false);

        if (sub === 'sell') {
            const inv = await InventorySchema.findOne({ userId: interaction.user.id, guildId: interaction.guild.id });
            const owned = inv?.items ?? [];
            const choices = owned
                .filter(i => i.name.toLowerCase().includes(focused))
                .slice(0, 25)
                .map(i => ({ name: i.name, value: i.itemId }));
            return interaction.respond(choices);
        }

        // buy autocomplete — shop items
        const items = await ShopSchema.find({ guildId: interaction.guild.id, enabled: true });
        const choices = items
            .filter(i => i.name.toLowerCase().includes(focused))
            .slice(0, 25)
            .map(i => ({ name: `${i.name} — ${formatBalance(i.price)} coins`, value: i.itemId }));
        await interaction.respond(choices);
    },

    async execute(interaction) {
        await interaction.deferReply();

        const sub = interaction.options.getSubcommand();

        if (sub === 'browse') {
            const items = await ShopSchema.find({ guildId: interaction.guild.id, enabled: true });

            if (!items.length) {
                return interaction.editReply({ content: 'La boutique est vide. Un administrateur peut ajouter des articles avec `/shopmanage add`.' });
            }

            const lines = items.map(item => {
                const typeTag = item.type === 'badge' ? `${item.emoji} Badge` : 'Role';
                const desc = item.description ? ` — ${item.description}` : '';
                return `**${item.name}** (${typeTag})${desc}\n> 💰 ${formatBalance(item.price)} coins`;
            });

            const embed = new EmbedBuilder()
                .setTitle(`Boutique de ${interaction.guild.name}`)
                .setDescription(lines.join('\n\n'))
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setFooter({ text: `Achète un article avec /shop buy • ${items.length} article(s) disponible(s)` });

            return interaction.editReply({ embeds: [embed] });
        }

        if (sub === 'sell') {
            const itemId = interaction.options.getString('item');
            const inv = await InventorySchema.findOne({ userId: interaction.user.id, guildId: interaction.guild.id });
            const ownedItem = inv?.items.find(i => i.itemId === itemId);
            if (!ownedItem) return interaction.editReply({ content: "You don't own that item." });

            // Look up current shop price (item may have been removed; refund based on last known price or 0)
            const shopItem = await ShopSchema.findOne({ itemId, guildId: interaction.guild.id });
            const refund = shopItem ? Math.floor(shopItem.price * 0.5) : 0;

            // Credit coins before removing from inventory — prevents partial failure leaving user with neither
            const updated = refund > 0 ? await updateBalance(interaction.user.id, interaction.guild.id, refund) : await getWallet(interaction.user.id, interaction.guild.id);

            // Remove from inventory
            await InventorySchema.updateOne(
                { userId: interaction.user.id, guildId: interaction.guild.id },
                { $pull: { items: { itemId } } }
            );

            // Revoke role if applicable
            if (ownedItem.type === 'role' && shopItem?.roleId) {
                const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
                if (member) await member.roles.remove(shopItem.roleId).catch(() => null);
            }

            const embed = new EmbedBuilder()
                .setTitle('Article vendu')
                .setDescription(
                    refund > 0
                        ? `You sold **${ownedItem.name}** and received **${formatBalance(refund)} coins** (50% of original price).`
                        : `You removed **${ownedItem.name}** from your inventory. No refund — the item is no longer in the shop.`
                )
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setFooter({ text: `Nouveau solde : ${formatBalance(updated.balance)} pièces` });

            return interaction.editReply({ embeds: [embed] });
        }

        // buy
        const itemId = interaction.options.getString('item');
        const item = await ShopSchema.findOne({ itemId, guildId: interaction.guild.id, enabled: true });
        if (!item) return interaction.editReply({ content: 'Cet article n\'existe pas ou n\'est plus disponible.' });

        // Atomically add to inventory only if not already owned — prevents double-buy race
        const inventoryResult = await InventorySchema.findOneAndUpdate(
            { userId: interaction.user.id, guildId: interaction.guild.id, 'items.itemId': { $ne: item.itemId } },
            { $push: { items: { itemId: item.itemId, name: item.name, type: item.type, emoji: item.emoji } } },
            { upsert: true, returnDocument: 'after' }
        ).catch(() => null);

        if (!inventoryResult) {
            return interaction.editReply({ content: `Tu possèdes déjà **${item.name}**.` });
        }

        // Deduct coins — if this fails (insufficient funds), roll back the inventory entry
        const updated = await updateBalance(interaction.user.id, interaction.guild.id, -item.price);
        if (!updated) {
            await InventorySchema.updateOne(
                { userId: interaction.user.id, guildId: interaction.guild.id },
                { $pull: { items: { itemId: item.itemId } } }
            );
            const wallet = await getWallet(interaction.user.id, interaction.guild.id);
            return interaction.editReply({
                content: `Tu n'as pas assez de pièces. **${item.name}** coûte ${formatBalance(item.price)} pièces et ton solde est de ${formatBalance(wallet.balance)}.`,
            });
        }

        // Apply role effect after successful purchase
        if (item.type === 'role' && item.roleId) {
            const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
            if (member) {
                const roleGranted = await member.roles.add(item.roleId).catch(() => null);
                if (roleGranted === null) {
                    // Role grant failed (permissions/hierarchy) — refund and remove from inventory
                    await updateBalance(interaction.user.id, interaction.guild.id, item.price);
                    await InventorySchema.updateOne(
                        { userId: interaction.user.id, guildId: interaction.guild.id },
                        { $pull: { items: { itemId: item.itemId } } }
                    );
                    return interaction.editReply({ content: `Achat échoué : je n'ai pas la permission d'attribuer le rôle **${item.name}**. Tes pièces ont été remboursées.` });
                }
            }
        }

        const typeNote = item.type === 'role'
            ? 'The role has been granted to you.'
            : `The badge **${item.emoji}** will appear on your \`/profile\`.`;

        const embed = new EmbedBuilder()
            .setTitle('Achat réussi !')
            .setDescription(`You bought **${item.name}** for **${formatBalance(item.price)} coins**.\n${typeNote}`)
            .setColor(0x538d4e)
            .setFooter({ text: `Nouveau solde : ${formatBalance(updated.balance)} pièces` });

        return interaction.editReply({ embeds: [embed] });
    },
};
