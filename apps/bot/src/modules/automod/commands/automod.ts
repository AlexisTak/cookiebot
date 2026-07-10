// apps/bot/src/modules/automod/commands/automod.ts
import { PermissionFlagsBits, MessageFlags, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import type { ModuleContext } from '@cookiebot/shared';
import type { AutomodConfig } from '../config.js';

const RULE_NAMES = ['massMention', 'massCaps', 'characterFlood', 'lineFlood', 'scamLinks', 'ghostPing'] as const;
type RuleName = (typeof RULE_NAMES)[number];
function isRuleName(s: string): s is RuleName {
  return (RULE_NAMES as readonly string[]).includes(s);
}

type SubcommandHandler = (ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction) => Promise<void>;

async function status(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) {
    await interaction.reply({ content: 'Cette commande ne fonctionne que dans un serveur.', flags: MessageFlags.Ephemeral });
    return;
  }
  const config = await ctx.config.get(guildId);
  const lines = [
    `**Règles actives :** ${Object.entries(config.rules).filter(([, v]) => v).map(([k]) => k).join(', ') || '(aucune)'}`,
    `**Mute automatique :** ${config.mute.enabled ? `oui (${config.mute.duration})` : 'non'}`,
    `**Rôles bypass :** ${config.bypassRoleIds.length === 0 ? '(aucun)' : config.bypassRoleIds.map((id) => `<@&${id}>`).join(', ')}`,
    `**Salons désactivés :** ${config.disabledChannels.length === 0 ? '(aucun)' : config.disabledChannels.map((id) => `<#${id}>`).join(', ')}`,
    `**Liste noire custom :** ${config.scamLinkBlocklist.length} entrée(s) — voir \`/automod scam-list\``,
  ];
  await interaction.reply({ content: lines.join('\n'), flags: MessageFlags.Ephemeral });
}

async function toggleRule(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const name = interaction.options.getString('name', true);
  const enabled = interaction.options.getString('enabled', true) === 'on';
  if (!isRuleName(name)) {
    await interaction.reply({ content: `Règle inconnue : ${name}`, flags: MessageFlags.Ephemeral });
    return;
  }
  await ctx.config.set(guildId, { rules: { [name]: enabled } } as Partial<AutomodConfig>);
  await interaction.reply({ content: `Règle \`${name}\` : ${enabled ? 'activée' : 'désactivée'}.`, flags: MessageFlags.Ephemeral });
}

async function bypassRole(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const action = interaction.options.getString('action', true);
  const role = interaction.options.getRole('role', true);
  const config = await ctx.config.get(guildId);
  const newIds = action === 'add' ? [...config.bypassRoleIds, role.id] : config.bypassRoleIds.filter((id) => id !== role.id);
  await ctx.config.set(guildId, { bypassRoleIds: newIds });
  await interaction.reply({ content: `Rôle bypass ${action === 'add' ? 'ajouté' : 'retiré'} : <@&${role.id}>.`, flags: MessageFlags.Ephemeral });
}

async function disableChannel(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const channel = interaction.options.getChannel('channel', true);
  const config = await ctx.config.get(guildId);
  if (config.disabledChannels.includes(channel.id)) {
    await interaction.reply({ content: `Salon déjà désactivé.`, flags: MessageFlags.Ephemeral });
    return;
  }
  await ctx.config.set(guildId, { disabledChannels: [...config.disabledChannels, channel.id] });
  await interaction.reply({ content: `Salon <#${channel.id}> ajouté à la liste noire.`, flags: MessageFlags.Ephemeral });
}

async function enableChannel(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const channel = interaction.options.getChannel('channel', true);
  const config = await ctx.config.get(guildId);
  await ctx.config.set(guildId, { disabledChannels: config.disabledChannels.filter((id) => id !== channel.id) });
  await interaction.reply({ content: `Salon <#${channel.id}> retiré de la liste noire.`, flags: MessageFlags.Ephemeral });
}

async function muteConfig(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const enabled = interaction.options.getString('enabled', true) === 'on';
  const duration = interaction.options.getString('duration');
  const patch: Partial<AutomodConfig> = { mute: { enabled, duration: duration ?? '15m' } };
  await ctx.config.set(guildId, patch);
  await interaction.reply({ content: `Mute ${enabled ? 'activé' : 'désactivé'}${duration ? ` (${duration})` : ''}.`, flags: MessageFlags.Ephemeral });
}

/** Bornes dupliquées depuis `automodConfigSchema` pour répondre à l'admin
 *  avant que `ctx.config.set` ne throw une ZodError illisible. */
const BLOCKLIST_MIN_LENGTH = 4;
const BLOCKLIST_MAX_LENGTH = 200;
const BLOCKLIST_MAX_ENTRIES = 50;

