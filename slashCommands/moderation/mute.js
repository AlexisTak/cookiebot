const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { getGuildConfig } = require('../../utils/guildConfig');
const PunishmentSchema = require('../../models/PunishmentSchema');
const { parseDuration, schedulePunishment } = require('../../utils/punishments');
const { formatDuration } = require('../../utils/duration');
const { createCase } = require('../../utils/cases');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('mute')
        .setDescription('Mute a member by assigning the mute role.')
        .setDescriptionLocalizations({ fr: 'Mute un membre en lui attribuant le rôle de mute.' })
        .addUserOption(option =>
            option.setName('user')
                .setDescription('The user to mute')
                .setDescriptionLocalizations({ fr: 'Le membre à mute' })
                .setRequired(true))
        .addStringOption(option =>
            option.setName('duration')
                .setDescription('Duration of the mute (e.g. 10m, 2h, 1d). Omit for permanent.')
                .setDescriptionLocalizations({ fr: 'Durée du mute (ex. 10m, 2h, 1d). Laisse vide pour un mute permanent.' })
                .setRequired(false))
        .addStringOption(option =>
            option.setName('reason')
                .setDescription('Reason for the mute')
                .setDescriptionLocalizations({ fr: 'Raison du mute' })
                .setRequired(false))
        .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

    permissions: PermissionFlagsBits.ModerateMembers,

    async execute(interaction) {
        const target = interaction.options.getMember('user');
        const durStr = interaction.options.getString('duration');
        const reason = interaction.options.getString('reason') ?? 'No reason provided';

        if (!target) {
            return interaction.reply({ content: 'Ce membre n\'est pas sur ce serveur.', flags: MessageFlags.Ephemeral });
        }

        if (interaction.member.roles.highest.position <= target.roles.highest.position) {
            return interaction.reply({ content: 'Tu ne peux pas mute quelqu\'un dont le rôle est égal ou supérieur au tien.', flags: MessageFlags.Ephemeral });
        }

        const guildData = await getGuildConfig(interaction.guild.id);

        if (!guildData?.muteRoleId) {
            return interaction.reply({ content: 'Aucun rôle de mute défini. Utilise d\'abord `/setmuterole`.', flags: MessageFlags.Ephemeral });
        }

        const muteRole = interaction.guild.roles.cache.get(guildData.muteRoleId);

        if (!muteRole) {
            return interaction.reply({ content: 'Le rôle de mute configuré n\'existe plus. Utilise `/setmuterole` pour en définir un nouveau.', flags: MessageFlags.Ephemeral });
        }

        if (target.roles.cache.has(muteRole.id)) {
            return interaction.reply({ content: 'Ce membre est déjà mute.', flags: MessageFlags.Ephemeral });
        }

        let durationMs = null;
        if (durStr) {
            durationMs = parseDuration(durStr);
            if (!durationMs) {
                return interaction.reply({ content: 'Format de durée invalide. Utilise un nombre suivi de `s`, `m`, `h` ou `d` (ex. `30m`).', flags: MessageFlags.Ephemeral });
            }
        }

        await interaction.deferReply();

        // Only set overwrites on channels that don't already have one for this role,
        // to avoid hammering the API on every mute when the role is already configured.
        const textChannels = interaction.guild.channels.cache.filter(c => c.isTextBased() && !c.permissionOverwrites.cache.has(muteRole.id));
        const voiceChannels = interaction.guild.channels.cache.filter(c => c.isVoiceBased() && !c.permissionOverwrites.cache.has(muteRole.id));

        if (textChannels.size || voiceChannels.size) {
            await Promise.allSettled([
                ...textChannels.map(c => c.permissionOverwrites.edit(muteRole, {
                    SendMessages: false,
                    SendMessagesInThreads: false,
                    AddReactions: false,
                })),
                ...voiceChannels.map(c => c.permissionOverwrites.edit(muteRole, {
                    Speak: false,
                    Connect: false,
                })),
            ]);
        }

        await target.roles.add(muteRole, reason);

        if (durationMs) {
            const expiresAt = new Date(Date.now() + durationMs);
            const durationLabel = formatDuration(durationMs);
            const [punishment, modCase] = await Promise.all([
                PunishmentSchema.create({ type: 'mute', guildId: interaction.guild.id, userId: target.id, expiresAt, muteRoleId: muteRole.id }),
                createCase({ guildId: interaction.guild.id, type: 'mute', userId: target.id, moderatorId: interaction.user.id, reason, duration: durationLabel }),
            ]);
            schedulePunishment(interaction.client, punishment);
            return interaction.editReply({
                content: `**${target.user.tag}** mute pour **${durationLabel}** — raison : \`${reason}\` | Case #${modCase.caseId}`,
            });
        }

        const modCase = await createCase({ guildId: interaction.guild.id, type: 'mute', userId: target.id, moderatorId: interaction.user.id, reason });
        return interaction.editReply({ content: `**${target.user.tag}** mute — raison : \`${reason}\` | Case #${modCase.caseId}` });
    },
};
