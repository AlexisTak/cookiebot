const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { formatDuration } = require('../../utils/music');
const log = require('../../utils/log');
const logger = log.scope('queue');

const PAGE_SIZE = 10;

module.exports = {
    data: new SlashCommandBuilder()
        .setName('queue')
        .setDescription('Show the current queue.')
        .setDescriptionLocalizations({ fr: 'Affiche la file d\'attente actuelle.' })
        .addIntegerOption(option =>
            option.setName('page')
                .setDescription('Page number')
                .setDescriptionLocalizations({ fr: 'Numéro de page' })
                .setMinValue(1)
        ),

    async execute(interaction, client) {
        const player = client.lavalink.getPlayer(interaction.guild.id);

        if (!player || !player.queue.current) {
            return interaction.reply({ content: 'Aucune musique n\'est en cours de lecture.', flags: MessageFlags.Ephemeral });
        }

        try {
            const queue = player.queue.tracks;
            const page = (interaction.options.getInteger('page') ?? 1) - 1;
            const totalPages = Math.max(1, Math.ceil(queue.length / PAGE_SIZE));

            if (page >= totalPages) {
                return interaction.reply({ content: `La page ${page + 1} n'existe pas. La dernière page est ${totalPages}.`, flags: MessageFlags.Ephemeral });
            }

            const current = player.queue.current;
            const slice = queue.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

            const currentDuration = current.info.isStream ? 'LIVE' : formatDuration(current.info.duration);
            const nowPlaying = `[${current.info.title}] — ${current.info.author} · [${currentDuration}]`;

            const upNext = slice.length > 0
                ? slice.map((t, i) => {
                    const dur = t.info.isStream ? 'LIVE' : formatDuration(t.info.duration);
                    return `**${page * PAGE_SIZE + i + 1}.** [${t.info.title}](${t.info.uri})\n-# ${t.info.author} • ${dur}`;
                }).join('\n')
                : '*No more tracks in queue.*';

            const embed = new EmbedBuilder()
                .setColor(Math.floor(Math.random() * 0xFFFFFF))
                .setAuthor({ name: 'Queue', iconURL: client.user.displayAvatarURL({ size: 32 }) })
                .setDescription(`**Lecture en cours :**\n${nowPlaying}\n\n**À suivre :**\n${upNext}`)
                .setThumbnail(current.info.artworkUrl ?? null)
                .setFooter({ text: `Page ${page + 1}/${totalPages} · ${queue.length} piste(s) dans la file` });

            await interaction.reply({ embeds: [embed] });
        } catch (error) {
            logger.error('Lavalink error:', error);
            await interaction.reply({ content: 'Impossible de récupérer la file d\'attente. Réessaie.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
    },
};
