const { SlashCommandBuilder, ChannelType, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { buildPanel } = require('../../handlers/components/tempvcPanel');
const { getGuildConfig, updateGuildConfig } = require('../../utils/guildConfig');
const log = require('../../utils/log');
const logger = log.scope('tempvc');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('tempvc')
        .setDescription('Manage temporary voice channels.')
        .setDescriptionLocalizations({ fr: 'Gère les salons vocaux temporaires.' })
        .addSubcommand(sub =>
            sub.setName('create')
                .setDescription('Create a temporary voice channel')
                .setDescriptionLocalizations({ fr: 'Crée un salon vocal temporaire' })
                .addStringOption(option =>
                    option.setName('name')
                        .setDescription('Name of the voice channel')
                        .setDescriptionLocalizations({ fr: 'Nom du salon vocal' })
                        .setRequired(true))
                .addBooleanOption(option =>
                    option.setName('locked')
                        .setDescription('Lock the channel so only invited members can join')
                        .setDescriptionLocalizations({ fr: 'Verrouille le salon pour que seuls les membres invités puissent le rejoindre' })
                        .setRequired(false))
                .addIntegerOption(option =>
                    option.setName('limit')
                        .setDescription('Max number of members (2–99, leave empty for unlimited)')
                        .setDescriptionLocalizations({ fr: 'Nombre maximal de membres (2–99, laisse vide pour illimité)' })
                        .setRequired(false)
                        .setMinValue(2)
                        .setMaxValue(99)))
        .addSubcommand(sub =>
            sub.setName('invite')
                .setDescription('Invite a user to your locked temp VC')
                .setDescriptionLocalizations({ fr: 'Invite un membre dans ton salon vocal temporaire verrouillé' })
                .addUserOption(option =>
                    option.setName('user')
                        .setDescription('The user to invite')
                        .setDescriptionLocalizations({ fr: 'Le membre à inviter' })
                        .setRequired(true)))
        .addSubcommand(sub =>
            sub.setName('setup')
                .setDescription('Set the category where temp VCs are created (Manage Server).')
                .setDescriptionLocalizations({ fr: 'Définit la catégorie où sont créés les salons vocaux temporaires (Gérer le serveur).' })
                .addChannelOption(option =>
                    option.setName('category')
                        .setDescription('The category to create temp VCs in (leave empty to clear).')
                        .setDescriptionLocalizations({ fr: 'La catégorie où créer les salons vocaux temporaires (laisse vide pour effacer).' })
                        .addChannelTypes(ChannelType.GuildCategory)
                        .setRequired(false))),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        const member = interaction.member;

        if (sub === 'setup') {
            if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
                return interaction.reply({ content: 'Tu as besoin de la permission **Gérer le serveur** pour configurer les salons vocaux temporaires.', flags: MessageFlags.Ephemeral });
            }

            const category = interaction.options.getChannel('category');
            await updateGuildConfig(interaction.guild.id, { tempVcCategoryId: category?.id ?? null });

            return interaction.reply({
                content: category
                    ? `Temp VCs will now be created in the **${category.name}** category.`
                    : 'Temp VC category cleared — channels will be created in the same category as the caller.',
                flags: MessageFlags.Ephemeral,
            });
        }

        if (sub === 'create') {
            const voiceChannel = member.voice.channel;
            if (!voiceChannel) {
                return interaction.reply({ content: 'Tu dois être dans un salon vocal pour créer un salon temporaire.', flags: MessageFlags.Ephemeral });
            }

            const name = interaction.options.getString('name');
            const locked = interaction.options.getBoolean('locked') ?? false;
            const limit = interaction.options.getInteger('limit') ?? 0;

            const config = await getGuildConfig(interaction.guild.id);
            const parentId = config?.tempVcCategoryId ?? voiceChannel.parentId;

            const permissionOverwrites = [
                {
                    id: interaction.guild.roles.everyone,
                    deny: locked ? [PermissionFlagsBits.Connect] : [],
                },
                {
                    id: member.id,
                    allow: [PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels],
                },
                {
                    id: interaction.client.user.id,
                    allow: [PermissionFlagsBits.Connect, PermissionFlagsBits.MoveMembers],
                },
            ];

            let tempChannel;
            try {
                tempChannel = await interaction.guild.channels.create({
                    name,
                    type: ChannelType.GuildVoice,
                    parent: parentId,
                    userLimit: limit,
                    permissionOverwrites,
                });
            } catch (error) {
                logger.error('Channel creation error:', error);
                return interaction.reply({ content: 'Impossible de créer le salon vocal. Vérifie que j\'ai la permission **Gérer les salons**.', flags: MessageFlags.Ephemeral });
            }

            if (!interaction.client.tempVCs) interaction.client.tempVCs = new Map();
            interaction.client.tempVCs.set(tempChannel.id, member.id);

            await member.voice.setChannel(tempChannel).catch(err => {
                logger.error('Failed to move member:', err);
            });

            await tempChannel.send(buildPanel(tempChannel)).catch(err => {
                logger.error('Failed to send control panel:', err);
            });

            const limitText = limit === 0 ? 'illimité' : `${limit}`;
            const lockedText = locked ? 'verrouillé' : 'ouvert';
            return interaction.reply({
                content: `**${name}** créé (${lockedText}, ${limitText} places).`,
                flags: MessageFlags.Ephemeral,
            });
        }

        if (sub === 'invite') {
            const voiceChannel = member.voice.channel;
            if (!voiceChannel) {
                return interaction.reply({ content: 'Tu dois être dans ton salon temporaire pour inviter quelqu\'un.', flags: MessageFlags.Ephemeral });
            }

            const tempVCs = interaction.client.tempVCs;
            if (!tempVCs?.has(voiceChannel.id)) {
                return interaction.reply({ content: 'Tu n\'es pas dans un salon vocal temporaire.', flags: MessageFlags.Ephemeral });
            }

            if (tempVCs.get(voiceChannel.id) !== member.id) {
                return interaction.reply({ content: 'Seul le créateur du salon temporaire peut inviter des membres.', flags: MessageFlags.Ephemeral });
            }

            const target = interaction.options.getUser('user');
            if (target.id === member.id) {
                return interaction.reply({ content: 'Tu ne peux pas t\'inviter toi-même.', flags: MessageFlags.Ephemeral });
            }

            try {
                await voiceChannel.permissionOverwrites.edit(target.id, {
                    [PermissionFlagsBits.Connect]: true,
                });

                const targetMember = await interaction.guild.members.fetch(target.id).catch(() => null);
                await targetMember?.send(
                    `**${member.user.username}** invited you to join **${voiceChannel.name}** in **${interaction.guild.name}**.`
                ).catch(() => {});

                return interaction.reply({ content: `**${target.username}** a été invité à rejoindre **${voiceChannel.name}**.`, flags: MessageFlags.Ephemeral });
            } catch (error) {
                logger.error('Invite error:', error);
                return interaction.reply({ content: 'Impossible d\'inviter ce membre.', flags: MessageFlags.Ephemeral });
            }
        }
    },
};
