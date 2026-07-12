# Socials Notifications — Design Spec

**Date:** 2026-07-12
**Status:** Approved
**Scope:** Bot + Dashboard

## Context

Le bot CookieBot Discord a aujourd'hui un système d'événements, de modération, de musique, de level-up, etc. Il manque une fonctionnalité de veille de comptes externes : les administrateurs de serveurs veulent être notifiés automatiquement quand un compte TikTok ou Instagram qu'ils suivent publie un nouveau post.

Les deux plateformes ont retiré leur API publique (TikTok en 2020, Instagram en 2018-2023). Aucune méthode officielle ne reste pour du polling simple. On s'appuie donc sur `yt-dlp` (CLI déjà utilisée pour le scraping de métadonnées), méthode non-officielle mais largement répandue et activement maintenue.

L'objectif : une commande `/socials add tiktok @compte` par serveur, un salon de notification configurable, un polling global toutes les 5 minutes, et un panneau de gestion dans le dashboard Next.js existant.

## Goals

- Ajouter/supprimer/lister des comptes TikTok et Instagram à surveiller, par serveur
- Configurer un salon Discord unique par serveur où poster les notifications
- Notifier automatiquement avec un embed riche (titre, thumbnail, lien, timestamp) lors d'un nouveau post
- Dédoublonner : ne pas re-notifier un post déjà envoyé
- Offrir un panneau de configuration dans le dashboard existant
- Isoler les erreurs de scraping : un compte qui fail ne doit pas casser le scheduler

## Non-Goals

- Notifications de lives (TikTok a un système de webhook natif, hors scope ici)
- Support d'autres plateformes (YouTube, X, etc.)
- Personnalisation du message embed par serveur (template)
- Webhooks sortants vers des services externes
- Système d'agrégation / résumé périodique

## Architecture

### Approche retenue

Service unifié dans le process bot (`src/services/socials.js`). Un `setInterval` global démarré dans `src/index.js` après la connexion Discord, arrêté sur SIGTERM/SIGINT. Scraping via `child_process.spawn('yt-dlp', ...)` avec timeout 30s. Dédup via un champ `lastPostId` par document. Le dashboard écrit directement en Mongo (pattern existant), aucune nouvelle route `/internal` nécessaire.

### Fichiers à créer

- `src/services/socials.js` — service principal : scheduler, polling, scraping, dédup, envoi embed
- `models/SocialsSchema.js` — schema Mongoose pour les abonnements
- `slashCommands/socials/add.js` — ajouter un compte
- `slashCommands/socials/remove.js` — supprimer un compte
- `slashCommands/socials/list.js` — lister les comptes suivis
- `slashCommands/socials/setup.js` — configurer le salon de notification
- `slashCommands/socials/check.js` — forcer un check immédiat
- `dashboard/app/dashboard/[guildId]/socials/page.tsx` — page de gestion
- `dashboard/app/dashboard/[guildId]/socials/actions.ts` — server actions
- `dashboard/app/dashboard/[guildId]/socials/actions.test.ts` — tests Vitest
- `dashboard/lib/models/SocialsSchema.ts` — mirror du schema bot

### Fichiers à modifier

- `src/index.js` — appel à `startSocialsScheduler(client)` après connexion, `stopSocialsScheduler()` sur shutdown
- `models/GuildSchema.js` — ajout du champ `socials: { channelId: String, enabled: Boolean }`
- `events/ready.js` — log quand le scheduler démarre
- `dashboard/lib/models/GuildSchema.ts` — mirror du nouveau champ

### Convention auto-discovery

Toutes les nouvelles slash commands respectent la convention `{ data: SlashCommandBuilder, execute, permissions? }` du `handlers/slashCommandHandler.js`. Le router `events/interactionCreate.js` gère déjà la vérification `ManageGuild` via le champ `permissions` du builder.

## Data layer

### Collection `socials` (abonnements)

Un document par (guild × plateforme × username). Index composé unique sur `(guildId, platform, username)`.

Champs :
- `guildId` (String) — snowflake du serveur
- `platform` (String, enum `'tiktok' | 'instagram'`)
- `username` (String) — sans le `@`
- `lastPostId` (String, default `''`) — ID du dernier post notifié, sert à la dédup
- `lastCheckedAt` (Date) — pour debug et stats
- `disabled` (Boolean, default `false`) — true si le compte a été marqué indisponible (privé, supprimé)
- `createdAt` (Date)
- `createdBy` (String) — userId Discord de l'admin qui a ajouté

### Champ `socials` dans `GuildSchema`

```js
socials: {
  channelId: { type: String, default: '' },
  enabled: { type: Boolean, default: false },
}
```

