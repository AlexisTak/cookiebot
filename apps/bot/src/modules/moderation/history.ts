import type { ModuleContext, Sanction, SanctionType } from '@cookiebot/shared';
import { EmbedBuilder, MessageFlags, type ChatInputCommandInteraction } from 'discord.js';

const HISTORY_LIMIT = 10;
/** Un field d'embed Discord plafonne à 1024 caractères ; le motif à 500. */
const REASON_MAX = 200;
const COLOR_GRAY = 0x99aab5;

const TYPE_LABELS: Record<SanctionType, string> = {
  warn: 'avertissement',
  mute: 'mute',
  kick: 'expulsion',
  ban: 'bannissement',
};

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/**
 * Pur : reçoit des `Sanction`, rend un embed. Aucune dépendance à un client
 * Discord, à la base ou à Redis — testable sans harnais.
 */
export function buildHistoryEmbed(userId: string, sanctions: Sanction[]): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setTitle('Historique de modération')
    .setColor(COLOR_GRAY)
    .setFooter({ text: userId })
    .setTimestamp(new Date());

  if (sanctions.length === 0) {
    return embed.setDescription(`Aucune sanction pour <@${userId}>.`);
  }

  return embed
    .setDescription(`${sanctions.length} dernière(s) sanction(s) de <@${userId}>.`)
    .addFields(
      sanctions.map((s) => ({
        name: `${TYPE_LABELS[s.type]} — <t:${Math.floor(s.createdAt.getTime() / 1000)}:d>`,
        value: `Par <@${s.moderatorId}> — ${truncate(s.reason, REASON_MAX)}`,
      })),
    );
}

/**
 * `/history` ne passe pas par le pipeline : c'est une lecture. Pas de cible à
 * sanctionner, pas de hiérarchie à comparer, rien à défaire. L'y forcer
 * tordrait le contrat de `SanctionSpec`.
 */
export async function handleHistory(
  ctx: ModuleContext,
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  if (interaction.guildId === null) {
    await interaction.reply({
      content: 'Cette commande ne fonctionne que dans un serveur.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // La requête peut dépasser les 3 s si le projet Supabase sort de veille.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const user = interaction.options.getUser('user', true);
  const sanctions = await ctx.db.sanction.listByUser(interaction.guildId, user.id, HISTORY_LIMIT);

  await interaction.editReply({ embeds: [buildHistoryEmbed(user.id, sanctions)] });
}
