const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder } = require('discord.js');
const { getGuildConfig, updateGuildConfig } = require('../../utils/guildConfig');
const { startLockdown, endLockdown, ensureQuarantineOverwrites } = require('../../utils/antiRaid');
const { randomColor } = require('../../utils/embeds');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('antiraid')
        .setDescription('Configure and control the anti-raid system.')
        .setDescriptionLocalizations({ fr: 'Configure et pilote le système anti-raid.' })
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(sub =>
            sub.setName('setrole')
                .setDescription('Set the quarantine role assigned to new members during a lockdown.')
                .setDescriptionLocalizations({ fr: 'Définit le rôle de quarantaine attribué aux nouveaux membres pendant un confinement.' })
                .addRoleOption(o =>
                    o.setName('role')
                        .setDescription('The holding/quarantine role.')
                        .setDescriptionLocalizations({ fr: 'Le rôle de mise à l\'écart ou de quarantaine.' })
                        .setRequired(true)))
        .addSubcommand(sub =>
            sub.setName('lock')
                .setDescription('Manually activate a raid lockdown for this server.')
                .setDescriptionLocalizations({ fr: 'Active manuellement un confinement anti-raid sur ce serveur.' }))
        .addSubcommand(sub =>
            sub.setName('unlock')
                .setDescription('Lift the active raid lockdown. Quarantined members remain held.')
                .setDescriptionLocalizations({ fr: 'Lève le confinement anti-raid en cours. Les membres en quarantaine y restent.' }))
        .addSubcommand(sub =>
            sub.setName('release')
                .setDescription('Remove the quarantine role from a single member (false-positive recovery).')
                .setDescriptionLocalizations({ fr: 'Retire le rôle de quarantaine à un membre (correction d\'un faux positif).' })
                .addUserOption(o =>
                    o.setName('member')
                        .setDescription('The member to release from quarantine.')
                        .setDescriptionLocalizations({ fr: 'Le membre à sortir de quarantaine.' })
                        .setRequired(true)))
        .addSubcommand(sub =>
            sub.setName('config')
                .setDescription('Configure auto-detection thresholds and toggle automatic lockdowns.')
                .setDescriptionLocalizations({ fr: 'Configure les seuils de détection et active ou désactive le confinement automatique.' })
                .addIntegerOption(o =>
                    o.setName('threshold')
                        .setDescription('Number of joins that triggers auto-lockdown.')
                        .setDescriptionLocalizations({ fr: 'Nombre d\'arrivées déclenchant le confinement automatique.' })
                        .setMinValue(2)
                        .setMaxValue(100)
                        .setRequired(false))
                .addIntegerOption(o =>
                    o.setName('window')
                        .setDescription('Time window in seconds for the join threshold.')
                        .setDescriptionLocalizations({ fr: 'Fenêtre de temps en secondes pour le seuil d\'arrivées.' })
                        .setMinValue(3)
                        .setMaxValue(300)
                        .setRequired(false))
                .addBooleanOption(o =>
                    o.setName('enabled')
                        .setDescription('Enable or disable automatic raid detection.')
                        .setDescriptionLocalizations({ fr: 'Active ou désactive la détection automatique des raids.' })
                        .setRequired(false)))
        .addSubcommand(sub =>
            sub.setName('status')
                .setDescription('Show the current anti-raid configuration and lockdown state.')
                .setDescriptionLocalizations({ fr: 'Affiche la configuration anti-raid actuelle et l\'état du confinement.' })),

    permissions: PermissionFlagsBits.ManageGuild,

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const { guild } = interaction;
        const sub = interaction.options.getSubcommand();
        const guildData = await getGuildConfig(guild.id);

        // ── setrole ──────────────────────────────────────────────────────────────
        if (sub === 'setrole') {
            const role = interaction.options.getRole('role');

            if (role.managed) {
                return interaction.editReply({ content: 'Un rôle géré par un bot ne peut pas servir de rôle de quarantaine.' });
            }
            if (role.id === guild.id) {
                return interaction.editReply({ content: 'Le rôle @everyone ne peut pas servir de rôle de quarantaine.' });
            }
            if (guild.members.me.roles.highest.position <= role.position) {
                return interaction.editReply({
                    content: `Je ne peux pas attribuer ${role} — il est égal ou supérieur à mon rôle le plus élevé.`,
                });
            }

            await updateGuildConfig(guild.id, { antiRaidQuarantineRoleId: role.id });

            // Apply channel overwrites immediately so the role is ready before any lockdown.
            await ensureQuarantineOverwrites(guild, role);

            return interaction.editReply({
                content:
                    `Rôle de quarantaine défini sur ${role}. Les permissions de salon ont été appliquées — le rôle est exclu de tous les salons.\n` +
                    `Use \`/antiraid lock\` to activate a manual lockdown, or configure auto-detection with \`/antiraid config\`.`,
            });
        }

        // ── lock ─────────────────────────────────────────────────────────────────
        if (sub === 'lock') {
            if (!guildData?.antiRaidQuarantineRoleId) {
                return interaction.editReply({
                    content: 'Aucun rôle de quarantaine n\'est configuré. Exécute d\'abord `/antiraid setrole`.',
                });
            }
            if (guildData?.antiRaidLocked) {
                return interaction.editReply({ content: 'Un confinement est déjà actif.' });
            }

            await startLockdown(guild, guildData, { auto: false, triggeredBy: interaction.user });
            return interaction.editReply({ content: '🔒 Confinement activé. Les nouveaux membres seront mis en quarantaine jusqu\'à `/antiraid unlock`.' });
        }

        // ── unlock ───────────────────────────────────────────────────────────────
        if (sub === 'unlock') {
            if (!guildData?.antiRaidLocked) {
                return interaction.editReply({ content: 'Aucun confinement n\'est actif.' });
            }

            const { released } = await endLockdown(guild, guildData, { by: interaction.user });
            const count = released?.length ?? 0;
            return interaction.editReply({
                content:
                    `🔓 Confinement levé. Les nouveaux membres pourront de nouveau rejoindre normalement.\n` +
                    (count > 0
                        ? `**${count} quarantined member${count !== 1 ? 's' : ''} released.** A full list was posted to the alert channel.`
                        : 'No members were quarantined during the lockdown.'),
            });
        }

        // ── release ──────────────────────────────────────────────────────────────
        if (sub === 'release') {
            if (!guildData?.antiRaidQuarantineRoleId) {
                return interaction.editReply({ content: 'Aucun rôle de quarantaine n\'est configuré.' });
            }

            const user = interaction.options.getUser('member');
            const member = await guild.members.fetch(user.id).catch(() => null);

            if (!member) {
                return interaction.editReply({ content: 'Ce membre n\'est pas sur ce serveur.' });
            }

            const role = guild.roles.cache.get(guildData.antiRaidQuarantineRoleId);
            if (!role) {
                return interaction.editReply({ content: 'Le rôle de quarantaine configuré n\'existe plus.' });
            }

            if (!member.roles.cache.has(role.id)) {
                return interaction.editReply({ content: `${member} n'a pas le rôle de quarantaine.` });
            }

            await member.roles.remove(role, `Anti-raid: released by ${interaction.user.tag}`);
            return interaction.editReply({ content: `✅ Rôle de quarantaine retiré à ${member}. Ce membre peut de nouveau accéder au serveur normalement.` });
        }

        // ── config ───────────────────────────────────────────────────────────────
        if (sub === 'config') {
            const threshold = interaction.options.getInteger('threshold');
            const window = interaction.options.getInteger('window');
            const enabled = interaction.options.getBoolean('enabled');

            if (threshold === null && window === null && enabled === null) {
                return interaction.editReply({ content: 'Fournis au moins l\'un de : `threshold`, `window` ou `enabled`.' });
            }

            const updates = {};
            if (threshold !== null) updates.antiRaidJoinThreshold = threshold;
            if (window !== null) updates.antiRaidJoinWindow = window;
            if (enabled !== null) updates.antiRaidEnabled = enabled;

            await updateGuildConfig(guild.id, updates);

            const parts = [];
            if (threshold !== null) parts.push(`threshold → **${threshold} joins**`);
            if (window !== null) parts.push(`window → **${window}s**`);
            if (enabled !== null) parts.push(`détection automatique → **${enabled ? 'activée' : 'désactivée'}**`);

            return interaction.editReply({ content: `✅ Configuration anti-raid mise à jour : ${parts.join(', ')}.` });
        }

        // ── status ───────────────────────────────────────────────────────────────
        if (sub === 'status') {
            const quarantineRole = guildData?.antiRaidQuarantineRoleId
                ? guild.roles.cache.get(guildData.antiRaidQuarantineRoleId)
                : null;

            const alertChannel = guildData?.antiRaidAlertChannelId
                ? guild.channels.cache.get(guildData.antiRaidAlertChannelId)
                : null;

            const lockdownLine = guildData?.antiRaidLocked
                ? `🔒 **ACTIVE** — started <t:${Math.floor(new Date(guildData.antiRaidLockedAt).getTime() / 1000)}:R>`
                : '🔓 Not active';

            const embed = new EmbedBuilder()
                .setColor(randomColor())
                .setTitle('État de l\'anti-raid')
                .addFields(
                    { name: 'Lockdown', value: lockdownLine, inline: false },
                    { name: 'Auto-detection', value: guildData?.antiRaidEnabled ? '✅ Enabled' : '❌ Disabled', inline: true },
                    { name: 'Quarantine role', value: quarantineRole ? `${quarantineRole}` : '*Not set*', inline: true },
                    { name: 'Alert channel', value: alertChannel ? `${alertChannel}` : '*Falls back to log channel*', inline: true },
                    {
                        name: 'Trigger threshold',
                        value: `${guildData?.antiRaidJoinThreshold ?? 10} joins in ${guildData?.antiRaidJoinWindow ?? 10}s`,
                        inline: false,
                    }
                )
                .setTimestamp();

            return interaction.editReply({ embeds: [embed] });
        }
    },
};
