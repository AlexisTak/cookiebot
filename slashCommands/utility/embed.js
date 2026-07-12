const { SlashCommandBuilder, PermissionFlagsBits, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { isValidUrl } = require('../../utils/validate');
const { parseHexColor } = require('../../utils/embeds');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('embed')
        .setDescription('Build and post a custom embed.')
        .setDescriptionLocalizations({ fr: 'Crée et publie un embed personnalisé.' })
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .addSubcommand(sub =>
            sub.setName('create')
                .setDescription('Open the embed builder form and post to a channel.')
                .setDescriptionLocalizations({ fr: 'Ouvre le formulaire de création d\'embed et publie dans un salon.' })
                .addChannelOption(o =>
                    o.setName('channel')
                        .setDescription('Channel to post the embed in (defaults to current channel)')
                        .setDescriptionLocalizations({ fr: 'Salon où publier l\'embed (par défaut, le salon actuel)' })
                        .setRequired(false))
        )
        .addSubcommand(sub =>
            sub.setName('edit')
                .setDescription('Edit an existing embed posted by the bot.')
                .setDescriptionLocalizations({ fr: 'Modifie un embed déjà publié par le bot.' })
                .addStringOption(o =>
                    o.setName('message_id')
                        .setDescription('Message ID of the embed to edit')
                        .setDescriptionLocalizations({ fr: 'Identifiant du message de l\'embed à modifier' })
                        .setRequired(true))
        )
        .addSubcommand(sub =>
            sub.setName('help')
                .setDescription('Show all formatting options you can use in embed descriptions.')
                .setDescriptionLocalizations({ fr: 'Affiche toutes les options de mise en forme utilisables dans les descriptions d\'embed.' })
        ),

    permissions: PermissionFlagsBits.ManageMessages,

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();

        if (sub === 'create') {
            const channel = interaction.options.getChannel('channel') ?? interaction.channel;

            if (!channel.isTextBased())
                return interaction.reply({ content: 'Ce salon n\'est pas un salon textuel.', flags: MessageFlags.Ephemeral });

            const botMember = interaction.guild.members.me;
            if (!channel.permissionsFor(botMember).has(PermissionFlagsBits.SendMessages))
                return interaction.reply({ content: `Je n'ai pas la permission d'envoyer des messages dans ${channel}.`, flags: MessageFlags.Ephemeral });

            return interaction.showModal(buildMainModal(`embed_create:${channel.id}`));
        }

        if (sub === 'edit') {
            const messageId = interaction.options.getString('message_id');
            const message = await interaction.channel.messages.fetch(messageId).catch(() => null);

            if (!message)
                return interaction.reply({ content: 'Message introuvable dans ce salon.', flags: MessageFlags.Ephemeral });
            if (message.author.id !== interaction.client.user.id)
                return interaction.reply({ content: 'Je ne peux modifier que les messages que j\'ai publiés.', flags: MessageFlags.Ephemeral });
            if (!message.embeds.length)
                return interaction.reply({ content: 'Ce message n\'a pas d\'embed à modifier.', flags: MessageFlags.Ephemeral });

            const existing = message.embeds[0];
            return interaction.showModal(buildMainModal(`embed_edit:${interaction.channelId}:${messageId}`, existing));
        }

        if (sub === 'help') {
            const embed = new EmbedBuilder()
                .setTitle('Guide de mise en forme des embeds')
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setDescription('Everything below works inside the **Description** field of `/embed create`.')
                .addFields(
                    {
                        name: 'Text Formatting',
                        value: [
                            '`**bold**` → **bold**',
                            '`*italic*` → *italic*',
                            '`__underline__` → __underline__',
                            '`~~strikethrough~~` → ~~strikethrough~~',
                            '`***bold italic***` → ***bold italic***',
                        ].join('\n'),
                        inline: true,
                    },
                    {
                        name: 'Code',
                        value: [
                            '`` `inline code` `` → `inline code`',
                            '` ```code block``` ` → multiline code block',
                            '` ```js your code ``` ` → syntax highlighted',
                        ].join('\n'),
                        inline: true,
                    },
                    { name: '​', value: '​', inline: false },
                    {
                        name: 'Headings & Quotes',
                        value: [
                            '`# Heading` → large heading',
                            '`## Subheading` → medium heading',
                            '`### Small` → small heading',
                            '`> text` → block quote',
                            '`>>> text` → multi-line block quote',
                        ].join('\n'),
                        inline: true,
                    },
                    {
                        name: 'Lists',
                        value: [
                            '`- item` → bullet list',
                            '`1. item` → numbered list',
                            '`  - item` → nested bullet (2 spaces)',
                        ].join('\n'),
                        inline: true,
                    },
                    { name: '​', value: '​', inline: false },
                    {
                        name: 'Links & Mentions',
                        value: [
                            '`[text](https://url.com)` → clickable link',
                            '`<@userId>` → mention a user',
                            '`<#channelId>` → link a channel',
                            '`<@&roleId>` → mention a role',
                        ].join('\n'),
                        inline: true,
                    },
                    {
                        name: 'Timestamps',
                        value: [
                            '`<t:UNIX:R>` → "3 hours ago"',
                            '`<t:UNIX:F>` → "June 15 2026 at 12:00"',
                            '`<t:UNIX:D>` → "June 15 2026"',
                            '`<t:UNIX:T>` → "12:00 PM"',
                            'Get UNIX time at **epochconverter.com**',
                        ].join('\n'),
                        inline: true,
                    },
                    { name: '​', value: '​', inline: false },
                    {
                        name: 'Fields (Step 2 of /embed create)',
                        value: [
                            'Each line = one field:',
                            '`Field Name | Field Value | yes` → inline (side by side)',
                            '`Field Name | Field Value | no` → full width',
                            'Leave blank to skip fields entirely.',
                        ].join('\n'),
                        inline: false,
                    },
                    {
                        name: '⚠️ Does NOT work in Footer',
                        value: 'The footer is **plain text only** — no markdown renders there.',
                        inline: false,
                    },
                )
                .setFooter({ text: 'Utilise /embed create pour ouvrir le générateur' });

            return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
        }
    },
};

