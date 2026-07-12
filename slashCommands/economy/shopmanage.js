const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { randomUUID } = require('node:crypto');
const { formatBalance } = require('../../utils/economy');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ShopSchema = require('../../models/ShopSchema');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('shopmanage')
        .setDescription('Manage the server shop.')
        .setDescriptionLocalizations({ fr: 'Gère la boutique du serveur.' })
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(sub =>
            sub.setName('add')
                .setDescription('Add an item to the shop')
                .setDescriptionLocalizations({ fr: 'Ajoute un article à la boutique' })
                .addStringOption(opt =>
                    opt.setName('name').setDescription('Item name')
.setDescriptionLocalizations({ fr: 'Nom de l\'article' }).setRequired(true))
                .addIntegerOption(opt =>
                    opt.setName('price').setDescription('Price in coins')
.setDescriptionLocalizations({ fr: 'Prix en pièces' }).setRequired(true).setMinValue(1))
                .addStringOption(opt =>
                    opt.setName('type').setDescription('Item type')
.setDescriptionLocalizations({ fr: 'Type d\'article' }).setRequired(true)
                        .addChoices(
                            { name: 'Role (grants a Discord role)', value: 'role' },
                            { name: 'Badge (emoji shown on /profile)', value: 'badge' },
                        ))
                .addStringOption(opt =>
                    opt.setName('description').setDescription('Short description shown in the shop')
.setDescriptionLocalizations({ fr: 'Description courte affichée en boutique' }).setRequired(false))
                .addRoleOption(opt =>
                    opt.setName('role').setDescription('Role to grant (required for type: role)')
.setDescriptionLocalizations({ fr: 'Rôle à accorder (obligatoire pour le type : role)' }).setRequired(false))
                .addStringOption(opt =>
                    opt.setName('emoji').setDescription('Emoji to display (required for type: badge)')
.setDescriptionLocalizations({ fr: 'Émoji à afficher (obligatoire pour le type : badge)' }).setRequired(false)))
        .addSubcommand(sub =>
            sub.setName('remove')
                .setDescription('Remove an item from the shop')
                .setDescriptionLocalizations({ fr: 'Retire un article de la boutique' })
                .addStringOption(opt =>
                    opt.setName('item').setDescription('Item to remove')
.setDescriptionLocalizations({ fr: 'Article à retirer' }).setRequired(true).setAutocomplete(true)))
        .addSubcommand(sub =>
            sub.setName('edit')
                .setDescription('Edit an existing shop item')
                .setDescriptionLocalizations({ fr: 'Modifie un article existant de la boutique' })
                .addStringOption(opt =>
                    opt.setName('item').setDescription('Item to edit')
.setDescriptionLocalizations({ fr: 'Article à modifier' }).setRequired(true).setAutocomplete(true))
                .addStringOption(opt =>
                    opt.setName('name').setDescription('New name')
.setDescriptionLocalizations({ fr: 'Nouveau nom' }).setRequired(false))
                .addIntegerOption(opt =>
                    opt.setName('price').setDescription('New price')
.setDescriptionLocalizations({ fr: 'Nouveau prix' }).setRequired(false).setMinValue(1))
                .addStringOption(opt =>
                    opt.setName('description').setDescription('New description')
.setDescriptionLocalizations({ fr: 'Nouvelle description' }).setRequired(false))
                .addBooleanOption(opt =>
                    opt.setName('enabled').setDescription('Show/hide item in the shop')
.setDescriptionLocalizations({ fr: 'Affiche ou masque un article de la boutique' }).setRequired(false)))
        .addSubcommand(sub =>
            sub.setName('list')
                .setDescription('List all shop items including hidden ones')
                .setDescriptionLocalizations({ fr: 'Liste tous les articles de la boutique, y compris les masqués' })),

    async autocomplete(interaction) {
        const focused = interaction.options.getFocused().toLowerCase();
        const items = await ShopSchema.find({ guildId: interaction.guild.id });
        const choices = items
            .filter(i => i.name.toLowerCase().includes(focused))
            .slice(0, 25)
            .map(i => ({ name: `${i.name}${i.enabled ? '' : ' [hidden]'} — ${formatBalance(i.price)} coins`, value: i.itemId }));
        await interaction.respond(choices);
    },

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const sub = interaction.options.getSubcommand();

        if (sub === 'add') {
            const name = interaction.options.getString('name');
            const price = interaction.options.getInteger('price');
            const type = interaction.options.getString('type');
            const description = interaction.options.getString('description') ?? '';
            const role = interaction.options.getRole('role');
            const emoji = interaction.options.getString('emoji');

            if (type === 'role' && !role) {
                return interaction.editReply({ content: 'Tu dois fournir un **rôle** pour le type `role`.' });
            }
            if (type === 'badge' && !emoji) {
                return interaction.editReply({ content: 'Tu dois fournir un **émoji** pour le type `badge`.' });
            }

            // Prevent duplicate names per guild
            const existing = await ShopSchema.findOne({ guildId: interaction.guild.id, name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' } });
            if (existing) {
                return interaction.editReply({ content: `Un article nommé **${name}** existe déjà en boutique.` });
            }

            await ShopSchema.create({
                guildId: interaction.guild.id,
                itemId: randomUUID(),
                name,
                description,
                price,
                type,
                roleId: role?.id ?? null,
                emoji: emoji ?? null,
            });

            return interaction.editReply({ content: `✅ **${name}** (${type}) ajouté pour ${formatBalance(price)} pièces.` });
        }

        if (sub === 'remove') {
            const itemId = interaction.options.getString('item');
            const item = await ShopSchema.findOneAndDelete({ itemId, guildId: interaction.guild.id });
            if (!item) return interaction.editReply({ content: 'Article introuvable.' });

            return interaction.editReply({ content: `✅ **${item.name}** retiré de la boutique. Les possesseurs actuels le conservent.` });
        }

        if (sub === 'edit') {
            const itemId = interaction.options.getString('item');
            const item = await ShopSchema.findOne({ itemId, guildId: interaction.guild.id });
            if (!item) return interaction.editReply({ content: 'Article introuvable.' });

            const name = interaction.options.getString('name');
            const price = interaction.options.getInteger('price');
            const description = interaction.options.getString('description');
            const enabled = interaction.options.getBoolean('enabled');

            if (name !== null) item.name = name;
            if (price !== null) item.price = price;
            if (description !== null) item.description = description;
            if (enabled !== null) item.enabled = enabled;

            await item.save();
            return interaction.editReply({ content: `✅ **${item.name}** mis à jour.` });
        }

        if (sub === 'list') {
            const items = await ShopSchema.find({ guildId: interaction.guild.id });
            if (!items.length) return interaction.editReply({ content: 'Aucun article en boutique pour l\'instant.' });

            const lines = items.map(i => {
                const status = i.enabled ? '🟢' : '🔴';
                const typeTag = i.type === 'badge' ? `${i.emoji} badge` : 'role';
                return `${status} **${i.name}** (${typeTag}) — ${formatBalance(i.price)} coins`;
            });

            const embed = new EmbedBuilder()
                .setTitle('Articles de la boutique')
                .setDescription(lines.join('\n'))
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setFooter({ text: '🟢 visible  🔴 masqué' });

            return interaction.editReply({ embeds: [embed] });
        }
    },
};
