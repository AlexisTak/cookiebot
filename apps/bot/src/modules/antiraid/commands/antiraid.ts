import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import type { ChatInputCommandInteraction } from 'discord.js';
import type { ModuleContext } from '@cookiebot/shared';
import { unlockGuild } from '../actions.js';
import type { AntiraidConfig } from '../config.js';

const MIN_JOIN_THRESHOLD = 2;
const MIN_WINDOW_SECONDS = 5;
const MAX_WINDOW_SECONDS = 600;

type Handler = (
  ctx: ModuleContext<AntiraidConfig>,
  interaction: ChatInputCommandInteraction,
) => Promise<void>;

async function status(
  ctx: ModuleContext<AntiraidConfig>,
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const config = await ctx.config.get(guildId);
  const lines = [
    `**Salon d'alerte :** ${config.alertChannelId === null ? '(aucun — le module est inerte)' : `<#${config.alertChannelId}>`}`,
    `**Seuil :** ${config.joinThreshold} arrivées en ${config.joinWindowSeconds} s`,
    `**Compte récent :** < ${config.youngAccountHours} h, ratio ${config.youngAccountRatio}`,
    `**Cooldown d'alerte :** ${config.alertCooldownSeconds} s`,
    `**Lot maximum :** ${config.maxBatchSize}`,
    `**Niveau restauré à la levée :** ${config.normalVerificationLevel}`,
  ];
  await interaction.reply({ content: lines.join('\n'), flags: MessageFlags.Ephemeral });
}

async function setChannel(
  ctx: ModuleContext<AntiraidConfig>,
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const channel = interaction.options.getChannel('channel', true);
  await ctx.config.set(guildId, { alertChannelId: channel.id });
  await interaction.reply({
    content: `Alertes envoyées dans <#${channel.id}>.`,
    flags: MessageFlags.Ephemeral,
  });
}

/**
 * Valide en amont plutôt que de laisser `ctx.config.set` lever une `ZodError` :
 * celle-ci laisserait l'interaction sans réponse, et Discord afficherait
 * « l'application n'a pas répondu ».
 */
async function setThresholds(
  ctx: ModuleContext<AntiraidConfig>,
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const joins = interaction.options.getInteger('joins', true);
  const window = interaction.options.getInteger('window', true);

  if (joins < MIN_JOIN_THRESHOLD) {
    await interaction.reply({
      content: `Le seuil d'arrivées doit être d'au moins ${MIN_JOIN_THRESHOLD}.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  if (window < MIN_WINDOW_SECONDS || window > MAX_WINDOW_SECONDS) {
    await interaction.reply({
      content: `La fenêtre doit être comprise entre ${MIN_WINDOW_SECONDS} et ${MAX_WINDOW_SECONDS} secondes.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await ctx.config.set(guildId, { joinThreshold: joins, joinWindowSeconds: window });
  await interaction.reply({
    content: `Seuil réglé : ${joins} arrivées en ${window} s.`,
    flags: MessageFlags.Ephemeral,
  });
}

/**
 * Issue de secours. Le bouton « Lever » dépend d'un `alertId` stocké dans Redis ;
 * si la clé expire ou que Redis est purgé, le serveur resterait verrouillé sans
 * bouton pour le libérer. Cette commande ne lit que la config.
 */
async function unlock(
  ctx: ModuleContext<AntiraidConfig>,
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const guildId = interaction.guildId;
  const guild = interaction.guild;
  if (guildId === null || guild === null) return;

  const config = await ctx.config.get(guildId);
  await unlockGuild(guild, config.normalVerificationLevel, '[antiraid] levée manuelle');
  await interaction.reply({ content: 'Lockdown levé.', flags: MessageFlags.Ephemeral });
}

const HANDLERS: Record<string, Handler> = {
  status,
  'set-channel': setChannel,
  'set-thresholds': setThresholds,
  unlock,
};

export const antiraidCommand = {
  name: 'antiraid',
  data: new SlashCommandBuilder()
    .setName('antiraid')
    .setDescription("Configure l'anti-raid et lève un lockdown")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName('status').setDescription('Affiche la configuration actuelle'))
    .addSubcommand((s) =>
      s
        .setName('set-channel')
        .setDescription('Choisit le salon des alertes')
        .addChannelOption((o) => o.setName('channel').setDescription('Le salon').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('set-thresholds')
        .setDescription('Règle le seuil de détection')
        .addIntegerOption((o) =>
          o
            .setName('joins')
            .setDescription("Nombre d'arrivées")
            .setRequired(true)
            .setMinValue(2)
            .setMaxValue(100),
        )
        .addIntegerOption((o) =>
          o
            .setName('window')
            .setDescription('Fenêtre en secondes')
            .setRequired(true)
            .setMinValue(5)
            .setMaxValue(600),
        ),
    )
    .addSubcommand((s) => s.setName('unlock').setDescription('Lève le lockdown (issue de secours)'))
    .toJSON(),
  execute: async (
    ctx: ModuleContext<AntiraidConfig>,
    interaction: ChatInputCommandInteraction,
  ): Promise<void> => {
    const handler = HANDLERS[interaction.options.getSubcommand()];
    if (handler === undefined) {
      await interaction.reply({
        content: 'Sous-commande inconnue.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await handler(ctx, interaction);
  },
};
