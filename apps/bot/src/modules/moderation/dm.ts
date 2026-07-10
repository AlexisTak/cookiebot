import type { Client } from 'discord.js';
import type { Logger } from 'pino';
import type { StatelessSanctionType } from './specs.js';

const LABELS: Record<StatelessSanctionType, string> = {
  warn: 'averti',
  kick: 'expulsé',
  ban: 'banni',
};

export interface TryDmArgs {
  client: Client;
  logger: Logger;
  userId: string;
  guildName: string;
  type: StatelessSanctionType;
  reason: string;
}

/**
 * Prévient la personne sanctionnée. Best-effort : ne lève JAMAIS.
 *
 * Appelé AVANT l'action : après un kick ou un ban, le bot et la personne
 * n'ont plus de serveur en commun, et Discord refuse alors le DM.
 *
 * Contrepartie assumée : si l'action échoue ensuite, la personne a été
 * prévenue à tort. C'est rare, et c'est loggué.
 */
export async function tryDm(args: TryDmArgs): Promise<boolean> {
  const { client, logger, userId, guildName, type, reason } = args;
  try {
    const user = await client.users.fetch(userId);
    await user.send({
      content: `Tu as été **${LABELS[type]}** du serveur **${guildName}**.\nMotif : ${reason}`,
    });
    return true;
  } catch (error) {
    // Un DM fermé est le cas courant, pas une panne : `warn`, pas `error`.
    logger.warn({ error, userId }, 'DM de sanction non délivré');
    return false;
  }
}
