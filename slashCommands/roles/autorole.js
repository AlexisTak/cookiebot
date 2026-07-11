const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { updateGuildConfig, getGuildConfig } = require('../../utils/guildConfig');
const { memberOutranks } = require('../../utils/roles');

// How many roles.add calls are in flight at once during /autorole sync.
const SYNC_BATCH_SIZE = 10;

module.exports = {
    data: new SlashCommandBuilder()
        .setName('autorole')
        .setDescription('Manage the role automatically assigned to new members.')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(sub =>
            sub.setName('set')
                .setDescription('Set the role to assign to every new member on join.')
                .addRoleOption(o =>
                    o.setName('role')
                        .setDescription('Role to auto-assign.')
                        .setRequired(true)))
        .addSubcommand(sub =>
            sub.setName('remove')
                .setDescription('Disable autorole (stop assigning a role on join).'))
        .addSubcommand(sub =>
            sub.setName('sync')
                .setDescription('Give the autorole to members who joined before it was configured.'))
        .addSubcommand(sub =>
            sub.setName('view')
                .setDescription('Show the current autorole setting.')),

    permissions: PermissionFlagsBits.ManageGuild,

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const { guild } = interaction;
        const sub = interaction.options.getSubcommand();

        if (sub === 'set') {
            const role = interaction.options.getRole('role');

            if (role.managed) {
                return interaction.editReply({ content: 'Bot-managed roles cannot be used as the autorole.' });
            }
            if (role.id === guild.id) {
                return interaction.editReply({ content: 'The @everyone role cannot be used as the autorole.' });
            }
            if (guild.members.me.roles.highest.position <= role.position) {
                return interaction.editReply({ content: `I can't assign ${role} — it's higher than or equal to my highest role.` });
            }
            if (!memberOutranks(interaction.member, role)) {
                return interaction.editReply({ content: `You can't set ${role} as the autorole — it is at or above your highest role.` });
            }

            await updateGuildConfig(guild.id, { autoroleId: role.id });
            return interaction.editReply({ content: `Autorole set to ${role}. New members will receive it on join.` });
        }

        if (sub === 'remove') {
            await updateGuildConfig(guild.id, { autoroleId: null });
            return interaction.editReply({ content: 'Autorole has been disabled.' });
        }

        if (sub === 'sync') {
            const config = await getGuildConfig(guild.id);
            if (!config?.autoroleId) {
                return interaction.editReply({ content: 'No autorole is set. Use `/autorole set` to configure one.' });
            }

            const role = guild.roles.cache.get(config.autoroleId);
            if (!role) {
                return interaction.editReply({ content: 'The configured autorole no longer exists. Set a new one with `/autorole set`.' });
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
                    : 'No autorole is set. Use `/autorole set` to configure one.',
            });
        }
    },
};
