const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const PunishmentSchema = require('../../models/PunishmentSchema');
const { parseDuration, schedulePunishment } = require('../../utils/punishments');
const { formatDuration } = require('../../utils/duration');
const { createCase } = require('../../utils/cases');
const log = require('../../utils/log');
const logger = log.scope('ban');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ban')
        .setDescription('Ban a member from the server.')
        .setDescriptionLocalizations({ fr: 'Bannit un membre du serveur.' })
        .addUserOption(option =>
            option.setName('user')
                .setDescription('The user to ban')
                .setDescriptionLocalizations({ fr: 'Le membre à bannir' })
                .setRequired(true))
        .addStringOption(option =>
            option.setName('duration')
                .setDescription('Duration of the ban (e.g. 7d, 24h). Omit for permanent.')
                .setDescriptionLocalizations({ fr: 'Durée du bannissement (ex. 7d, 24h). Laisse vide pour un bannissement permanent.' })
                .setRequired(false))
        .addStringOption(option =>
            option.setName('reason')
                .setDescription('Reason for the ban')
                .setDescriptionLocalizations({ fr: 'Raison du bannissement' })
                .setRequired(false))
        .addIntegerOption(option =>
            option.setName('delete_messages')
                .setDescription('How many days of messages to delete (0-7)')
                .setDescriptionLocalizations({ fr: 'Nombre de jours de messages à supprimer (0-7)' })
                .setMinValue(0)
                .setMaxValue(7)
                .setRequired(false))
        .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),

    permissions: PermissionFlagsBits.BanMembers,

    async execute(interaction) {
        try {
            const target = interaction.options.getMember('user');
            const durStr = interaction.options.getString('duration');
            const reason = interaction.options.getString('reason') ?? 'No reason provided';
            const deleteDays = interaction.options.getInteger('delete_messages') ?? 0;

            if (!target) {
                return interaction.reply({ content: 'Ce membre n\'est pas sur ce serveur.', flags: MessageFlags.Ephemeral });
            }

            if (interaction.member.roles.highest.position <= target.roles.highest.position) {
                return interaction.reply({ content: 'Tu ne peux pas bannir quelqu\'un dont le rôle est égal ou supérieur au tien.', flags: MessageFlags.Ephemeral });
            }

            if (!target.bannable) {
                return interaction.reply({ content: 'Je ne peux pas bannir ce membre (vérifie la position de mon rôle).', flags: MessageFlags.Ephemeral });
            }

            let durationMs = null;
            if (durStr) {
                durationMs = parseDuration(durStr);
                if (!durationMs) {
                    return interaction.reply({ content: 'Format de durée invalide. Utilise un nombre suivi de `s`, `m`, `h` ou `d` (ex. `7d`).', flags: MessageFlags.Ephemeral });
                }
            }

            await target.send(
                durationMs
                    ? `You have been temporarily banned from **${interaction.guild.name}** for **${formatDuration(durationMs)}**. Reason: ${reason}`
                    : `You have been permanently banned from **${interaction.guild.name}**. Reason: ${reason}`
            ).catch(() => {});

            await target.ban({ reason, deleteMessageSeconds: deleteDays * 86400 });

            if (durationMs) {
                const expiresAt = new Date(Date.now() + durationMs);
                const durationLabel = formatDuration(durationMs);
                const [punishment, modCase] = await Promise.all([
                    PunishmentSchema.create({ type: 'ban', guildId: interaction.guild.id, userId: target.id, expiresAt }),
                    createCase({ guildId: interaction.guild.id, type: 'ban', userId: target.id, moderatorId: interaction.user.id, reason, duration: durationLabel }),
                ]);
                schedulePunishment(interaction.client, punishment);
                return interaction.reply({
                    content: `**${target.user.tag}** banni pour **${durationLabel}** — raison : \`${reason}\` | Case #${modCase.caseId}`,
                });
            }

            const modCase = await createCase({ guildId: interaction.guild.id, type: 'ban', userId: target.id, moderatorId: interaction.user.id, reason });
            return interaction.reply({ content: `**${target.user.tag}** banni — raison : \`${reason}\` | Case #${modCase.caseId}` });
        } catch (err) {
            logger.error('Error:', err);
            const method = interaction.replied || interaction.deferred ? 'editReply' : 'reply';
            await interaction[method]({ content: 'Une erreur est survenue en tentant de bannir ce membre.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
    },
};
