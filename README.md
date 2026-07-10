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

| Module       | Rôle                                                                      |
| ------------ | ------------------------------------------------------------------------- |
| `ping`       | Commande `/ping`. Sert de gabarit à la convention Module.                 |
| `moderation` | Commandes `/warn`, `/kick`, `/ban`, `/history`, `/mute`, `/unmute`.       |
| `mod-logs`   | Poste des embeds de log de modération dans un salon configuré.            |
| `automod`    | Anti-spam, anti-scam et ghost-ping déclenchés à chaque message.           |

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

`createSanction()` (helper dans `apps/bot/src/lib/createSanction.ts`) persiste la
sanction puis la publie sur le channel Redis `cookiebot:sanctions:created`.
`mod-logs` y souscrit. Aucun des deux modules n'importe l'autre : le contrat du
fil vit dans `packages/shared/src/sanctionEvents.ts`.

La publication est best-effort. Une sanction persistée mais non loggée reste
valide ; l'inverse ferait échouer un bannissement parce que Redis est tombé.

Redis pub/sub est un fan-out : si plusieurs instances du bot tournent, chacune
reçoit chaque message et posterait un embed en double. `GUILD_SHARD_INDEX` et
`GUILD_SHARD_COUNT` partitionnent les guilds par `parseInt(guildId) % COUNT`
(voir `.env.example`). Changer `GUILD_SHARD_COUNT` à chaud redistribue certaines
guilds : leurs sanctions ne sont plus loggées par l'ancienne instance tant
qu'une nouvelle sanction n'est pas créée.

### `moderation`

Six slash commands : `/warn`, `/kick`, `/ban`, `/history`, `/mute`, `/unmute`.
Permissions requises par commande, via `setDefaultMemberPermissions` (Discord
masque la commande aux non-habilités _et_ refuse l'appel côté serveur — pas
besoin d'un second rideau) :

| Commande   | Permission        | Rôle type                        |
| ---------- | ----------------- | -------------------------------- |
| `/warn`    | `ModerateMembers` | Avertissement écrit, persisté.   |
| `/kick`    | `KickMembers`     | Expulsion.                       |
| `/ban`     | `BanMembers`      | Bannissement (hackban autorisé). |
| `/history` | `ModerateMembers` | Lecture de l'historique.         |
| `/mute`    | `ModerateMembers` | Exclusion temporaire via rôle.   |
| `/unmute`  | `ModerateMembers` | Levée d'exclusion.               |

`/ban` accepte un identifiant numérique — Discord sait bannir un utilisateur
jamais vu sur le serveur (anti-raid).

`/history` est éphémère et limité aux dix dernières sanctions d'un membre.

`/mute` exige la configuration d'un rôle muet par serveur (champ
`mutedRoleId` de la config du module, modifiable depuis le dashboard).
Sans rôle configuré, `/mute` explique comment faire. La durée s'exprime
en chaîne relative : `1h30m`, `7d`, `2w`, `1y`, maximum 1 an. `/unmute`
refuse si la cible n'a pas de mute actif.

Le bot lance un sweeper périodique (5 min, démarrage-safe) qui lève
automatiquement le rôle muet quand `expires_at` passe. Le bot n'a pas
besoin de tourner à l'instant T de l'expiration : au prochain sweep
(ou au boot suivant), le rôle part.

Le module n'a pas d'autre config : les permissions viennent de Discord, le salon
de logs appartient à `mod-logs`. Un module ne lit jamais la config d'un autre.

#### Pipeline

Toutes les sanctions sauf `/history` passent par `executeSanction()` :

1. `deferReply()` (la requête peut dépasser 3 s).
2. Fetch de la cible — `Unknown Member` (code 10007) accepté uniquement si la
   spec autorise explicitement la cible absente (`/ban`).
