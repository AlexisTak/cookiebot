const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, MessageFlags } = require('discord.js');
const { getGuildConfig, updateGuildConfig } = require('../../utils/guildConfig');
const { formatDuration: formatMsDuration } = require('../../utils/duration');

const ACTION_LABELS = { timeout: 'Timeout', kick: 'Kick', ban: 'Ban' };

function formatDuration(seconds) {
    if (!seconds) return '—';
    return formatMsDuration(seconds * 1000);
}

function parseDuration(str) {
    const match = str.match(/^(\d+)(s|m|h|d)$/i);
    if (!match) return null;
    const value = parseInt(match[1]);
    const units = { s: 1, m: 60, h: 3600, d: 86400 };
    return value * units[match[2].toLowerCase()];
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('warnthreshold')
        .setDescription('Configure automatic punishments that trigger at a warning count.')
        .setDescriptionLocalizations({ fr: 'Configure les sanctions automatiques déclenchées à un nombre d\'avertissements.' })
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(sub =>
            sub.setName('set')
                .setDescription('Add or update a threshold (replaces an existing one at the same count).')
                .setDescriptionLocalizations({ fr: 'Ajoute ou modifie un palier (remplace celui existant au même nombre).' })
                .addIntegerOption(o =>
                    o.setName('count').setDescription('Warning count that triggers this action.')
.setDescriptionLocalizations({ fr: 'Nombre d\'avertissements déclenchant cette action.' }).setRequired(true).setMinValue(1))
                .addStringOption(o =>
                    o.setName('action').setDescription('Action to take.')
.setDescriptionLocalizations({ fr: 'Action à appliquer.' }).setRequired(true)
                        .addChoices(
                            { name: 'Timeout', value: 'timeout' },
                            { name: 'Kick',    value: 'kick' },
                            { name: 'Ban',     value: 'ban' },
                        ))
                .addStringOption(o =>
                    o.setName('duration').setDescription('Timeout duration (e.g. 30m, 2h, 1d) — required for timeout action.')
.setDescriptionLocalizations({ fr: 'Durée de l\'exclusion (ex. 30m, 2h, 1d) — obligatoire pour l\'action timeout.' }).setRequired(false)))
        .addSubcommand(sub =>
            sub.setName('remove')
                .setDescription('Remove the threshold at a specific warning count.')
                .setDescriptionLocalizations({ fr: 'Retire le palier à un nombre d\'avertissements précis.' })
                .addIntegerOption(o =>
                    o.setName('count').setDescription('Warning count to remove.')
.setDescriptionLocalizations({ fr: 'Nombre d\'avertissements dont le palier doit être retiré.' }).setRequired(true).setMinValue(1)))
        .addSubcommand(sub =>
            sub.setName('list')
                .setDescription('Show all configured thresholds for this server.')
                .setDescriptionLocalizations({ fr: 'Affiche tous les paliers configurés sur ce serveur.' })),

    permissions: PermissionFlagsBits.ManageGuild,

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const sub = interaction.options.getSubcommand();
        const guildData = await getGuildConfig(interaction.guild.id);
        const thresholds = guildData?.warnThresholds ?? [];

        if (sub === 'list') {
            if (thresholds.length === 0) {
                return interaction.editReply({ content: 'Aucun palier d\'avertissement configuré. Utilise `/warnthreshold set` pour en ajouter un.' });
            }

            const sorted = [...thresholds].sort((a, b) => a.count - b.count);
            const embed = new EmbedBuilder()
                .setTitle('Paliers d\'avertissement')
                .setColor(0xFFA500)
                .setDescription(
                    sorted.map(t =>
                        `**${t.count} warning${t.count === 1 ? '' : 's'}** → ${ACTION_LABELS[t.action]}` +
                        (t.action === 'timeout' ? ` (${formatDuration(t.duration)})` : '')
                    ).join('\n')
                );
            return interaction.editReply({ embeds: [embed] });
        }

        if (sub === 'set') {
            const count    = interaction.options.getInteger('count');
            const action   = interaction.options.getString('action');
            const durStr   = interaction.options.getString('duration');

            let duration = null;
            if (action === 'timeout') {
                if (!durStr) {
                    return interaction.editReply({ content: 'Une durée est obligatoire pour l\'action timeout (ex. `30m`, `2h`, `1d`).' });
                }
                duration = parseDuration(durStr);
                if (!duration) {
                    return interaction.editReply({ content: 'Format de durée invalide. Utilise un nombre suivi de `s`, `m`, `h` ou `d` (ex. `30m`).' });
                }
                // Discord's max timeout is 28 days
                if (duration > 2419200) {
                    return interaction.editReply({ content: 'La durée d\'exclusion ne peut pas dépasser 28 jours.' });
                }
            }

            const updated = thresholds.filter(t => t.count !== count);
            updated.push({ count, action, duration });

            await updateGuildConfig(interaction.guild.id, { warnThresholds: updated });

            const label = action === 'timeout' ? `Timeout (${formatDuration(duration)})` : ACTION_LABELS[action];
            return interaction.editReply({
                content: `Palier défini : **${count} avertissement${count === 1 ? '' : 's'}** → **${label}**`,
            });
        }

        if (sub === 'remove') {
            const count = interaction.options.getInteger('count');
            const exists = thresholds.some(t => t.count === count);

            if (!exists) {
                return interaction.editReply({ content: `Aucun palier trouvé à **${count}** avertissement${count === 1 ? '' : 's'}.` });
            }

            await updateGuildConfig(interaction.guild.id, {
                warnThresholds: thresholds.filter(t => t.count !== count),
            });

            return interaction.editReply({ content: `Palier retiré à **${count}** avertissement${count === 1 ? '' : 's'}.` });
        }
    },
};
