# CookieBot

Bot Discord modulaire pour serveur communautaire. Chaque fonctionnalité est un
module indépendant, activable par serveur.

Les conventions d'architecture et les règles non négociables vivent dans
[`CLAUDE.md`](CLAUDE.md).

## Stack

TypeScript strict (ESM, Node 20+) · discord.js v14 · PostgreSQL hébergé par
Supabase, en connexion directe via `postgres.js` · Redis hébergé par Upstash
(`ioredis`) · monorepo pnpm.

```
apps/bot            le bot
packages/db         migrations SQL + dépôts typés (seule fenêtre sur la base)
packages/shared     types, schémas zod, contrats partagés
```

## Démarrage

```bash
pnpm install
cp .env.example .env    # puis remplir les valeurs
```

Les migrations ne sont pas scriptées : coller le contenu de chaque fichier de
`packages/db/migrations/` dans l'éditeur SQL de la console Supabase, dans
l'ordre des numéros.

```bash
pnpm dev:bot          # bot en watch mode
pnpm deploy:commands  # (re)déploie les slash commands
pnpm test             # vitest, tous les packages
pnpm typecheck        # tsc --noEmit, tous les packages
```

⚠️ Un projet Supabase gratuit est **mis en pause après 7 jours d'inactivité**
et doit être réveillé à la main depuis la console.

## Modules

| Module     | Rôle                                                                 |
| ---------- | -------------------------------------------------------------------- |
| `ping`     | Commande `/ping`. Sert de gabarit à la convention Module.            |
| `mod-logs` | Poste des embeds de log de modération dans un salon configuré.       |

### `mod-logs`

Loggue cinq events Discord (`messageDelete`, `messageUpdate`, `guildMemberAdd`,
`guildMemberRemove`, `guildMemberUpdate`) et les sanctions créées par le bot.

Config par guild : `{ logChannelId: string | null }`. `null` désactive l'envoi
sans désactiver le module — c'est le contrat effectif « actif ».

Aucun embed ne contient le contenu textuel d'un message, ni de pièce jointe :
seules les métadonnées (qui, quand, où, longueur) sont exposées. Un message
supprimé peut contenir un token, une donnée personnelle, ou du contenu écrit
par un tiers ; la traçabilité de l'action est l'objet réel d'un log de
modération.

`guildMemberUpdate` est filtré aux changements de surnom, de rôles et de
timeout. Les boosts et changements d'avatar sont ignorés.

#### Couplage avec les sanctions

`createSanction()` (dans `apps/bot/src/modules/sanctions/`) persiste la sanction
puis la publie sur le channel Redis `cookiebot:sanctions:created`. `mod-logs` y
souscrit. Aucun des deux modules n'importe l'autre : le contrat du fil vit dans
`packages/shared/src/sanctionEvents.ts`.

La publication est best-effort. Une sanction persistée mais non loggée reste
valide ; l'inverse ferait échouer un bannissement parce que Redis est tombé.

Redis pub/sub est un fan-out : si plusieurs instances du bot tournent, chacune
reçoit chaque message et posterait un embed en double. `GUILD_SHARD_INDEX` et
`GUILD_SHARD_COUNT` partitionnent les guilds par `parseInt(guildId) % COUNT`
(voir `.env.example`). Changer `GUILD_SHARD_COUNT` à chaud redistribue certaines
guilds : leurs sanctions ne sont plus loggées par l'ancienne instance tant
qu'une nouvelle sanction n'est pas créée.
