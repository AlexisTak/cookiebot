import type { Module } from '@cookiebot/shared';
import { PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { z } from 'zod';
import { handleHistory } from './history.js';
import { executeSanction } from './pipeline.js';
import { banSpec, kickSpec, warnSpec } from './specs.js';

/**
 * Le module n'a AUCUNE config : les permissions viennent de Discord via
 * `setDefaultMemberPermissions`, et le salon de logs appartient à mod-logs.
 * Un module ne lit jamais la config d'un autre.
 */
const configSchema = z.object({});
type ModerationConfig = z.infer<typeof configSchema>;

const REASON_MAX = 500;

function withUser(builder: SlashCommandBuilder, description: string): SlashCommandBuilder {
  builder.addUserOption((o) => o.setName('user').setDescription(description).setRequired(true));
  return builder;
}

/** Le motif est obligatoire : un log de modération sans motif ne vaut rien. */
function withReason(builder: SlashCommandBuilder): SlashCommandBuilder {
  builder.addStringOption((o) =>
    o
      .setName('reason')
      .setDescription('Motif de la sanction')
      .setRequired(true)
      .setMaxLength(REASON_MAX),
  );
  return builder;
}

const warnData = withReason(
  withUser(
    new SlashCommandBuilder()
      .setName('warn')
      .setDescription('Avertit un membre')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
    'Membre à avertir',
  ),
).toJSON();

const kickData = withReason(
  withUser(
    new SlashCommandBuilder()
      .setName('kick')
      .setDescription('Expulse un membre')
      .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers),
    'Membre à expulser',
  ),
).toJSON();

const banBuilder = withReason(
  withUser(
    new SlashCommandBuilder()
      .setName('ban')
      .setDescription('Bannit un membre, même absent du serveur')
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),
    'Membre ou identifiant à bannir',
  ),
);
// Plafond imposé par l'API Discord, déjà encodé dans createSanctionSchema.
banBuilder.addIntegerOption((o) =>
  o
    .setName('delete_days')
    .setDescription('Jours de messages à supprimer (0 à 7)')
    .setMinValue(0)
    .setMaxValue(7)
    .setRequired(false),
);
const banData = banBuilder.toJSON();

const historyData = withUser(
  new SlashCommandBuilder()
    .setName('history')
    .setDescription("Affiche l'historique de sanctions d'un membre")
    // L'historique des sanctions d'un membre n'est pas public.
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
  'Membre à consulter',
).toJSON();

const moderation: Module<ModerationConfig> = {
  name: 'moderation',
  description: 'Commandes de modération sans état : /warn, /kick, /ban, /history.',
  configSchema,
  defaultConfig: {},
  commands: [
    {
      name: 'warn',
      data: warnData,
      execute: (ctx, interaction) =>
        executeSanction(ctx, interaction, warnSpec, {
          reason: interaction.options.getString('reason', true),
        }),
    },
    {
      name: 'kick',
      data: kickData,
      execute: (ctx, interaction) =>
        executeSanction(ctx, interaction, kickSpec, {
          reason: interaction.options.getString('reason', true),
        }),
    },
    {
      name: 'ban',
      data: banData,
      execute: (ctx, interaction) =>
        executeSanction(ctx, interaction, banSpec, {
          reason: interaction.options.getString('reason', true),
          deleteMessageDays: interaction.options.getInteger('delete_days') ?? undefined,
        }),
    },
    {
      name: 'history',
      data: historyData,
      execute: (ctx, interaction) => handleHistory(ctx, interaction),
    },
  ],
};

export default moderation;
