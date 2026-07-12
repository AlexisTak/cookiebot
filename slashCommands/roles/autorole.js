const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { updateGuildConfig, getGuildConfig } = require('../../utils/guildConfig');
const { memberOutranks } = require('../../utils/roles');

// How many roles.add calls are in flight at once during /autorole sync.
const SYNC_BATCH_SIZE = 10;

module.exports = {
    data: new SlashCommandBuilder()
        .setName('autorole')
        .setDescription('Manage the role automatically assigned to new members.')
        .setDescriptionLocalizations({ fr: 'Gère le rôle attribué automatiquement aux nouveaux membres.' })
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(sub =>
            sub.setName('set')
                .setDescription('Set the role to assign to every new member on join.')
                .setDescriptionLocalizations({ fr: 'Définit le rôle à attribuer à chaque nouveau membre à son arrivée.' })
                .addRoleOption(o =>
                    o.setName('role')
                        .setDescription('Role to auto-assign.')
                        .setDescriptionLocalizations({ fr: 'Rôle à attribuer automatiquement.' })
                        .setRequired(true)))
        .addSubcommand(sub =>
            sub.setName('remove')
                .setDescription('Disable autorole (stop assigning a role on join).')
                .setDescriptionLocalizations({ fr: 'Désactive l\'autorôle (n\'attribue plus de rôle à l\'arrivée).' }))
        .addSubcommand(sub =>
            sub.setName('sync')
                .setDescription('Give the autorole to members who joined before it was configured.')
                .setDescriptionLocalizations({ fr: 'Attribue l\'autorôle aux membres arrivés avant sa configuration.' }))
        .addSubcommand(sub =>
            sub.setName('view')
                .setDescription('Show the current autorole setting.')
                .setDescriptionLocalizations({ fr: 'Affiche le réglage actuel de l\'autorôle.' })),

    permissions: PermissionFlagsBits.ManageGuild,

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const { guild } = interaction;
        const sub = interaction.options.getSubcommand();

        if (sub === 'set') {
            const role = interaction.options.getRole('role');

            if (role.managed) {
                return interaction.editReply({ content: 'Un rôle géré par un bot ne peut pas servir d\'autorôle.' });
            }
            if (role.id === guild.id) {
                return interaction.editReply({ content: 'Le rôle @everyone ne peut pas servir d\'autorôle.' });
            }
            if (guild.members.me.roles.highest.position <= role.position) {
                return interaction.editReply({ content: `Je ne peux pas attribuer ${role} — il est égal ou supérieur à mon rôle le plus élevé.` });
            }
            if (!memberOutranks(interaction.member, role)) {
                return interaction.editReply({ content: `Tu ne peux pas définir ${role} comme autorôle — il est égal ou supérieur à ton rôle le plus élevé.` });
            }

            await updateGuildConfig(guild.id, { autoroleId: role.id });
            return interaction.editReply({ content: `Autorôle défini sur ${role}. Les nouveaux membres le recevront à leur arrivée.` });
        }

        if (sub === 'remove') {
            await updateGuildConfig(guild.id, { autoroleId: null });
            return interaction.editReply({ content: 'L\'autorôle a été désactivé.' });
        }

        if (sub === 'sync') {
            const config = await getGuildConfig(guild.id);
            if (!config?.autoroleId) {
                return interaction.editReply({ content: 'Aucun autorôle défini. Utilise `/autorole set` pour en configurer un.' });
            }

            const role = guild.roles.cache.get(config.autoroleId);
            if (!role) {
                return interaction.editReply({ content: 'L\'autorôle configuré n\'existe plus. Définis-en un nouveau avec `/autorole set`.' });
            }

            const members = await guild.members.fetch();
            const pending = [...members.values()].filter(m => !m.user.bot && !m.roles.cache.has(role.id));

            let assigned = 0;
            let failed = 0;

            // Batched rather than one big Promise.all: a guild can have thousands of members, and
            // firing every roles.add at once would blow straight through Discord's rate limit.
            for (let i = 0; i < pending.length; i += SYNC_BATCH_SIZE) {
                const batch = pending.slice(i, i + SYNC_BATCH_SIZE);
                const results = await Promise.allSettled(
                    batch.map(member => member.roles.add(role, 'Autorole sync'))
                );
                for (const result of results) {
                    if (result.status === 'fulfilled') assigned++;
                    else failed++;
                }
            }

            const failedLine = failed ? ` ${failed} failed (missing permissions or role hierarchy).` : '';
            return interaction.editReply({
                content: assigned || failed
                    ? `Autorole sync complete: ${assigned} member${assigned === 1 ? '' : 's'} given ${role}.${failedLine}`
                    : `Every member already has ${role}. Nothing to do.`,
            });
        }

        if (sub === 'view') {
            const config = await getGuildConfig(guild.id);
            const role = config?.autoroleId ? guild.roles.cache.get(config.autoroleId) : null;
            return interaction.editReply({
                content: role
                    ? `Current autorole: ${role}`
                    : 'Aucun autorôle défini. Utilise `/autorole set` pour en configurer un.',
            });
        }
    },
};
