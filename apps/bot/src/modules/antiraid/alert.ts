// apps/bot/src/modules/antiraid/alert.ts
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import type { Redis } from 'ioredis';
import type { AntiraidAction } from '@cookiebot/shared';

export const ANTIRAID_CUSTOM_ID_PREFIX = 'antiraid';
const ALERT_TTL_SECONDS = 86_400;

/** Actions cliquables sur l'alerte. `unlock` n'apparaît qu'après un lockdown. */
const CLICKABLE = new Set<AntiraidAction>(['lockdown', 'unlock', 'kick', 'ban', 'ignored']);

export interface AlertRecord {
  guildId: string;
  /** Tout ce qui a rejoint dans la fenêtre. Sert au contexte, jamais de cible. */
  userIds: string[];
  /** Le SEUL lot actionnable : les comptes récents. */
  youngUserIds: string[];
  detectedAt: number;
}

export interface ParsedCustomId {
  action: AntiraidAction;
  confirmed: boolean;
  alertId: string;
}

export function alertKey(alertId: string): string {
  return `antiraid:alert:${alertId}`;
}

/**
 * Un `customId` Discord plafonne à 100 caractères : cinquante IDs n'y tiennent
 * pas. Le lot vit dans Redis, le bouton ne porte qu'un `alertId` court.
 */
export async function storeAlert(
  redis: Redis,
  alertId: string,
  record: AlertRecord,
): Promise<void> {
  await redis.set(alertKey(alertId), JSON.stringify(record), 'EX', ALERT_TTL_SECONDS);
}

/**
 * Rend `null` si la clé a expiré ou si le JSON est corrompu. Le handler répondra
 * que l'alerte n'est plus actionnable, plutôt que d'agir sur un lot vide.
 */
export async function loadAlert(redis: Redis, alertId: string): Promise<AlertRecord | null> {
  const raw = await redis.get(alertKey(alertId));
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as AlertRecord;
  } catch {
    return null;
  }
}

export function parseCustomId(customId: string): ParsedCustomId | null {
  const parts = customId.split(':');
  if (parts[0] !== ANTIRAID_CUSTOM_ID_PREFIX) return null;

  const action = parts[1];
  if (action === undefined || !CLICKABLE.has(action as AntiraidAction)) return null;

  if (parts[2] === 'confirm') {
    const alertId = parts[3];
    if (alertId === undefined || alertId.length === 0) return null;
    return { action: action as AntiraidAction, confirmed: true, alertId };
  }

  const alertId = parts[2];
  if (alertId === undefined || alertId.length === 0) return null;
  return { action: action as AntiraidAction, confirmed: false, alertId };
}

export function buildAlertEmbed(record: AlertRecord, windowSeconds: number): EmbedBuilder {
  const sample = record.youngUserIds
    .slice(0, 10)
    .map((id) => `<@${id}>`)
    .join(', ');
  return new EmbedBuilder()
    .setTitle('Raid suspecté')
    .setColor(0xff0000)
    .setDescription(
      `**${record.userIds.length}** arrivées en ${windowSeconds} s, dont ` +
        `**${record.youngUserIds.length}** comptes récents.\n\n` +
        `Les actions ne visent que les comptes récents.`,
    )
    .addFields({
      name: 'Comptes récents (échantillon)',
      value: sample.length === 0 ? '(aucun)' : sample,
    })
    .setTimestamp(new Date(record.detectedAt));
}

export function buildAlertButtons(alertId: string): ActionRowBuilder<ButtonBuilder> {
  const id = (action: AntiraidAction): string =>
    `${ANTIRAID_CUSTOM_ID_PREFIX}:${action}:${alertId}`;
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(id('lockdown'))
      .setLabel('Lockdown')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(id('kick'))
      .setLabel('Kick le lot')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(id('ban')).setLabel('Ban le lot').setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(id('ignored'))
      .setLabel('Ignorer')
      .setStyle(ButtonStyle.Secondary),
  );
}

/**
 * Kick et ban demandent un second clic. Un bouton « Ban les 11 » actionnable en
 * un clic dans un salon de modération est un accident qui attend de se produire.
 */
export function buildConfirmButtons(
  action: Extract<AntiraidAction, 'kick' | 'ban'>,
  alertId: string,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${ANTIRAID_CUSTOM_ID_PREFIX}:${action}:confirm:${alertId}`)
      .setLabel(`Confirmer le ${action}`)
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`${ANTIRAID_CUSTOM_ID_PREFIX}:ignored:${alertId}`)
      .setLabel('Annuler')
      .setStyle(ButtonStyle.Secondary),
  );
}
