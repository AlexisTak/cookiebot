import { randomUUID } from 'node:crypto';
import type { CreateSanction, ModuleContext } from '@cookiebot/shared';
import {
  MessageFlags,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
} from 'discord.js';
import { createSanction } from '../../lib/createSanction.js';
import { ModerationError, REFUSAL_MESSAGES, assertCanModerate } from '../../lib/permissions.js';
import { tryDm } from './dm.js';
import type { SanctionSpec } from './specs.js';

/** Code d'erreur Discord « Unknown Member ». */
const UNKNOWN_MEMBER = 10_007;

const VERBS = { warn: 'averti', kick: 'expulsé', ban: 'banni' } as const;

export interface ExecuteOptions {
  reason: string;
  deleteMessageDays?: number;
}

/**
 * Résout la cible, ou `null` si elle n'est pas membre du serveur.
 *
 * On ne rattrape QUE `10007`. Un `.catch(() => null)` nu confondrait « absent
 * du serveur » et « Discord est en panne » : le bot bannirait par identifiant
 * sur une coupure réseau. Toute autre erreur remonte.
 */
async function fetchTarget(guild: Guild, userId: string): Promise<GuildMember | null> {
  try {
    return await guild.members.fetch(userId);
  } catch (error) {
    if ((error as { code?: unknown }).code === UNKNOWN_MEMBER) return null;
    throw error;
  }
}

/**
 * `createSanctionSchema` est une union discriminée : seul `ban` porte
 * `deleteMessageDays`. L'identifiant est un `randomUUID()` de Node — la
 * migration accepte « snowflake Discord ou nanoid », donc aucune dépendance
 * supplémentaire n'est nécessaire.
 */
function buildInput(
  spec: SanctionSpec,
  ids: { guildId: string; userId: string; moderatorId: string },
  opts: ExecuteOptions,
): CreateSanction {
  const base = { id: randomUUID(), ...ids, reason: opts.reason };
  if (spec.type === 'ban') {
    return { ...base, type: 'ban', deleteMessageDays: opts.deleteMessageDays };
  }
  return { ...base, type: spec.type };
}

/**
 * La séquence d'une sanction, et elle seule.
 *
 * Chaque commande fournit une `SanctionSpec` ; le pipeline garde le monopole
 * de l'ordre et de la politique d'échec. Les écrire ici plutôt que dans chaque
 * commande est le seul moyen qu'elles ne divergent pas.
 *
 * Ordre action → persistance : aucune transaction ne couvre à la fois
 * PostgreSQL et l'API Discord. Enregistrer d'abord puis échouer le ban
 * laisserait une sanction fantôme dans /history, déjà publiée vers mod-logs
 * par Redis — irrattrapable. Bannir d'abord puis échouer l'insertion laisse
 * un membre banni sans trace : loggué, signalé au modérateur. On choisit la
 * seconde, car /history ne doit jamais mentir par excès.
 */
export async function executeSanction(
  ctx: ModuleContext,
  interaction: ChatInputCommandInteraction,
  spec: SanctionSpec,
  opts: ExecuteOptions,
): Promise<void> {
  const guild = interaction.guild;
  if (guild === null) {
    await interaction.reply({
      content: 'Cette commande ne fonctionne que dans un serveur.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  // Fetch + DM + action + insertion dépassent les 3 s de Discord. Éphémère :
  // la réponse ne concerne que le modérateur, mod-logs assure la trace publique.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const targetUser = interaction.options.getUser('user', true);

  let target: GuildMember | null;
  try {
    target = await fetchTarget(guild, targetUser.id);
  } catch (error) {
    ctx.logger.error({ error, userId: targetUser.id }, 'Résolution de la cible impossible');
    await interaction.editReply({
      content: "Impossible de vérifier la cible auprès de Discord. Aucune action n'a été prise.",
    });
    return;
  }

  if (spec.requiresPresentMember && target === null) {
    await interaction.editReply({ content: "Cette personne n'est pas membre du serveur." });
    return;
  }

  const moderator = await guild.members.fetch(interaction.user.id);

  try {
    assertCanModerate({ guild, moderator, target, permission: spec.permission });
  } catch (error) {
    if (error instanceof ModerationError) {
      await interaction.editReply({ content: REFUSAL_MESSAGES[error.refusal] });
      return;
    }
    throw error;
  }

  // Avant l'action : après un kick/ban, plus de serveur commun, plus de DM.
  const dmDelivered = await tryDm({
    client: ctx.client,
    logger: ctx.logger,
    userId: targetUser.id,
    guildName: guild.name,
    type: spec.type,
    reason: opts.reason,
  });

  try {
    await spec.apply(guild, targetUser.id, opts.reason, {
      deleteMessageDays: opts.deleteMessageDays,
    });
  } catch (error) {
    ctx.logger.error({ error, type: spec.type, userId: targetUser.id }, 'Action Discord en échec');
    await interaction.editReply({
      content: "L'action a échoué côté Discord. Rien n'a été enregistré.",
    });
    return;
  }

  const verb = VERBS[spec.type];

  try {
    // `sanction.guild_id references guild(id)` : sans cet upsert, l'insertion
    // viole la contrainte de clé étrangère sur un serveur jamais rencontré.
    await ctx.db.guild.upsert(guild.id, guild.name);
    await createSanction(
      ctx,
      buildInput(
        spec,
        { guildId: guild.id, userId: targetUser.id, moderatorId: interaction.user.id },
        opts,
      ),
    );
  } catch (error) {
    ctx.logger.error(
      { error, type: spec.type, userId: targetUser.id },
      'Sanction appliquée mais non enregistrée',
    );
    await interaction.editReply({
      content:
        `<@${targetUser.id}> a été ${verb}, mais la sanction n'a pas pu être ` +
        `**enregistrée**. Signale-le à un administrateur.`,
    });
    return;
  }

  // La réponse signale les dégradations : le modérateur doit savoir que la
  // personne n'a pas été prévenue.
  const suffix = dmDelivered ? '' : " (la personne n'a pas pu être prévenue en DM)";
  await interaction.editReply({ content: `<@${targetUser.id}> a été ${verb}.${suffix}` });
}
