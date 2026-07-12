const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const ReminderSchema = require('../../models/ReminderSchema');

const MAX_ACTIVE_PER_USER = 25;
// setTimeout's delay is a 32-bit signed int internally; anything larger overflows and fires almost
// immediately, so long waits are re-armed in chunks no larger than this.
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

const activeTimers = new Map();

function parseDuration(str) {
    const match = str.match(/^(\d+)(s|m|h|d)$/);
    if (!match) return null;
    const value = parseInt(match[1]);
    const units = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
    return value * units[match[2]];
}

async function sendReminder(client, reminder) {
    activeTimers.delete(String(reminder._id));

    const update = await ReminderSchema.updateOne({ _id: reminder._id, sent: false }, { $set: { sent: true } });
    if (update.modifiedCount === 0) return;

    const channel = await client.channels.fetch(reminder.channelId).catch(() => null);
    if (!channel) return;

    const embed = new EmbedBuilder()
        .setTitle('⏰ Rappel')
        .setColor(Math.floor(Math.random() * 0xFFFFFF))
        .setDescription(reminder.message)
        .setTimestamp();

    await channel.send({ content: `<@${reminder.userId}>`, embeds: [embed] }).catch(() => {});
}

// Schedules a reminder, re-arming in MAX_TIMEOUT_MS-sized chunks so waits longer than
// ~24.8 days don't overflow setTimeout's delay and fire immediately.
function scheduleReminder(client, reminder, remaining) {
    const id = String(reminder._id);

    if (remaining > MAX_TIMEOUT_MS) {
        const timer = setTimeout(() => scheduleReminder(client, reminder, remaining - MAX_TIMEOUT_MS), MAX_TIMEOUT_MS);
        activeTimers.set(id, timer);
        return;
    }

    const timer = setTimeout(() => sendReminder(client, reminder), Math.max(remaining, 0));
    activeTimers.set(id, timer);
}

function cancelScheduledReminder(id) {
    const timer = activeTimers.get(String(id));
    if (timer) {
        clearTimeout(timer);
        activeTimers.delete(String(id));
    }
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('remind')
        .setDescription('Set a personal reminder.')
        .setDescriptionLocalizations({ fr: 'Crée un rappel personnel.' })
        .addSubcommand(sub =>
            sub.setName('set')
                .setDescription('Set a new reminder.')
                .setDescriptionLocalizations({ fr: 'Crée un nouveau rappel.' })
                .addStringOption(o => o.setName('duration').setDescription('Duration e.g. 10m, 2h, 1d')
.setDescriptionLocalizations({ fr: 'Durée, ex. 10m, 2h, 1d' }).setRequired(true))
                .addStringOption(o => o.setName('message').setDescription('What should I remind you about?')
.setDescriptionLocalizations({ fr: 'Que dois-je te rappeler ?' }).setMaxLength(500).setRequired(true)))
        .addSubcommand(sub =>
            sub.setName('list')
                .setDescription('List your active reminders.')
                .setDescriptionLocalizations({ fr: 'Liste tes rappels en cours.' }))
        .addSubcommand(sub =>
            sub.setName('cancel')
                .setDescription('Cancel a reminder.')
                .setDescriptionLocalizations({ fr: 'Annule un rappel.' })
                .addStringOption(o => o.setName('id').setDescription('Reminder ID from /remind list')
.setDescriptionLocalizations({ fr: 'Identifiant du rappel, visible via /remind list' }).setRequired(true))),

    sendReminder,
    scheduleReminder,

    async execute(interaction, client) {
        const sub = interaction.options.getSubcommand();

        if (sub === 'set') {
            if (!interaction.guild) {
                return interaction.reply({ content: 'Les rappels ne peuvent être créés que sur un serveur, pas en message privé.', flags: MessageFlags.Ephemeral });
            }

            const durationStr = interaction.options.getString('duration');
            const message = interaction.options.getString('message').trim();

            const ms = parseDuration(durationStr);
            if (!ms) return interaction.reply({ content: 'Durée invalide. Utilise des formats comme `10m`, `2h`, `1d`.', flags: MessageFlags.Ephemeral });
            if (ms < 10000) return interaction.reply({ content: 'La durée doit être d\'au moins 10 secondes.', flags: MessageFlags.Ephemeral });
            if (ms > 90 * 86400000) return interaction.reply({ content: 'La durée ne peut pas dépasser 90 jours.', flags: MessageFlags.Ephemeral });

            // Everything below hits Mongo. Every answer this command gives is ephemeral,
            // so deferring ephemerally preserves the behaviour exactly. The validation
            // above is synchronous and still answers immediately.
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });

            const activeCount = await ReminderSchema.countDocuments({ userId: interaction.user.id, sent: false });
            if (activeCount >= MAX_ACTIVE_PER_USER) {
                return interaction.editReply({ content: `Tu as déjà ${MAX_ACTIVE_PER_USER} rappels en cours. Annules-en avec \`/remind cancel\`.` });
            }

            const remindAt = new Date(Date.now() + ms);

            const reminder = await ReminderSchema.create({
                userId: interaction.user.id,
                guildId: interaction.guild.id,
                channelId: interaction.channel.id,
                message,
                remindAt,
            });

            scheduleReminder(client, reminder, ms);

            return interaction.editReply({
                content: `C'est noté ! Je te le rappellerai <t:${Math.floor(remindAt.getTime() / 1000)}:R>.`,
            });
        }

        if (sub === 'list') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const reminders = await ReminderSchema.find({ userId: interaction.user.id, sent: false }).sort({ remindAt: 1 });

            if (!reminders.length) {
                return interaction.editReply({ content: 'Tu n\'as aucun rappel en cours.' });
            }

            const lines = reminders.map(r => `• \`${r._id}\` — ${r.message} — <t:${Math.floor(r.remindAt.getTime() / 1000)}:R>`);

            let description = lines.join('\n');
            if (description.length > 4096) {
                description = description.slice(0, 4093) + '...';
            }

            const embed = new EmbedBuilder()
                .setTitle('⏰ Tes rappels')
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setDescription(description);

            return interaction.editReply({ embeds: [embed] });
        }

        if (sub === 'cancel') {
            const id = interaction.options.getString('id').trim();
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });

            const result = await ReminderSchema.deleteOne({ _id: id, userId: interaction.user.id, sent: false }).catch(() => null);
            if (!result || result.deletedCount === 0) {
                return interaction.editReply({ content: 'Aucun rappel en cours avec cet identifiant.' });
            }

            cancelScheduledReminder(id);

            return interaction.editReply({ content: 'Rappel annulé.' });
        }
    },
};
