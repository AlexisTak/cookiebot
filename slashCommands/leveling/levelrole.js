const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, MessageFlags } = require('discord.js');
const { getGuildConfig, updateGuildConfig } = require('../../utils/guildConfig');
const { memberOutranks } = require('../../utils/roles');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('levelrole')
        .setDescription('Manage roles that are automatically granted when a member reaches a level.')
        .setDescriptionLocalizations({ fr: 'Gère les rôles attribués automatiquement quand un membre atteint un niveau.' })
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(sub =>
            sub.setName('set')
                .setDescription('Assign a role to a level (replaces an existing mapping at the same level).')
                .setDescriptionLocalizations({ fr: 'Associe un rôle à un niveau (remplace l\'association existante au même niveau).' })
                .addIntegerOption(o =>
                    o.setName('level').setDescription('Level at which the role is granted.')
.setDescriptionLocalizations({ fr: 'Niveau auquel le rôle est attribué.' }).setRequired(true).setMinValue(1))
                .addRoleOption(o =>
                    o.setName('role').setDescription('Role to grant.')
.setDescriptionLocalizations({ fr: 'Rôle à accorder.' }).setRequired(true)))
        .addSubcommand(sub =>
            sub.setName('remove')
                .setDescription('Remove the level role mapping at a specific level.')
                .setDescriptionLocalizations({ fr: 'Retire l\'association rôle-niveau à un niveau précis.' })
                .addIntegerOption(o =>
                    o.setName('level').setDescription('Level to remove the mapping for.')
.setDescriptionLocalizations({ fr: 'Niveau dont l\'association doit être retirée.' }).setRequired(true).setMinValue(1)))
        .addSubcommand(sub =>
            sub.setName('list')
                .setDescription('Show all configured level role mappings for this server.')
                .setDescriptionLocalizations({ fr: 'Affiche toutes les associations rôle-niveau configurées sur ce serveur.' })),

    permissions: PermissionFlagsBits.ManageGuild,

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const sub = interaction.options.getSubcommand();
        const guildData = await getGuildConfig(interaction.guild.id);
        const levelRoles = guildData?.levelRoles ?? [];

        if (sub === 'list') {
            if (levelRoles.length === 0) {
                return interaction.editReply({ content: 'Aucun rôle de niveau configuré. Utilise `/levelrole set` pour en ajouter un.' });
            }

            const sorted = [...levelRoles].sort((a, b) => a.level - b.level);
            const embed = new EmbedBuilder()
                .setTitle('Rôles de niveau')
                .setColor(0x5865f2)
                .setDescription(
                    sorted.map(lr => `**Level ${lr.level}** → <@&${lr.roleId}>`).join('\n')
                );
            return interaction.editReply({ embeds: [embed] });
        }

        if (sub === 'set') {
            const level = interaction.options.getInteger('level');
            const role  = interaction.options.getRole('role');

            if (role.managed) {
                return interaction.editReply({ content: 'Ce rôle est géré par une intégration et ne peut pas être attribué.' });
            }
            if (role.id === interaction.guild.id) {
                return interaction.editReply({ content: 'Tu ne peux pas définir `@everyone` comme rôle de niveau.' });
            }
            if (interaction.guild.members.me.roles.highest.position <= role.position) {
                return interaction.editReply({ content: 'Je ne peux pas attribuer ce rôle — il est égal ou supérieur à mon rôle le plus élevé.' });
            }
            if (!memberOutranks(interaction.member, role)) {
                return interaction.editReply({ content: `Tu ne peux pas définir **${role.name}** comme récompense de niveau — il est égal ou supérieur à ton rôle le plus élevé.` });
            }

            const updated = levelRoles.filter(lr => lr.level !== level);
            updated.push({ level, roleId: role.id });
            await updateGuildConfig(interaction.guild.id, { levelRoles: updated });

            return interaction.editReply({ content: `Rôle de niveau défini : **niveau ${level}** → ${role}` });
        }

        if (sub === 'remove') {
            const level = interaction.options.getInteger('level');
            const exists = levelRoles.some(lr => lr.level === level);

            if (!exists) {
                return interaction.editReply({ content: `Aucune association de rôle trouvée pour le **niveau ${level}**.` });
            }

            await updateGuildConfig(interaction.guild.id, {
                levelRoles: levelRoles.filter(lr => lr.level !== level),
            });

            return interaction.editReply({ content: `Association de rôle retirée pour le **niveau ${level}**.` });
        }
    },
};
