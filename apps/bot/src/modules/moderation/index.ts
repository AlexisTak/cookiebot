import type { Module, ModuleContext } from '@cookiebot/shared';
import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { moderationConfigSchema, type ModerationConfig } from './config.js';
import { handleMute, handleUnmute } from './handlers.js';
import { handleHistory } from './history.js';
import { executeSanction } from './pipeline.js';
import { banSpec, kickSpec, warnSpec } from './specs.js';
import { createMuteSweeper } from './sweeper.js';

const REASON_MAX = 500;

function withUser(builder: SlashCommandBuilder, description: string): SlashCommandBuilder {
  builder.addUserOption((o) => o.setName('user').setDescription(description).setRequired(true));
  return builder;
}

function withReason(builder: SlashCommandBuilder): SlashCommandBuilder {
  builder.addStringOption((o) =>
    o.setName('reason').setDescription('Motif de la sanction').setRequired(true).setMaxLength(REASON_MAX),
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
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
  'Membre à consulter',
).toJSON();

const muteData = withReason(
  withUser(
    new SlashCommandBuilder()
      .setName('mute')
      .setDescription('Mute un membre pour une durée donnée')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
    'Membre à muter',
  ),
)
  .addStringOption((o) =>
    o
      .setName('duration')
      .setDescription("Durée de l'exclusion (ex: 1h30m, 7d, 2w, 1y)")
      .setRequired(true)
      .setMinLength(1)
      .setMaxLength(32),
  )
  .toJSON();

const unmuteData = withUser(
  new SlashCommandBuilder()
    .setName('unmute')
    .setDescription('Lève le mute actif d’un membre')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),
  'Membre à démuter',
)
  .addStringOption((o) =>
    o
      .setName('reason')
      .setDescription('Raison (optionnel, loggée)')
      .setRequired(false)
      .setMaxLength(REASON_MAX),
  )
  .toJSON();

/**
 * Récupère la config du module depuis `ctx.config`. Helper local qui
 * colle au contrat MuteDeps (getConfig prend un guildId).
 */
async function getConfig(ctx: ModuleContext<ModerationConfig>, guildId: string): Promise<ModerationConfig> {
  return ctx.config.get(guildId);
}

const moderation: Module<ModerationConfig> = {
  name: 'moderation',
  description: 'Commandes de modération : /warn, /kick, /ban, /history, /mute, /unmute.',
  configSchema: moderationConfigSchema,
  defaultConfig: { mutedRoleId: null },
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
    {
      name: 'mute',
      data: muteData,
      execute: (ctx, interaction) => {
        const guild = interaction.guild;
        if (guild === null) {
          void interaction.reply({
            content: 'Cette commande ne fonctionne que dans un serveur.',
            flags: MessageFlags.Ephemeral,
          });
          return Promise.resolve();
        }
        return handleMute(ctx, interaction, makeMuteDeps(ctx, guild.id), (id) => getConfig(ctx, id));
      },
    },
    {
      name: 'unmute',
      data: unmuteData,
      execute: (ctx, interaction) => {
        const guild = interaction.guild;
        if (guild === null) {
          void interaction.reply({
            content: 'Cette commande ne fonctionne que dans un serveur.',
            flags: MessageFlags.Ephemeral,
          });
          return Promise.resolve();
        }
        return handleUnmute(ctx, interaction, makeMuteDeps(ctx, guild.id), (id) => getConfig(ctx, id));
      },
    },
  ],
  init: async (ctx) => {
    const sweeper = createMuteSweeper(makeMuteDeps(ctx, ''));
    await sweeper.sweepOnce();
    sweeper.start();
    ctx.logger.info('Sweeper de mutes démarré (intervalle 5 min)');
  },
};

function makeMuteDeps(ctx: ModuleContext<ModerationConfig>, _guildId: string) {
  return {
    ctx,
    getConfig: (id: string) => ctx.config.get(id),
    now: () => new Date(),
    fetchGuild: async (id: string) => {
      const client = ctx.client as unknown as { guilds: { fetch: (id: string) => Promise<unknown> } };
      return (await client.guilds.fetch(id)) as never;
    },
  };
}

export default moderation;