function buildMainModal(customId, existing = null) {
    const modal = new ModalBuilder()
        .setCustomId(customId)
        .setTitle(existing ? 'Edit Embed (1/2)' : 'Create Embed (1/2)');

    modal.addComponents(
        new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId('embed_title')
                .setLabel('Titre (facultatif)')
                .setStyle(TextInputStyle.Short)
                .setRequired(false)
                .setMaxLength(256)
                .setValue(existing?.title ?? '')
        ),
        new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId('embed_description')
                .setLabel('Description (facultatif)')
                .setStyle(TextInputStyle.Paragraph)
                .setRequired(false)
                .setMaxLength(4000)
                .setValue(existing?.description ?? '')
        ),
        new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId('embed_color')
                .setLabel('Couleur (hex, ex. #5865F2 ; vide = aléatoire)')
                .setStyle(TextInputStyle.Short)
                .setRequired(false)
                .setMaxLength(7)
                .setValue(existing?.hexColor ?? '')
        ),
        new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId('embed_footer')
                .setLabel('Texte de pied de page (facultatif)')
                .setStyle(TextInputStyle.Short)
                .setRequired(false)
                .setMaxLength(2048)
                .setValue(existing?.footer?.text ?? '')
        ),
        new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId('embed_image')
                .setLabel('URL de l\'image (facultatif)')
                .setStyle(TextInputStyle.Short)
                .setRequired(false)
                .setMaxLength(1024)
                .setValue(existing?.image?.url ?? '')
        ),
    );

    return modal;
}

function buildFieldsModal(customId, existingFields = []) {
    const modal = new ModalBuilder()
        .setCustomId(customId)
        .setTitle('Champs de l\'embed (2/2 — facultatif)');

    const hint = 'Name | Value | yes/no (inline)\nLeave blank to skip fields.';

    const inputs = [1, 2, 3, 4, 5].map((n, i) => {
        const existing = existingFields[i];
        return new ActionRowBuilder().addComponents(
            new TextInputBuilder()
                .setCustomId(`embed_field_${n}`)
                .setLabel(`Field ${n} (Name | Value | yes/no)`)
                .setStyle(TextInputStyle.Short)
                .setRequired(false)
                .setMaxLength(300)
                .setPlaceholder(i === 0 ? hint : 'e.g. Rules | Be respectful | no')
                .setValue(existing ? `${existing.name} | ${existing.value} | ${existing.inline ? 'yes' : 'no'}` : '')
        );
    });

    modal.addComponents(...inputs);
    return modal;
}

function parseMainFields(interaction) {
    const title       = interaction.fields.getTextInputValue('embed_title').trim();
    const description = interaction.fields.getTextInputValue('embed_description').trim();
    const colorRaw    = interaction.fields.getTextInputValue('embed_color').trim();
    const footerText  = interaction.fields.getTextInputValue('embed_footer').trim();
    const imageUrl    = interaction.fields.getTextInputValue('embed_image').trim();

    const { color, error } = parseHexColor(colorRaw);
    if (error) return { error };

    if (imageUrl && !isValidUrl(imageUrl))
        return { error: 'Invalid image URL.' };

    return { title, description, color, footerText, imageUrl };
}

function parseFieldLines(interaction) {
    const fields = [];
    for (let n = 1; n <= 5; n++) {
        const raw = interaction.fields.getTextInputValue(`embed_field_${n}`).trim();
        if (!raw) continue;

        const parts = raw.split('|').map(p => p.trim());
        if (parts.length < 2) continue;

        const name   = parts[0].slice(0, 256);
        const value  = parts[1].slice(0, 1024);
        const inline = parts[2]?.toLowerCase() === 'yes';

        if (!name || !value) continue;
        fields.push({ name, value, inline });
    }
    return fields;
}

function buildEmbed({ title, description, color, footerText, imageUrl }, fields = []) {
    const embed = new EmbedBuilder().setColor(color);
    if (title) embed.setTitle(title);
    if (description) embed.setDescription(description);
    if (footerText) embed.setFooter({ text: footerText });
    if (imageUrl) embed.setImage(imageUrl);
    if (fields.length) embed.addFields(fields);
    return embed;
}

module.exports.buildFieldsModal = buildFieldsModal;
module.exports.parseMainFields  = parseMainFields;
module.exports.parseFieldLines  = parseFieldLines;
module.exports.buildEmbed       = buildEmbed;
