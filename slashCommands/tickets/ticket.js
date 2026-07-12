const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const TicketSchema = require('../../models/TicketSchema');
const { getGuildConfig, updateGuildConfig } = require('../../utils/guildConfig');
const { canCloseTicket } = require('../../utils/tickets');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ticket')
        .setDescription('Manage the ticket system.')
        .setDescriptionLocalizations({ fr: 'Gère le système de tickets.' })
        .addSubcommand(sub =>
            sub.setName('setup')
                .setDescription('Configure the ticket system. (Manage Server)')
                .setDescriptionLocalizations({ fr: 'Configure le système de tickets. (Gérer le serveur)' })
                .addChannelOption(option =>
                    option.setName('category')
                        .setDescription('Category where ticket channels will be created')
                        .setDescriptionLocalizations({ fr: 'Catégorie où les salons de tickets seront créés' })
                        .addChannelTypes(ChannelType.GuildCategory)
                        .setRequired(true))
                .addRoleOption(option =>
                    option.setName('support-role')
                        .setDescription('Role that can see and manage tickets')
                        .setDescriptionLocalizations({ fr: 'Rôle pouvant voir et gérer les tickets' })
                        .setRequired(true))
        )
        .addSubcommand(sub =>
            sub.setName('panel')
                .setDescription('Post the ticket panel in this channel. (Manage Server)')
                .setDescriptionLocalizations({ fr: 'Publie le panneau de tickets dans ce salon. (Gérer le serveur)' })
        )
        .addSubcommand(sub =>
            sub.setName('close')
                .setDescription('Close the current ticket channel.')
                .setDescriptionLocalizations({ fr: 'Ferme le salon de ticket actuel.' })
        )
        .addSubcommand(sub =>
            sub.setName('stats')
                .setDescription('Show ticket statistics for this server. (Manage Server)')
                .setDescriptionLocalizations({ fr: 'Affiche les statistiques des tickets de ce serveur. (Gérer le serveur)' })
        )
        .addSubcommand(sub =>
            sub.setName('reset')
                .setDescription('Reset the ticket counter to 0 and clear all records. (Administrator)')
                .setDescriptionLocalizations({ fr: 'Remet le compteur de tickets à 0 et efface tous les enregistrements. (Administrateur)' })
        ),

    // No shared `permissions` field on purpose, each subcommand needs a different check, so they're gated inline below.
    async execute(interaction) {
        const sub = interaction.options.getSubcommand();

        if (sub === 'setup') {
            if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild))
                return interaction.reply({ content: 'Tu as besoin de la permission **Gérer le serveur**.', flags: MessageFlags.Ephemeral });

            const category = interaction.options.getChannel('category');
            const supportRole = interaction.options.getRole('support-role');

            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            await updateGuildConfig(interaction.guild.id, { ticketCategoryId: category.id, ticketSupportRoleId: supportRole.id });

            return interaction.editReply({
                content: `Système de tickets configuré.\n**Catégorie :** ${category.name}\n**Rôle d'assistance :** ${supportRole}`,
            });
        }

        if (sub === 'panel') {
            if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild))
                return interaction.reply({ content: 'Tu as besoin de la permission **Gérer le serveur**.', flags: MessageFlags.Ephemeral });

            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const config = await getGuildConfig(interaction.guild.id);

            if (!config?.ticketCategoryId || !config?.ticketSupportRoleId)
                return interaction.editReply({ content: 'Le système de tickets n\'est pas configuré. Exécute d\'abord `/ticket setup`.' });

            const embed = new EmbedBuilder()
                .setTitle('Tickets d\'assistance')
                .setDescription('Clique sur le bouton ci-dessous pour ouvrir un ticket. L\'équipe te répondra dès que possible.')
                .setColor(Math.floor(Math.random() * 0xFFFFFF));

            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId('ticket_open')
                    .setLabel('Ouvrir un ticket')
                    .setStyle(ButtonStyle.Primary)
                    .setEmoji('🎫')
            );

            await interaction.channel.send({ embeds: [embed], components: [row] });
            return interaction.editReply({ content: 'Panneau de tickets publié.' });
        }

        if (sub === 'close') {
            // Unlike the other subcommands this one reads Mongo before it can decide
            // anything, and its success message is a public announcement in the ticket
            // channel. The deferral is therefore public, which costs the two guards
            // below their ephemerality.
            await interaction.deferReply();

            const ticket = await TicketSchema.findOne({ channelId: interaction.channel.id, status: 'open' });

            if (!ticket)
                return interaction.editReply({ content: 'Cette commande ne peut être utilisée que dans un salon de ticket ouvert.' });

            const config = await getGuildConfig(interaction.guild.id).catch(() => null);

            if (!canCloseTicket(interaction.member, interaction.user.id, ticket, config))
                return interaction.editReply({ content: 'Tu n\'as pas la permission de fermer ce ticket.' });

            await interaction.editReply({ content: `Ticket fermé par ${interaction.user}. Ce salon sera supprimé dans 5 secondes.` });
            await TicketSchema.findOneAndUpdate({ channelId: interaction.channel.id }, { status: 'closed' });
            setTimeout(() => interaction.channel.delete().catch(() => {}), 5000);
        }

        if (sub === 'stats') {
            if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild))
                return interaction.reply({ content: 'Tu as besoin de la permission **Gérer le serveur**.', flags: MessageFlags.Ephemeral });

            await interaction.deferReply({ flags: MessageFlags.Ephemeral });

            const [config, open, closed] = await Promise.all([
                getGuildConfig(interaction.guild.id),
                TicketSchema.countDocuments({ guildId: interaction.guild.id, status: 'open' }),
                TicketSchema.countDocuments({ guildId: interaction.guild.id, status: 'closed' }),
            ]);

            const embed = new EmbedBuilder()
                .setTitle('Statistiques des tickets')
                .addFields(
                    { name: 'Total créés', value: `${config?.ticketCount ?? 0}`, inline: true },
                    { name: 'Ouverts', value: `${open}`, inline: true },
                    { name: 'Fermés', value: `${closed}`, inline: true },
                )
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setTimestamp();

            return interaction.editReply({ embeds: [embed] });
        }

        if (sub === 'reset') {
            if (!interaction.member.permissions.has(PermissionFlagsBits.Administrator))
                return interaction.reply({ content: 'Tu as besoin de la permission **Administrateur**.', flags: MessageFlags.Ephemeral });

            await interaction.deferReply({ flags: MessageFlags.Ephemeral });

            await Promise.all([
                updateGuildConfig(interaction.guild.id, { ticketCount: 0 }),
                TicketSchema.deleteMany({ guildId: interaction.guild.id }),
            ]);

            return interaction.editReply({ content: 'Compteur de tickets réinitialisé. Le prochain ticket sera `#0001`.' });
        }
    },
};