async function scamAdd(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const entry = interaction.options.getString('entry', true).trim().toLowerCase();

  if (entry.length < BLOCKLIST_MIN_LENGTH || entry.length > BLOCKLIST_MAX_LENGTH) {
    await interaction.reply({
      content:
        `L'entrée doit faire entre ${BLOCKLIST_MIN_LENGTH} et ${BLOCKLIST_MAX_LENGTH} caractères. ` +
        `Une entrée trop courte (\`com\`) matcherait presque tous les messages.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const config = await ctx.config.get(guildId);
  if (config.scamLinkBlocklist.includes(entry)) {
    await interaction.reply({ content: `\`${entry}\` est déjà dans la liste noire.`, flags: MessageFlags.Ephemeral });
    return;
  }
  if (config.scamLinkBlocklist.length >= BLOCKLIST_MAX_ENTRIES) {
    await interaction.reply({
      content: `La liste noire est pleine (${BLOCKLIST_MAX_ENTRIES} entrées). Retirez-en une avant d'ajouter.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await ctx.config.set(guildId, { scamLinkBlocklist: [...config.scamLinkBlocklist, entry] });
  await interaction.reply({
    content:
      `\`${entry}\` ajouté à la liste noire. Tout message contenant cette sous-chaîne ` +
      `sera supprimé et son auteur mute.`,
    flags: MessageFlags.Ephemeral,
  });
}

async function scamRemove(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const entry = interaction.options.getString('entry', true).trim().toLowerCase();
  const config = await ctx.config.get(guildId);

  if (!config.scamLinkBlocklist.includes(entry)) {
    await interaction.reply({ content: `\`${entry}\` n'est pas dans la liste noire.`, flags: MessageFlags.Ephemeral });
    return;
  }

  await ctx.config.set(guildId, { scamLinkBlocklist: config.scamLinkBlocklist.filter((e) => e !== entry) });
  await interaction.reply({ content: `\`${entry}\` retiré de la liste noire.`, flags: MessageFlags.Ephemeral });
}

async function scamList(ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (guildId === null) return;
  const config = await ctx.config.get(guildId);

  if (config.scamLinkBlocklist.length === 0) {
    await interaction.reply({ content: 'La liste noire custom est vide.', flags: MessageFlags.Ephemeral });
    return;
  }
  const entries = config.scamLinkBlocklist.map((e) => `- ${e}`).join('\n');
  await interaction.reply({
    content: `**Liste noire custom (${config.scamLinkBlocklist.length}/${BLOCKLIST_MAX_ENTRIES}) :**\n\`\`\`\n${entries}\n\`\`\``,
    flags: MessageFlags.Ephemeral,
  });
}

const HANDLERS: Record<string, SubcommandHandler> = {
  status,
  rule: toggleRule,
  'bypass-role': bypassRole,
  'disable-channel': disableChannel,
  'enable-channel': enableChannel,
  mute: muteConfig,
  'scam-add': scamAdd,
  'scam-remove': scamRemove,
  'scam-list': scamList,
};

export const automodCommand = {
  name: 'automod',
  data: new SlashCommandBuilder()
    .setName('automod')
    .setDescription('Configure l\'automod (anti-spam, anti-scam, ghost-ping)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) => s.setName('status').setDescription('Affiche la config actuelle'))
    .addSubcommand((s) =>
      s.setName('rule').setDescription('Active ou désactive une règle')
        .addStringOption((o) => o.setName('name').setDescription('Nom de la règle').setRequired(true).addChoices(
          { name: 'massMention', value: 'massMention' },
          { name: 'massCaps', value: 'massCaps' },
          { name: 'characterFlood', value: 'characterFlood' },
          { name: 'lineFlood', value: 'lineFlood' },
          { name: 'scamLinks', value: 'scamLinks' },
          { name: 'ghostPing', value: 'ghostPing' },
        ))
        .addStringOption((o) => o.setName('enabled').setDescription('On ou off').setRequired(true).addChoices(
          { name: 'on', value: 'on' },
          { name: 'off', value: 'off' },
        )),
    )
    .addSubcommand((s) =>
      s.setName('bypass-role').setDescription('Ajoute ou retire un rôle bypass')
        .addStringOption((o) => o.setName('action').setDescription('Action').setRequired(true).addChoices(
          { name: 'add', value: 'add' },
          { name: 'remove', value: 'remove' },
        ))
        .addRoleOption((o) => o.setName('role').setDescription('Le rôle').setRequired(true)),
    )
    .addSubcommand((s) =>
      s.setName('disable-channel').setDescription('Désactive l\'automod dans un salon')
        .addChannelOption((o) => o.setName('channel').setDescription('Le salon').setRequired(true)),
    )
    .addSubcommand((s) =>
      s.setName('enable-channel').setDescription('Réactive l\'automod dans un salon')
        .addChannelOption((o) => o.setName('channel').setDescription('Le salon').setRequired(true)),
    )
    .addSubcommand((s) =>
      s.setName('mute').setDescription('Configure le mute automatique')
        .addStringOption((o) => o.setName('enabled').setDescription('On ou off').setRequired(true).addChoices(
          { name: 'on', value: 'on' },
          { name: 'off', value: 'off' },
        ))
        .addStringOption((o) => o.setName('duration').setDescription('Durée (ex: 15m, 1h, 7d)').setRequired(false).setMaxLength(32)),
    )
    .addSubcommand((s) =>
      s.setName('scam-add').setDescription('Ajoute une sous-chaîne à la liste noire custom')
        .addStringOption((o) =>
          o.setName('entry').setDescription('Sous-chaîne littérale (ex: free-nitro.xyz)').setRequired(true)
            .setMinLength(BLOCKLIST_MIN_LENGTH).setMaxLength(BLOCKLIST_MAX_LENGTH),
        ),
    )
    .addSubcommand((s) =>
      s.setName('scam-remove').setDescription('Retire une sous-chaîne de la liste noire custom')
        .addStringOption((o) =>
          o.setName('entry').setDescription('Sous-chaîne à retirer').setRequired(true).setMaxLength(BLOCKLIST_MAX_LENGTH),
        ),
    )
    .addSubcommand((s) => s.setName('scam-list').setDescription('Affiche la liste noire custom'))
    .toJSON(),
  execute: async (ctx: ModuleContext<AutomodConfig>, interaction: ChatInputCommandInteraction): Promise<void> => {
    const subcommand = interaction.options.getSubcommand();
    const handler = HANDLERS[subcommand];
    if (handler === undefined) {
      await interaction.reply({ content: `Sous-commande inconnue : ${subcommand}`, flags: MessageFlags.Ephemeral });
      return;
    }
    await handler(ctx, interaction);
  },
};
