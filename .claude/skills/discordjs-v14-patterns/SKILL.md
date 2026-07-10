---
name: discordjs-v14-patterns
description: >-
  Patterns de référence pour discord.js v14 en TypeScript : slash commands, interactions
  (defer/reply/followup), composants (boutons, select menus, modals), embeds, gestion des intents
  et permissions, chargeur de commandes/events, déploiement des commandes. Consulte CE skill dès
  que tu écris ou modifies du code discord.js v14 (commandes, boutons, menus, modals, listeners),
  même si la tâche paraît simple, pour éviter les pièges de la v14.
---

# Patterns discord.js v14 (TypeScript)

> Objectif : éviter les erreurs classiques de la v14 (intents manquants, interactions expirées,
> composants mal câblés) et rester cohérent dans tout le projet.

## 1. Client & intents

Ne demande que les intents nécessaires. Les intents privilégiés (`MessageContent`, `GuildMembers`,
`GuildPresences`) doivent être activés dans le portail développeur ET dans le code.

```ts
import { Client, GatewayIntentBits, Partials } from 'discord.js';

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers, // arrivées/départs, vérif membres
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, // automod, IA, XP par message
    GatewayIntentBits.GuildVoiceStates, // temps vocal, musique
    GatewayIntentBits.GuildMessageReactions,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction],
});
```

## 2. Slash commands : construction + déploiement

Construis avec `SlashCommandBuilder`. Déploie via l'API REST — **guild** en dev (instantané),
**global** en prod (propagation ~1h). Ne redéploie pas à chaque boot : script séparé `deploy:commands`.

```ts
import { SlashCommandBuilder } from 'discord.js';

export const data = new SlashCommandBuilder()
  .setName('sondage')
  .setDescription('Créer un sondage')
  .addStringOption((o) => o.setName('question').setDescription('La question').setRequired(true));
```

Pièges :

- Un nom de commande doit être en minuscules, sans espace.
- Les choix/options ont des limites (25 choix max, 25 options max).

## 3. Interactions : règle des 3 secondes

Discord exige une réponse initiale en < 3s. Si le traitement est plus long → `deferReply()` d'abord,
puis `editReply()`. Ne mélange pas `reply` et `deferReply`.

```ts
if (interaction.isChatInputCommand()) {
  await interaction.deferReply({ ephemeral: true });
  const result = await doSlowWork();
  await interaction.editReply({ content: result });
}
```

- Réponse suivante : `followUp()`.
- `ephemeral: true` pour une réponse visible par l'auteur seul.
- Ne jamais répondre deux fois à la même interaction (erreur "already acknowledged").

## 4. Composants : boutons, menus, modals

`customId` = ta clé de routage. Encode-y le contexte (`vote:poll:<id>`), et parse-le dans le handler.

```ts
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';

// Boutons de notif sociale
const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
  new ButtonBuilder().setLabel('▶ Regarder').setStyle(ButtonStyle.Link).setURL(videoUrl),
  new ButtonBuilder()
    .setCustomId('like:' + id)
    .setLabel('❤️ Liker')
    .setStyle(ButtonStyle.Secondary),
);
```

- **Boutons Link** : `setURL`, pas de `customId` (et pas d'event `InteractionCreate`).
- **Boutons d'action** : `customId` + handler dans `InteractionCreate` (`interaction.isButton()`).
- **Select menus** : `interaction.isStringSelectMenu()`, lis `interaction.values`.
- **Modals** : ouverts via `interaction.showModal()` en réponse à une interaction ; récupère les
  valeurs dans l'event `interaction.isModalSubmit()` via `interaction.fields.getTextInputValue(id)`.
- 5 composants max par `ActionRow`, 5 rows max par message.

## 5. Embeds

Centralise le branding dans un helper. Limites : 6000 caractères au total, 25 fields, 1024/field.

```ts
import { EmbedBuilder } from 'discord.js';
export const brand = (title: string) =>
  new EmbedBuilder().setColor(0x5865f2).setTitle(title).setTimestamp();
```

## 6. Permissions & hiérarchie

Avant ban/kick/mute : vérifier que le bot a la permission ET que son rôle est au-dessus de la cible.

```ts
const me = interaction.guild!.members.me!;
if (!me.permissions.has(PermissionFlagsBits.BanMembers)) return; /* refuse proprement */
if (target.roles.highest.position >= me.roles.highest.position)
  return; /* hiérarchie insuffisante */
```

## 7. Chargeur auto de commandes/events

Scanne `commands/` et `events/`, mappe par nom, enregistre les listeners. Chaque fichier exporte
`{ data, execute }` (commande) ou `{ name, once?, execute }` (event). Garde ce loader dans `core/`.

## Pièges fréquents de la v14 à ne pas reproduire

- `ephemeral: true` est la bonne clé (pas l'ancien flag).
- Enums renommés : `ButtonStyle`, `ChannelType`, `PermissionFlagsBits` (plus de strings magiques).
- `interaction.options.getString('x', true)` avec `required` pour un typage non-null.
- Les collectors doivent avoir un `time` et un handler `end` pour éviter les fuites mémoire.
- Fetch explicite parfois nécessaire (`message.fetch()`, `member.fetch()`) à cause des partials.
