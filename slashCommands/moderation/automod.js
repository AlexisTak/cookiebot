const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder } = require('discord.js');
const { getGuildConfig, updateGuildConfig, ensureGuildConfig } = require('../../utils/guildConfig');
const { formatDuration } = require('../../utils/duration');

const MAX_TIMEOUT_SECONDS = 2419200; // Discord maximum: 28 days
const MAX_BANNED_WORDS = 200;

function parseDuration(str) {
    const match = str.match(/^(\d+)(s|m|h|d)$/i);
    if (!match) return null;
    const value = parseInt(match[1]);
    const units = { s: 1, m: 60, h: 3600, d: 86400 };
    return value * units[match[2].toLowerCase()];
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('automod')
        .setDescription('Configure auto-moderation for this server.')
        .setDescriptionLocalizations({ fr: 'Configure l\'auto-modération de ce serveur.' })
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(sub =>
            sub.setName('toggle')
                .setDescription('Enable or disable auto-moderation entirely.')
                .setDescriptionLocalizations({ fr: 'Active ou désactive entièrement l\'auto-modération.' }))
        .addSubcommand(sub =>
            sub.setName('filter')
                .setDescription('Enable or disable a specific filter.')
                .setDescriptionLocalizations({ fr: 'Active ou désactive un filtre précis.' })
                .addStringOption(o =>
                    o.setName('name').setDescription('Filter to toggle.')
.setDescriptionLocalizations({ fr: 'Filtre à activer ou désactiver.' }).setRequired(true)
                        .addChoices(
                            { name: 'Mots interdits', value: 'automodBannedWords' },
                            { name: 'Spam/Flood',   value: 'automodSpam' },
                            { name: 'Mentions',     value: 'automodMentions' },
                            { name: 'Invite Links', value: 'automodInvites' },
                        )))
        .addSubcommand(sub =>
            sub.setName('action')
                .setDescription('Set what happens when a message is filtered.')
                .setDescriptionLocalizations({ fr: 'Définit ce qui se passe lorsqu\'un message est filtré.' })
                .addStringOption(o =>
                    o.setName('type').setDescription('Action to take.')
.setDescriptionLocalizations({ fr: 'Action à appliquer.' }).setRequired(true)
                        .addChoices(
                            { name: 'Delete only', value: 'delete' },
                            { name: 'Delete + Warn', value: 'warn' },
                            { name: 'Delete + Timeout', value: 'timeout' },
                        ))
                .addStringOption(o =>
                    o.setName('duration').setDescription('Timeout duration (e.g. 5m, 1h) — required for the timeout action.')
.setDescriptionLocalizations({ fr: 'Durée de l\'exclusion (ex. 5m, 1h) — obligatoire pour l\'action timeout.' }).setRequired(false)))
        .addSubcommand(sub =>
            sub.setName('mentionlimit')
                .setDescription('Set the max mentions allowed per message before it is filtered.')
                .setDescriptionLocalizations({ fr: 'Définit le nombre maximal de mentions autorisées par message avant filtrage.' })
                .addIntegerOption(o =>
                    o.setName('count').setDescription('Mention limit (default 5).')
.setDescriptionLocalizations({ fr: 'Limite de mentions (5 par défaut).' }).setMinValue(1).setRequired(true)))
        .addSubcommandGroup(group =>
            group.setName('word')
                .setDescription('Manage the banned word list.')
                .setDescriptionLocalizations({ fr: 'Gère la liste des mots interdits.' })
                .addSubcommand(sub =>
                    sub.setName('add')
                        .setDescription('Add a word to the banned word list.')
                        .setDescriptionLocalizations({ fr: 'Ajoute un mot à la liste des mots interdits.' })
                        .addStringOption(o => o.setName('word').setDescription('Word to ban.')
.setDescriptionLocalizations({ fr: 'Mot à interdire.' }).setMaxLength(100).setRequired(true)))
                .addSubcommand(sub =>
                    sub.setName('remove')
                        .setDescription('Remove a word from the banned word list.')
                        .setDescriptionLocalizations({ fr: 'Retire un mot de la liste des mots interdits.' })
                        .addStringOption(o => o.setName('word').setDescription('Word to unban.')
.setDescriptionLocalizations({ fr: 'Mot à autoriser de nouveau.' }).setMaxLength(100).setRequired(true)))
                .addSubcommand(sub =>
                    sub.setName('list')
                        .setDescription('List all banned words.')
                        .setDescriptionLocalizations({ fr: 'Liste tous les mots interdits.' })))
        .addSubcommand(sub =>
            sub.setName('view')
                .setDescription('View the current auto-moderation configuration.')
                .setDescriptionLocalizations({ fr: 'Affiche la configuration actuelle de l\'auto-modération.' })),

    permissions: PermissionFlagsBits.ManageGuild,

    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const { guild } = interaction;
        const group = interaction.options.getSubcommandGroup(false);
        const sub = interaction.options.getSubcommand();

        if (group === 'word') {
            const guildData = await ensureGuildConfig(guild.id);
            const wordList = guildData.automodBannedWordList ?? [];

            if (sub === 'add') {
                const word = interaction.options.getString('word').trim().toLowerCase();
                if (!word) return interaction.editReply({ content: 'Fournis un mot valide.' });
                if (wordList.includes(word)) return interaction.editReply({ content: `**${word}** est déjà interdit.` });
                if (wordList.length >= MAX_BANNED_WORDS) {
                    return interaction.editReply({ content: `La liste des mots interdits est limitée à ${MAX_BANNED_WORDS} mots.` });
                }

                await updateGuildConfig(guild.id, { automodBannedWordList: [...wordList, word] });
                return interaction.editReply({ content: `**${word}** ajouté à la liste des mots interdits.` });
            }

            if (sub === 'remove') {
                const word = interaction.options.getString('word').trim().toLowerCase();
                if (!wordList.includes(word)) return interaction.editReply({ content: `**${word}** ne figure pas dans la liste des mots interdits.` });

                await updateGuildConfig(guild.id, { automodBannedWordList: wordList.filter(w => w !== word) });
                return interaction.editReply({ content: `**${word}** retiré de la liste des mots interdits.` });
            }

            if (sub === 'list') {
                if (!wordList.length) return interaction.editReply({ content: 'Aucun mot interdit configuré.' });

                const embed = new EmbedBuilder()
                    .setTitle('Mots interdits')
                    .setColor(Math.floor(Math.random() * 0xFFFFFF))
                    .setDescription(wordList.map(w => `\`${w}\``).join(', '));
                return interaction.editReply({ embeds: [embed] });
            }
            return;
        }

        if (sub === 'toggle') {
            const guildData = await ensureGuildConfig(guild.id);
            const enabled = !guildData.automodEnabled;
            await updateGuildConfig(guild.id, { automodEnabled: enabled });
            const status = enabled ? '**activée**' : '**désactivée**';
            return interaction.editReply({ content: `L'auto-modération est désormais ${status} sur **${guild.name}**.` });
        }

        if (sub === 'filter') {
            const name = interaction.options.getString('name');
            const guildData = await ensureGuildConfig(guild.id);
            const enabled = !guildData[name];
            await updateGuildConfig(guild.id, { [name]: enabled });

            const labels = {
                automodBannedWords: 'Mots interdits',
                automodSpam: 'Spam/Flood',
                automodMentions: 'Mentions',
                automodInvites: 'Invite Links',
            };
            const status = enabled ? '**activé**' : '**désactivé**';
            return interaction.editReply({ content: `Le filtre ${labels[name]} est désormais ${status}.` });
        }

        if (sub === 'action') {
            const type = interaction.options.getString('type');
            const durStr = interaction.options.getString('duration');

            const update = { automodAction: type };

            if (type === 'timeout') {
                if (!durStr) {
                    return interaction.editReply({ content: 'Une durée est obligatoire pour l\'action timeout (ex. `5m`, `1h`, `1d`).' });
                }
                const duration = parseDuration(durStr);
                if (!duration) {
                    return interaction.editReply({ content: 'Format de durée invalide. Utilise un nombre suivi de `s`, `m`, `h` ou `d` (ex. `5m`).' });
                }
                if (duration > MAX_TIMEOUT_SECONDS) {
                    return interaction.editReply({ content: 'La durée d\'exclusion ne peut pas dépasser 28 jours.' });
                }
                update.automodTimeoutSeconds = duration;
            }

            await updateGuildConfig(guild.id, update);

            const label = type === 'timeout'
                ? `Delete + Timeout (${formatDuration(update.automodTimeoutSeconds * 1000)})`
                : type === 'warn' ? 'Delete + Warn' : 'Delete only';
            return interaction.editReply({ content: `Action d'auto-modération définie sur **${label}**.` });
        }

        if (sub === 'mentionlimit') {
            const count = interaction.options.getInteger('count');
            await updateGuildConfig(guild.id, { automodMentionLimit: count });
            return interaction.editReply({ content: `Limite de mentions définie sur **${count}**.` });
        }

        if (sub === 'view') {
            const config = await getGuildConfig(guild.id);
            const wordList = config?.automodBannedWordList ?? [];
            const actionLabels = { delete: 'Delete only', warn: 'Delete + Warn', timeout: 'Delete + Timeout' };
            const action = config?.automodAction ?? 'delete';

            const embed = new EmbedBuilder()
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setTitle('Configuration de l\'auto-modération')
                .addFields(
                    { name: 'Status', value: config?.automodEnabled ? '✅ Enabled' : '❌ Disabled', inline: true },
                    { name: 'Action', value: actionLabels[action] + (action === 'timeout' ? ` (${formatDuration((config?.automodTimeoutSeconds ?? 300) * 1000)})` : ''), inline: true },
                    { name: 'Mots interdits', value: config?.automodBannedWords ? `✅ Enabled (${wordList.length} word${wordList.length === 1 ? '' : 's'})` : '❌ Disabled', inline: true },
                    { name: 'Spam/Flood', value: config?.automodSpam ? '✅ Enabled' : '❌ Disabled', inline: true },
                    { name: 'Mentions', value: config?.automodMentions ? `✅ Enabled (limit ${config?.automodMentionLimit ?? 5})` : '❌ Disabled', inline: true },
                    { name: 'Invite Links', value: config?.automodInvites ? '✅ Enabled' : '❌ Disabled', inline: true },
                );

            return interaction.editReply({ embeds: [embed] });
        }
    },
};
