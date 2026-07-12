const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const BirthdaySchema = require('../../models/BirthdaySchema');

const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTH_NAMES = [
    'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
    'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
];

function isValidDate(month, day) {
    if (month < 1 || month > 12) return false;
    return day >= 1 && day <= MONTH_DAYS[month - 1];
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('birthday')
        .setDescription('Manage your birthday.')
        .setDescriptionLocalizations({ fr: 'Gère ton anniversaire.' })
        .addSubcommand(sub =>
            sub.setName('set')
                .setDescription('Set your birthday for this server.')
                .setDescriptionLocalizations({ fr: 'Enregistre ton anniversaire sur ce serveur.' })
                .addIntegerOption(o => o.setName('month').setDescription('Birth month (1-12)')
.setDescriptionLocalizations({ fr: 'Mois de naissance (1-12)' }).setRequired(true).setMinValue(1).setMaxValue(12))
                .addIntegerOption(o => o.setName('day').setDescription('Birth day (1-31)')
.setDescriptionLocalizations({ fr: 'Jour de naissance (1-31)' }).setRequired(true).setMinValue(1).setMaxValue(31))
                .addIntegerOption(o => o.setName('year').setDescription('Birth year (optional, kept private)')
.setDescriptionLocalizations({ fr: 'Année de naissance (facultatif, gardée privée)' }).setRequired(false).setMinValue(1900).setMaxValue(new Date().getFullYear()))
        )
        .addSubcommand(sub =>
            sub.setName('unset')
                .setDescription('Remove your saved birthday for this server.')
                .setDescriptionLocalizations({ fr: 'Supprime ton anniversaire enregistré sur ce serveur.' })
        )
        .addSubcommand(sub =>
            sub.setName('view')
                .setDescription('View your saved birthday for this server.')
                .setDescriptionLocalizations({ fr: 'Affiche ton anniversaire enregistré sur ce serveur.' })
        ),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();

        if (sub === 'set') {
            const month = interaction.options.getInteger('month');
            const day = interaction.options.getInteger('day');
            const year = interaction.options.getInteger('year');

            // Date validation is synchronous, so it can still answer immediately.
            if (!isValidDate(month, day)) {
                return interaction.reply({ content: `${MONTH_NAMES[month - 1] ?? 'Ce mois'} n'a pas de jour ${day}.`, flags: MessageFlags.Ephemeral });
            }

            // Every answer this command gives is ephemeral, so an ephemeral deferral
            // changes nothing a user can see — it only stops the write from racing the
            // 3s deadline.
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });

            await BirthdaySchema.findOneAndUpdate(
                { guildId: interaction.guild.id, userId: interaction.user.id },
                { $set: { month, day, year: year ?? null, lastAnnounced: null } },
                { upsert: true }
            );

            return interaction.editReply({
                content: `Ton anniversaire est fixé au **${day} ${MONTH_NAMES[month - 1]}**.`,
            });
        }

        if (sub === 'unset') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            await BirthdaySchema.deleteOne({ guildId: interaction.guild.id, userId: interaction.user.id });
            return interaction.editReply({ content: 'Ton anniversaire a été supprimé pour ce serveur.' });
        }

        if (sub === 'view') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const entry = await BirthdaySchema.findOne({ guildId: interaction.guild.id, userId: interaction.user.id });
            if (!entry) {
                return interaction.editReply({ content: 'Tu n\'as pas encore enregistré ton anniversaire sur ce serveur.' });
            }

            return interaction.editReply({
                content: `Ton anniversaire enregistré est le **${entry.day} ${MONTH_NAMES[entry.month - 1]}**${entry.year ? ` (${entry.year})` : ''}.`,
            });
        }
    },
};