`enabled` passe à `true` automatiquement quand un salon est configuré. Reste `true` même si le salon est supprimé (l'user peut reconfigurer).

## Data flow

### Ajout d'un compte

1. `interactionCreate` → router → check permission `ManageGuild`
2. `slashCommands/socials/add.js` execute :
   - `await ensureGuildConfig(guildId)` (helper existant)
   - Si `guild.socials.channelId === ''` → reply ephemeral "Configure d'abord le salon via `/socials setup` ou le dashboard"
   - Sinon, `findOneAndUpdate` upsert avec `setOnInsert` (jamais écraser `lastPostId` sur un upsert)
   - Reply ephemeral de confirmation

### Cycle de polling (5 min)

1. `setInterval(5 * 60 * 1000)` → `pollAllGuilds(client)`
2. Récupère tous les documents `Socials` où `disabled = false`
3. Group par `guildId` (Map)
4. Pour chaque groupe :
   - Lookup `guild.socials` via `getGuildConfig(guildId)`
   - Si `enabled === false` → skip
   - Lookup `client.channels.cache.get(channelId)` → si absent, log warn et skip
   - Pour chaque abonnement du groupe : `pollOneAccount(client, channel, account)`

### `pollOneAccount` détaillé

1. `profileUrl(platform, username)` → URL publique
2. `runYtDlp(url)` → spawn avec timeout 30s
3. Split stdout par `\n`, parse chaque ligne en JSON (skip les lignes invalides)
4. Pour chaque post du **plus récent au plus vieux** (l'ordre de yt-dlp) :
   - Si `post.id === account.lastPostId` → stop (déjà notifié)
   - Sinon → envoie embed dans le channel, continue
5. Update `lastPostId` avec l'ID du **premier item de la liste** (= le plus récent)
6. Update `lastCheckedAt = now`

### Suppression d'un compte

`SocialsModel.deleteOne({ guildId, platform, username })`, reply ephemeral.

### Dashboard

`app/dashboard/[guildId]/socials/page.tsx` (server component) :
- `await requireGuildAccess(guildId)` (première ligne, obligatoire)
- `await connectDB()`
- Récupère `SocialsModel.find({ guildId }).lean()` et `getGuildConfig(guildId)`
- Render : form "Set channel" (selecteur), form "Add account" (platform + username), table des comptes avec bouton "Remove"

`actions.ts` ("use server") : 3 actions `addAccountAction`, `removeAccountAction`, `setChannelAction`. Chacune commence par `await requireGuildAccess(guildId)` puis `await connectDB()`.

## Composants

### `src/services/socials.js`

Fonctions exportées :
- `startSocialsScheduler(client)` — boot, vérifie yt-dlp via `spawn('yt-dlp', ['--version'])`, démarre le `setInterval` seulement si yt-dlp dispo
- `stopSocialsScheduler()` — clear l'interval, appelé sur SIGTERM/SIGINT
- `pollAllGuilds(client)` — wrapper try/catch global, appelé par le tick
- `pollOneAccount(client, channel, account)` — logique d'un seul compte
- `addAccount(guildId, platform, username, userId)` — upsert
- `removeAccount(guildId, platform, username)` — delete
- `getAccounts(guildId)` — list
- `setChannel(guildId, channelId)` — update GuildSchema

Fonction interne exportée séparément pour les tests : `_runYtDlp(url, timeoutMs)`.

### Embed Discord

Embed riche avec :
- `author` : `{ name: '@username', iconURL: <platform icon> }`
- `title` : caption tronquée à 80 chars + `…` si plus longue (cliquable → `url`)
- `description` : caption complète tronquée à 1024 chars + `…` si plus longue
- `url` : `webpage_url` du post (rend le title cliquable)
- `image` : `{ url: post.thumbnail }`
- `timestamp` : ISO du post (parse de `post.timestamp` epoch si présent, sinon `now`)
- `footer` : `'TikTok'` ou `'Instagram'`
- `color` : TikTok = `#000000` + accent rose, Instagram = gradient (utiliser `#E1306C`)

## Error handling

| Erreur | Comportement | Impact sur `lastPostId` |
|--------|--------------|------------------------|
| yt-dlp timeout (30s) | Log warn, skip le compte | Inchangé → retry prochain cycle |
| yt-dlp exit ≠ 0 + stderr contient "Private"/"not found" | Log info, set `disabled: true` | Inchangé |
| yt-dlp exit ≠ 0 + stderr contient "429"/"rate" | Log warn, skip | Inchangé → retry prochain cycle |
| yt-dlp exit ≠ 0 (autre) | Log warn avec sample stderr, skip | Inchangé |
| JSONL invalide (1+ lignes) | Skip les lignes fautives, process les autres | Update sur le 1er item valide |
| Channel introuvable | Log warn, skip le serveur entier ce cycle | Pas d'impact par compte |
| `socials.enabled = false` | Skip propre | Pas d'impact |
| Exception dans `pollAllGuilds` (autre) | Try/catch global, log error, scheduler continue au tick suivant | Pas d'impact |
| yt-dlp non installé (au boot) | Log error, scheduler désactivé, commands répondent "yt-dlp non installé" | N/A |

**Pas de backoff spécial.** Le polling à 5 min est suffisamment espacé pour que les rate limits 429 se règlent d'eux-mêmes. Si 3 cycles consécutifs échouent pour le même compte, on continue à retenter (pas de désactivation auto sur rate limit seul).

## yt-dlp invocation

```js
spawn('yt-dlp', [
  '--dump-json',
  '--flat-playlist',
  '--playlist-items', '1:3',
  '--no-warnings',
  '--no-progress',
  url,
], { timeout: 30_000 })
```

- `--dump-json` + `--flat-playlist` = JSONL de métadonnées uniquement, pas de download
- `--playlist-items 1:3` = 3 items max par cycle
- `--no-warnings --no-progress` = sortie propre
- `--flat-playlist` seulement (pas `--download-archive`) : on dédup via `lastPostId` en DB

URLs :
- TikTok : `https://www.tiktok.com/@<username>`
- Instagram : `https://www.instagram.com/<username>/` (slash final obligatoire pour éviter une boucle de redirect)

Forme d'un item :
```json
{
  "id": "7234567890123456789",
  "title": "caption du post",
  "url": "https://...",
  "webpage_url": "https://...",
  "thumbnail": "https://...",
  "timestamp": 1699900000
}
```

## Testing

### Bot — `tests/services/socials.test.js`

Mocker `_runYtDlp` (exporté séparément pour les tests) :

| Test | Scénario | Attendu |
|------|----------|---------|
| Nouveau post, lastPostId vide | 1 post, lastPostId `''` | 1 embed envoyé, lastPostId = post.id |
| Même post, lastPostId match | 1 post, lastPostId = post.id | 0 embed, lastPostId inchangé |
| 2 posts dont 1 ancien | 2 posts triés desc, 2e id match | 1 embed (le nouveau), lastPostId = id du 1er |
| 3 posts tous nouveaux | 3 posts desc, lastPostId `''` | 3 embeds, lastPostId = id du 1er |
| yt-dlp throw (timeout) | `_runYtDlp` throw | 0 embed, lastPostId inchangé, pas de throw |
| yt-dlp exit ≠ 0, stderr "Private" | exit 2, stderr "Video is private" | retourne `{ disabled: true }` |
| yt-dlp exit ≠ 0, stderr "429" | exit 1, stderr "HTTP Error 429" | 0 embed, lastPostId inchangé |
| JSONL invalide (1/3) | 3 lignes, 1 garbage | 2 embeds, lastPostId = id du 1er valide |
| `pollAllGuilds` skip disabled guild | guild avec `socials.enabled = false` | pas d'appel à `pollOneAccount` |
| `pollAllGuilds` skip channel absent | channel introuvable | log warn, pas d'appel |
| `addAccount` upsert | 2e appel sur même trio | pas de doublon (index unique) |
| `removeAccount` | compte existe | retourne `{ deletedCount: 1 }` |
| Boot avec yt-dlp absent | spawn fail | scheduler pas démarré, log error |

### Dashboard — `actions.test.ts`

- `addAccountAction` sans auth → throw (requireGuildAccess)
- `addAccountAction` valide → insert dans Mongo
- `removeAccountAction` valide → delete
- `setChannelAction` valide → update `GuildSchema.socials.channelId` + `enabled = true`
- `setChannelAction` avec channelId vide → throw ou refuse (validation côté form)

### Tests manuels (post-implémentation)

- Ajouter un vrai compte TikTok public, attendre 5 min, vérifier embed dans le salon configuré
- Supprimer le compte, vérifier qu'il n'apparaît plus dans le prochain cycle de logs
- Configurer un salon, le supprimer côté Discord, vérifier log warn propre

## Verification end-to-end

1. `npm start` (docker compose) — vérifier que `events/ready.js` log "socials scheduler started"
2. Sur un serveur Discord de test, `/socials setup #general` puis `/socials add tiktok psg`
3. Attendre 5 min OU `/socials check` pour forcer
4. Vérifier qu'un embed arrive dans `#general` quand PSG poste
5. `/socials list` → affiche le compte
6. Dashboard `/dashboard/<guildId>/socials` → affiche la même liste, permet add/remove
7. Ajouter puis supprimer un compte inexistant → vérifier que `disabled: true` est set
8. Lancer `npm test -- tests/services/socials.test.js` → tous verts
9. Lancer `cd dashboard && npm test -- socials/actions.test.ts` → tous verts