3. `assertCanModerate()` (permissions + hiérarchie du bot et du modérateur).
4. `tryDm()` best-effort, **avant** l'action : un DM après un ban ne passerait
   plus (le membre n'est plus sur le serveur).
5. `spec.apply()` — verb-discriminé, ne reçoit ni `ctx` ni `interaction`.
6. `db.guild.upsert()` (FK) puis `createSanction()` (persistance + publication
   Redis pour `mod-logs`).

L'étape 5 est volontairement isolée : impossible d'y répondre à l'utilisateur
ou d'y écrire en base par accident. Le contrat d'une spec est `(guild, userId,
reason, opts) => Promise<void>`.

Toute erreur du `apply` (permissions perdues, hiérarchie insuffisante côté
serveur) interrompt la sanction : aucune ligne n'est écrite en base pour une
action qui n'a pas eu lieu. Une erreur de _persistance_ (FK, panne Supabase)
n'invalide pas l'action : le modérateur en est prévenu, le logger centralisé
reçoit l'erreur.

### `automod`

Modération automatique déclenchée à chaque message, à chaque édition et à
chaque suppression.

**Règles actives par défaut :**
- **anti-spam** : > 5 mentions, > 70 % de majuscules (sur > 20 chars),
  ≥ 10 caractères identiques, ≥ 3 lignes quasi-identiques
- **anti-scam** : discord.gift, discord-app.com, TLDs douteux
  (.ru/.tk/.ml/.ga/.cf/.gq), plus une liste noire custom par serveur
- **ghost-ping** : `@everyone`/`@here` supprimé dans les 5 secondes

**Actions appliquées (best-effort) :**
- Suppression du message
- Mute de l'auteur (15 min par défaut, configurable)
- Publication sur Redis (`cookiebot:automod:fired`) pour `mod-logs`
- DM explicatif à l'auteur

**Exemptions :** les bots sont toujours ignorés, les rôles bypass sont
configurables, et chaque salon peut être désactivé individuellement (opt-out).

**Liste noire custom :** ce sont des **sous-chaînes littérales**, pas des
regex — `free-nitro.xyz` matche, `free.*\.xyz` est traité comme du texte brut.
La comparaison est insensible à la casse. Ce choix est délibéré : une regex
fournie par un admin serait exécutée contre chaque message sur un process
partagé entre toutes les guilds, où un backtracking catastrophique bloquerait
l'event loop pour tout le monde.

Une entrée fait au moins 4 caractères (`com` matcherait presque tout, et la
règle supprime puis mute), au plus 200, et la liste est plafonnée à 50 entrées.

```bash
/automod scam-add free-nitro.xyz    # ajoute une entrée
/automod scam-remove free-nitro.xyz # retire une entrée
/automod scam-list                  # affiche la liste
```

**Configuration :** commande `/automod` (permission `ManageGuild`).

### antiraid

Détecte un raid et **prévient les modérateurs**. Le bot n'agit jamais seul.

**Détection :** deux signaux, exigés ensemble.
- un pic d'arrivées (par défaut 10 en 30 s) ;
- un lot majoritairement composé de comptes récents (par défaut 70 % de comptes de moins de 24 h).

Exiger les deux évite le faux positif classique : une vidéo virale produit un pic
d'arrivées de comptes *anciens*, qui ne déclenche rien. L'âge d'un compte se lit
dans son identifiant Discord, sans aucun appel API.

**Alerte :** un message dans le salon configuré, avec quatre boutons —
`Lockdown`, `Kick le lot`, `Ban le lot`, `Ignorer`. Kick et ban demandent une
seconde confirmation, et ne visent **que les comptes récents** : un membre
légitime arrivé pendant le raid n'est jamais sanctionné.

**Lockdown :** monte le niveau de vérification du serveur et coupe les
invitations. Il ne fait que renforcer — un serveur déjà en vérification maximale
n'est jamais abaissé. Les membres présents continuent d'écrire.

**Issue de secours :** `/antiraid unlock` lève le lockdown sans dépendre de
l'alerte, si son bouton a expiré.

**Configuration :** `/antiraid` (permission `ManageGuild`). Sans salon d'alerte
configuré, le module reste inerte.
