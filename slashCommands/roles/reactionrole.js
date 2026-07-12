const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, MessageFlags } = require('discord.js');
const ReactionRoleSchema = require('../../models/ReactionRoleSchema');
const { memberOutranks } = require('../../utils/roles');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('reactionrole')
        .setDescription('Manage reaction roles.')
        .setDescriptionLocalizations({ fr: 'Gère les rôles par réaction.' })
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
        .addSubcommand(sub =>
            sub.setName('add')
                .setDescription('Bind an emoji on a message to a role.')
                .setDescriptionLocalizations({ fr: 'Associe un émoji d\'un message à un rôle.' })
                .addStringOption(option => option.setName('message_id').setDescription('ID of the message')
.setDescriptionLocalizations({ fr: 'Identifiant du message' }).setRequired(true))
                .addStringOption(option => option.setName('emoji').setDescription('Emoji to react with')
.setDescriptionLocalizations({ fr: 'Émoji de réaction' }).setRequired(true))
                .addRoleOption(option => option.setName('role').setDescription('Role to assign')
.setDescriptionLocalizations({ fr: 'Rôle à attribuer' }).setRequired(true))
        )
        .addSubcommand(sub =>
            sub.setName('remove')
                .setDescription('Remove an emoji→role binding from a message.')
                .setDescriptionLocalizations({ fr: 'Retire une association émoji→rôle d\'un message.' })
                .addStringOption(option => option.setName('message_id').setDescription('ID of the message')
.setDescriptionLocalizations({ fr: 'Identifiant du message' }).setRequired(true))
                .addStringOption(option => option.setName('emoji').setDescription('Emoji to remove')
.setDescriptionLocalizations({ fr: 'Émoji à retirer' }).setRequired(true))
        )
        .addSubcommand(sub =>
            sub.setName('list')
                .setDescription('List all reaction role bindings in this server.')
                .setDescriptionLocalizations({ fr: 'Liste toutes les associations rôle-réaction de ce serveur.' })
        )
        .addSubcommand(sub =>
            sub.setName('setup')
                .setDescription('Post a custom reaction role embed in this channel.')
                .setDescriptionLocalizations({ fr: 'Publie un embed de rôles par réaction personnalisé dans ce salon.' })
        ),

    permissions: PermissionFlagsBits.ManageRoles,

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();

        if (sub === 'add') {
            const messageId = interaction.options.getString('message_id');
            const emojiInput = interaction.options.getString('emoji');
            const role = interaction.options.getRole('role');

            // Parse custom emoji <:name:id> or animated <a:name:id>, otherwise treat as unicode
            const customMatch = emojiInput.match(/^<a?:\w+:(\d+)>$/);
            const emojiKey = customMatch ? customMatch[1] : emojiInput.trim();

            if (role.managed || role.id === interaction.guild.id)
                return interaction.reply({ content: 'Ce rôle ne peut pas être attribué.', flags: MessageFlags.Ephemeral });

            if (interaction.guild.members.me.roles.highest.comparePositionTo(role) <= 0)
                return interaction.reply({ content: `Mon rôle le plus élevé est en dessous de **${role.name}** — je ne peux pas l'attribuer.`, flags: MessageFlags.Ephemeral });

            if (!memberOutranks(interaction.member, role))
                return interaction.reply({ content: `Tu ne peux pas associer **${role.name}** — il est égal ou supérieur à ton rôle le plus élevé.`, flags: MessageFlags.Ephemeral });

            // The role-hierarchy guards above are synchronous and answer instantly.
            // Everything below is I/O: a lookup, a write, a message fetch and a reaction.
            // Every answer is ephemeral, so an ephemeral deferral changes nothing visible.
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });

            const existing = await ReactionRoleSchema.findOne({
                guildId: interaction.guild.id,
                messageId,
                emoji: emojiKey,
            });

            if (existing)
                return interaction.editReply({ content: 'Cet émoji est déjà associé à un rôle sur ce message.' });

            await ReactionRoleSchema.create({
                guildId: interaction.guild.id,
                messageId,
                emoji: emojiKey,
                roleId: role.id,
            });

            const message = await interaction.channel.messages.fetch(messageId).catch(() => null);
            if (message) await message.react(emojiInput).catch(() => null);

            return interaction.editReply({
                content: `C'est fait. Réagir avec ${emojiInput} sur le message \`${messageId}\` attribuera **${role.name}**.`,
            });
        }

        if (sub === 'remove') {
            const messageId = interaction.options.getString('message_id');
            const emojiInput = interaction.options.getString('emoji');

            const customMatch = emojiInput.match(/^<a?:\w+:(\d+)>$/);
            const emojiKey = customMatch ? customMatch[1] : emojiInput.trim();

            await interaction.deferReply({ flags: MessageFlags.Ephemeral });

            const deleted = await ReactionRoleSchema.findOneAndDelete({
                guildId: interaction.guild.id,
                messageId,
                emoji: emojiKey,
            });

            if (!deleted)
                return interaction.editReply({ content: 'Aucune association trouvée pour cet émoji sur ce message.' });

            return interaction.editReply({ content: 'Association retirée.' });
        }

        if (sub === 'setup') {
            const modal = new ModalBuilder()
                .setCustomId(`rr_setup:${interaction.channelId}`)
                .setTitle('Embed de rôles par réaction');

            const titleInput = new TextInputBuilder()
                .setCustomId('rr_title')
                .setLabel('Titre')
                .setStyle(TextInputStyle.Short)
                .setRequired(true)
                .setMaxLength(256);

            const descInput = new TextInputBuilder()
                .setCustomId('rr_description')
                .setLabel('Description')
                .setStyle(TextInputStyle.Paragraph)
                .setRequired(true)
                .setMaxLength(4000);

            const colorInput = new TextInputBuilder()
                .setCustomId('rr_color')
                .setLabel('Couleur (hex, ex. #5865F2 ; vide = aléatoire)')
                .setStyle(TextInputStyle.Short)
                .setRequired(false)
                .setMaxLength(7);

            const footerInput = new TextInputBuilder()
                .setCustomId('rr_footer')
                .setLabel('Texte de pied de page (facultatif)')
                .setStyle(TextInputStyle.Short)
                .setRequired(false)
                .setMaxLength(2048);

            const thumbnailInput = new TextInputBuilder()
                .setCustomId('rr_thumbnail')
                .setLabel('URL de la miniature (facultatif)')
                .setStyle(TextInputStyle.Short)
                .setRequired(false)
                .setMaxLength(1024);

            modal.addComponents(
                new ActionRowBuilder().addComponents(titleInput),
                new ActionRowBuilder().addComponents(descInput),
                new ActionRowBuilder().addComponents(colorInput),
                new ActionRowBuilder().addComponents(footerInput),
                new ActionRowBuilder().addComponents(thumbnailInput),
            );

            return interaction.showModal(modal);
        }

        if (sub === 'list') {
            const mappings = await ReactionRoleSchema.find({ guildId: interaction.guild.id });

            if (!mappings.length)
                return interaction.reply({ content: 'Aucun rôle par réaction configuré sur ce serveur.', flags: MessageFlags.Ephemeral });

            const lines = mappings.map(m => {
                const emojiDisplay = /^\d+$/.test(m.emoji)
                    ? `<:_:${m.emoji}>`
                    : m.emoji;
                return `${emojiDisplay} → <@&${m.roleId}> on \`${m.messageId}\``;
            });

            const embed = new EmbedBuilder()
                .setTitle('Rôles par réaction')
                .setDescription(lines.join('\n'))
                .setColor(Math.floor(Math.random() * 0xFFFFFF));

            return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
        }
    },
};