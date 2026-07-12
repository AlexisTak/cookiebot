# Audit — CookieBot

Audit statique du 11/07/2026, sur `main` (`ddb8c81`). La suite de tests **n'a pas pu être exécutée** : `node_modules/` est absent aux deux racines (`npm test` → `'jest' n'est pas reconnu`). Toutes les constatations ci-dessous viennent de la lecture du code, pas d'une exécution.

Périmètre : bot (racine), dashboard (`dashboard/`), infra Docker.

---

## Synthèse

| Sévérité | Sujet | Fichier | État |
| --- | --- | --- | --- |
| P0 | API interne écoute sur loopback → le dashboard ne peut pas la joindre | `src/internalApi.js` | ✅ corrigé |
| P1 | Comparaison de secret non constant-time | `src/internalApi.js` | ✅ corrigé |
| P1 | Le conteneur bot tourne en root | `Dockerfile` | ✅ corrigé |
| P1 | Mot de passe Lavalink par défaut en dur | `handlers/lavalinkHandler.js` | ✅ corrigé |
| P1 | Mélange biaisé pour le tirage des gagnants | `src/internalApi.js`, `utils/heist.js` | ✅ corrigé |
| P1 | Logique de reroll dupliquée, une seule version testée | `src/internalApi.js` / `slashCommands/utility/giveaway.js` | ✅ corrigé |
| ~~P1~~ | ~~`setTimeout` non chunké pour les polls~~ | — | ❌ faux positif |
| P2 | 3 à 5 requêtes Mongo **par message**, dont une écriture | `events/messageCreate.js` | ✅ corrigé |
| P2 | `restoreAutoroles()` : fetch complet des membres + `roles.add` séquentiel au boot | `events/clientReady.js` | ✅ corrigé (→ `/autorole sync`) |
| P2 | Intent `GuildPresences` activé pour une seule commande | `src/index.js` | ✅ corrigé (intent retiré) |
| P3 | Schémas Mongoose dupliqués bot ↔ dashboard | `models/` / `dashboard/lib/models/` | ✅ verrouillé par un test de parité |
| P3 | CI et docs supprimées dans le worktree | `.github/`, `README.md`, … | suppression assumée, hors périmètre |
| P1 | Pages du dashboard sans contrôle d'accès (19 pages) | `dashboard/app/dashboard/[guildId]/*/page.tsx` | ✅ corrigé (2ᵉ passe) |
| P2 | Test dashboard inopérant (`advanceTimersByTimeIfFake`) | `dashboard/lib/__tests__/discord.test.ts` | ✅ corrigé (2ᵉ passe) |
| P3 | postcss vulnérable imbriqué dans next + `tsc` cassé | `dashboard/package.json`, tests TS | ✅ corrigé (2ᵉ passe) |
| P0 | Création de monnaie : mise non séquestrée | `slashCommands/minigames/{gamble,coinflip}.js` | ✅ corrigé (3ᵉ passe) |
| P1 | Automod contournable en éditant un message | `events/messageUpdate.js` | ✅ corrigé (4ᵉ passe) |
| P1 | Anti-raid : seul le dernier arrivant était mis en quarantaine | `utils/antiRaid.js` | ✅ corrigé (5ᵉ passe) |
| P2 | Starboard : emoji personnalisé jamais reconnu | `utils/starboard.js` | ✅ corrigé (5ᵉ passe) |
| P2 | Tickets : le rôle support ne pouvait pas fermer | `handlers/components/ticketClose.js`, `slashCommands/tickets/ticket.js` | ✅ corrigé (5ᵉ passe) |
| P2 | Élévation de privilèges : hiérarchie de l'appelant non vérifiée | `slashCommands/{roles/autorole,roles/reactionrole,leveling/levelrole}.js` | ✅ corrigé (6ᵉ passe) |
| P2 | Contrôles musique utilisables sans être en vocal | `slashCommands/music/*.js` (9 commandes) | ✅ corrigé (6ᵉ passe) |
| P2 | Sondage : deux votes simultanés en effacent un | `handlers/components/pollVote.js` | ✅ corrigé (7ᵉ passe) |
| P2 | Template de bienvenue pouvant pinger `@everyone` | `events/guildMemberAdd.js`, `guildMemberRemove.js` | ✅ corrigé (7ᵉ passe) |
| P3 | `parseHexColor` acceptait des valeurs malformées | `utils/embeds.js` | ✅ corrigé (7ᵉ passe) |
| P0 | Intents privilégiés désactivés → le bot ne se connecte jamais | portail Discord | ✅ corrigé (8ᵉ passe) |
| P0 | **Récidive du P0 n°1** : `.env` réintroduit `INTERNAL_API_HOST=127.0.0.1` | `docker-compose.yml` | ✅ corrigé (8ᵉ passe) |
| P1 | Les 92 commandes plantent en message privé (`interaction.member` null) | `events/interactionCreate.js`, `src/cmd.js` | ✅ corrigé (8ᵉ passe) |
| P1 | Deadline des 3 s dépassée : I/O avant la première réponse | 11 commandes | ✅ corrigé (8ᵉ passe) |
| P2 | `ephemeral: true` déprécié | 8 commandes | ✅ corrigé (8ᵉ passe) |
| P2 | `ShopSchema` : `find({ guildId })` sans index | `models/ShopSchema.js` | ✅ corrigé (8ᵉ passe) |
| P2 | Interface bilingue par accident (bot et dashboard) | ~20 fichiers | ✅ corrigé (8ᵉ passe) |
| P2 | Secret d'API interne absent → 401 opaque accusant le bot | `dashboard/lib/botApi.ts` | ✅ corrigé (8ᵉ passe) |

Les entrées des passes 1 à 7 ont été corrigées le 11/07/2026, chacune précédée d'un test qui échouait. Suite complète après correction : 765 tests, 123 suites, tout au vert.

La 8ᵉ passe date du 12/07/2026. Suite complète après correction : **833 tests bot** (133 suites) et **173 tests dashboard**, tout au vert. Voir la section dédiée en fin de document.

---

## P0 — L'API interne est injoignable depuis le dashboard

**`src/internalApi.js:152`**

```js
server.listen(PORT, '127.0.0.1', () => logger.info(`Listening on port ${PORT}`));
```

Un bind sur `127.0.0.1` dans un conteneur n'écoute que sur le loopback **du namespace réseau de ce conteneur**. Or le dashboard appelle `http://bot:4000` (`BOT_INTERNAL_URL` défini dans `docker-compose.yml`), depuis un autre conteneur. Résultat : `ECONNREFUSED`.

Fonctionnalités cassées en Docker :

- fin de giveaway depuis le dashboard (`/internal/giveaway/end`)
- reroll de giveaway (`/internal/giveaway/reroll`)
- changement de statut d'une suggestion (`/internal/suggestion/status`)

Le HEALTHCHECK masque le problème : il exécute `wget http://127.0.0.1:4000/...` **à l'intérieur** du conteneur bot, donc il passe.

Aucun test ne couvre l'adresse de bind : `tests/src/internalApi.test.js` remplace `http.Server.prototype.listen` par un stub.

### Correctif

```js
const HOST = process.env.INTERNAL_API_HOST || '0.0.0.0';
server.listen(PORT, HOST, () => logger.info(`Listening on ${HOST}:${PORT}`));
```

Exposition : aucune. Le service `bot` n'a pas de section `ports:` dans `docker-compose.yml`, le port reste donc privé au réseau `bot-network`. L'authentification par en-tête `x-internal-secret` reste la garde effective.

---

## P1 — Sécurité

### Comparaison de secret non constant-time

`src/internalApi.js:48` — `req.headers['x-internal-secret'] !== SECRET`. Comparaison sensible au timing.

```js
const crypto = require('node:crypto');

function validSecret(provided) {
    if (!SECRET || typeof provided !== 'string') return false;
    const a = Buffer.from(provided);
    const b = Buffer.from(SECRET);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}
```

### Le conteneur bot tourne en root

`Dockerfile` : pas de directive `USER`. L'image `node:22-alpine` fournit déjà un utilisateur `node`.

```dockerfile
COPY --chown=node:node . .
USER node
CMD ["node", "src/index.js"]
```

### Mot de passe Lavalink par défaut

`handlers/lavalinkHandler.js` : `authorization: process.env.LAVALINK_PASSWORD || 'youshallnotpass'`. Un déploiement où la variable manque démarre silencieusement avec le mot de passe public par défaut. Préférer un échec au démarrage — `LAVALINK_PASSWORD` peut rejoindre la liste `REQUIRED` de `utils/envCheck.js` (ou au minimum un `OPTIONAL` bruyant).

### MongoDB sans authentification

Le service `mongodb` n'a ni utilisateur ni mot de passe. Acceptable **tant qu'aucun `ports:` ne le publie** — ce qui est le cas aujourd'hui. À traiter si le port est exposé un jour.

---

## P1 — Correction fonctionnelle

### Mélange biaisé

`src/internalApi.js:91` et `utils/heist.js:72` :

```js
const shuffled = [...pool].sort(() => Math.random() - 0.5);
```

Le comparateur est incohérent (il ne définit pas un ordre total), et l'algorithme de tri de V8 en tire une distribution non uniforme. Pour un tirage au sort de giveaway, cela signifie des gagnants **non équiprobables**. Remplacer par Fisher–Yates, dans un helper partagé (`utils/random.js`) réutilisé aux deux endroits :

```js
function shuffle(array) {
    const out = [...array];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}
```

### Reroll dupliqué

Environ 50 lignes (filtrage des entrants par rôle requis, exclusion de l'hôte, tirage, mise à jour de l'embed, annonce) sont recopiées entre `src/internalApi.js` et `slashCommands/utility/giveaway.js`. Seule la version commande est couverte par un test — la version dashboard peut donc diverger sans que rien ne le signale. Extraire `rerollGiveaway(client, giveaway)` dans `utils/` et l'appeler des deux côtés, comme c'est déjà fait pour `endGiveaway`.

### ~~`setTimeout` non chunké pour les polls~~ — faux positif

Signalé à tort dans la première version de cet audit. `slashCommands/fun/poll.js:97` plafonne la durée d'un poll à 24 h, donc le délai ne peut jamais approcher la limite de 2³¹−1 ms (~24,8 jours) : l'overflow est inatteignable.

Le helper de découpage a tout de même été extrait dans `utils/schedule.js` (`scheduleIn`), parce que la logique était recopiée à l'identique dans `utils/punishments.js`, `slashCommands/utility/giveaway.js` et `slashCommands/utility/remind.js`. Les deux premiers l'utilisent désormais. `remind.js` garde sa version : il mémorise le timer de chaque étape pour pouvoir annuler un rappel, ce que `scheduleIn` ne permet pas de suivre à travers les re-armements.

---

## P2 — Performance

### `events/messageCreate.js` : 3 à 5 requêtes Mongo par message

Pour **chaque** message d'un membre, dans l'ordre :

1. `ensureGuildConfig(guild.id)` — c'est un `findOneAndUpdate` avec `upsert`, donc une **écriture**, même quand aucune fonctionnalité n'est activée sur le serveur.
2. `TriggerSchema.find({ guildId })` — plus une recompilation de `RegExp` par trigger, à chaque message.
3. `AfkSchema.findOne(...)` pour l'auteur, **plus une requête par utilisateur mentionné**.
4. L'upsert XP (celui-ci est légitime, il porte la logique atomique de cooldown).

C'est le point chaud principal du bot : le coût croît linéairement avec le trafic de messages, indépendamment des fonctionnalités réellement utilisées.

Les trois optimisations ont été appliquées :

1. **Cache du guild config** — `utils/guildConfig.js` `getCachedGuildConfig()`, snapshot en mémoire (TTL 30 s), invalidé par `updateGuildConfig` / `ensureGuildConfig` et, explicitement, par les deux commandes qui font `doc.save()` (`/toggleleveling`, `/starboard toggle`). Supprime l'écriture par message.
2. **Cache des triggers** — `utils/triggers.js` `matchTrigger()`, liste par guilde avec **regex précompilées** (TTL 30 s), invalidée par `/addtrigger` et `/removetrigger`. Supprime la requête et la recompilation par message.
3. **Set AFK en mémoire** — `utils/afk.js`, hydraté au `clientReady` depuis la collection, maintenu par `/afk` et par le retour d'AFK. `mayBeAfk()` ne répond `false` que lorsqu'on sait avec certitude que la personne n'est pas AFK ; tant que le set n'est pas hydraté il répond « peut-être », ce qui retombe sur la base plutôt que de perdre silencieusement les statuts AFK au démarrage.

Résultat : un message dans un serveur sans leveling, sans trigger correspondant et sans personne AFK ne coûte plus **aucune requête Mongo** (contre 3 à 5 auparavant, dont une écriture).

Limite assumée : le dashboard écrit la config et les triggers directement en base, dans un autre process. Ses modifications mettent donc jusqu'à 30 s à être vues par le bot. Un correctif strict demanderait des change streams, qui exigent un replica set — le `mongo:7` standalone du compose ne le permet pas.

### `restoreAutoroles()` au démarrage — corrigé

`events/clientReady.js` faisait, pour chaque guilde ayant un `autoroleId`, un `guild.members.fetch()` complet puis un `roles.add()` **séquentiel** par membre manquant le rôle : tempête de rate-limit à chaque redémarrage, boot bloqué dessus.

La réconciliation au boot a été supprimée. `events/guildMemberAdd.js` couvre déjà les nouveaux arrivants ; les membres présents avant la configuration de l'autorole sont désormais traités par une commande explicite **`/autorole sync`**, qui envoie les `roles.add` par lots de 10 (`Promise.allSettled`) et rapporte le nombre de membres mis à jour et d'échecs.

### Intent `GuildPresences` — corrigé

Retiré de `src/index.js`. Il forçait discord.js à maintenir en mémoire la présence de tous les membres de tous les serveurs, uniquement pour alimenter deux champs de `/userinfo` (statut en ligne, appareil). Ces deux champs ont été supprimés de l'embed ; le reste (rôles, dates, avatar, position d'arrivée, vocal, boost) est inchangé.

---

## P3 — Maintenabilité et infra

### Schémas dupliqués — verrouillé par un test

`models/*.js` (bot) et `dashboard/lib/models/*.ts` (dashboard) décrivent les mêmes collections en deux exemplaires. Rien à l'exécution ne force la cohérence : un champ ajouté d'un seul côté produit soit une écriture que le bot ignore, soit une lecture que le dashboard ne remplit jamais.

Plutôt que de fusionner les deux arbres (refactor lourd : 11 modèles, types TS, `transpilePackages`, contexte de build du Dockerfile dashboard), la duplication est désormais **surveillée** : `tests/models/schemaParity.test.js` compare les noms de champs de chaque paire (`Guild.ts` ↔ `GuildSchema.js`) et échoue si l'un a un champ que l'autre n'a pas. Vérifié en injectant un champ factice d'un seul côté : le test passe au rouge.

L'extraction des noms de champs vit dans `tests/helpers/schemaFields.js` — elle lit le source plutôt que d'importer les modules (le dashboard est en TypeScript, non compilé par Jest), en ignorant commentaires et sous-documents imbriqués.

### CI et documentation supprimées — hors périmètre

Suppressions assumées par le mainteneur (`.github/`, `README.md`, `CONTRIBUTING.md`, `LICENSE`, `SECURITY.md`, `CHANGELOG.md`, `CODE_OF_CONDUCT.md`, `.env.example`). Conséquence à garder en tête : plus aucun workflow ne fait tourner lint + tests sur les PR, et les commandes de vérification sont celles listées dans `CLAUDE.md`.

### Configuration Docker / `.env`

`docker-compose.yml` écrase `MONGODB_URL`, `LAVALINK_HOST`, `LAVALINK_PORT` et `BOT_INTERNAL_URL` par des valeurs de service. Les valeurs correspondantes du `.env` sont donc **ignorées en Docker** (une URL Atlas dans `.env` n'a aucun effet). Ce n'est pas un bug, mais c'est un piège : il était documenté dans `.env.example`, qui a été supprimé.

---

## Deuxième passe — dashboard (12/07/2026)

Le premier audit n'avait pas exécuté le dashboard : ses dépendances n'étaient pas installées. Après `npm install` dans `dashboard/`, les 135 tests Vitest passaient et ESLint était propre, mais `tsc --noEmit`, `npm audit` et une relecture ciblée ont sorti trois points.

### P1 — Les pages ne vérifiaient pas l'autorisation

Les **19** pages sous `app/dashboard/[guildId]/` interrogeaient MongoDB sans aucun contrôle d'accès : elles s'appuyaient sur le `requireGuildAccess` du `layout.tsx`.

Un layout ne protège pas ses pages. Next rend le layout et la page **en parallèle** — les requêtes de la page partent avant que le layout n'ait tranché, et c'est précisément pour cette raison que la documentation Next recommande de contrôler dans la couche d'accès aux données plutôt que dans un layout.

Correctif : `requireGuildPage(guildId)` (`lib/authorize.ts`) — même vérification `Manage Guild`, `notFound()` sur `ForbiddenError`, et une vraie erreur reste une vraie erreur (API Discord en panne ≠ 404). Appelé par les 19 pages avant `connectDB()`. Aucun appel Discord supplémentaire en pratique : `fetchUserGuilds` a un cache de 5 s, donc le layout et la page partagent la même réponse.

`lib/__tests__/pageAuthorization.test.ts` échoue si une page de guilde n'appelle pas le garde — y compris une page ajoutée plus tard.

### P2 — Un test qui ne testait rien

`lib/__tests__/discord.test.ts` — « serves stale cached data on a 429 » appelait `vi.advanceTimersByTimeIfFake?.()`. **Cette méthode n'existe pas dans Vitest** : l'appel optionnel était un no-op silencieux. Le second appel tombait donc dans le cache de 5 s et ne voyait jamais la réponse 429 : le test passait même si la branche 429 jetait.

Réécrit avec de vrais faux timers (`vi.useFakeTimers()` + avance au-delà de `USER_GUILDS_CACHE_MS`, désormais exporté) et une assertion sur le nombre d'appels `fetch`. Il exerce maintenant réellement le chemin « servir du périmé sur 429 ».

### P3 — Vulnérabilité et typecheck

- `npm audit` : 2 vulnérabilités modérées (postcss < 8.5.10, XSS via `</style>` non échappé), venant de la copie **imbriquée dans next** (`next/node_modules/postcss`), pas de la copie racine déjà à jour. Résolu par un `overrides: { "postcss": "^8.5.10" }` dans `dashboard/package.json`, comme le bot le fait déjà pour `undici`. → 0 vulnérabilité.
- `npx tsc --noEmit` sortait 5 erreurs (assignations à `readyState` et `NODE_ENV`, typés en lecture seule) — toutes dans des fichiers de test. `next build` ne les voyait pas, mais elles rendaient le typecheck inutilisable. Corrigées par des casts explicites et commentés. → `tsc` propre.

---

## Troisième passe — économie (12/07/2026)

### P0 — Création de monnaie : la mise n'était pas séquestrée

`/gamble` et `/coinflip` (mode solo) vérifiaient le solde au lancement, puis ne débitaient la mise **qu'en cas de perte** :

```js
if (userWon) {
    await updateBalance(user, guild, bet);        // +mise
} else {
    const updated = await updateBalance(user, guild, -bet);
    newBalance = updated ? updated.balance : wallet.balance - bet;   // ← le débit a échoué
}
```

`updateBalance` avec un montant négatif est une écriture conditionnelle atomique : elle renvoie `null` si le solde ne couvre plus le retrait. Le code traitait ce `null` comme un détail d'affichage et **annonçait la perte quand même**, avec un solde calculé à la main.

Exploitation : lancer plusieurs parties en parallèle avec le même solde. Chaque gain crédite `+mise` ; les pertes, elles, cessent de débiter dès que le solde est vide. L'espérance devient positive — de la monnaie sortie de nulle part. `/gamble` était le plus exposé : sa mise restait libre pendant les **30 secondes** d'attente du bouton, largement de quoi ouvrir plusieurs parties ou vider le solde ailleurs.

Correctif : le modèle de `/blackjack`, qui faisait ça correctement depuis le début — **séquestre**. La mise est retirée au lancement (`updateBalance(-bet)`, refus si `null`), puis :

- gain → `+2 × mise` (la mise revient avec les gains) ;
- perte → rien à faire, la mise est déjà partie ;
- égalité → remboursement de la mise ;
- joueur qui ne clique jamais → remboursement à l'expiration du collecteur (sinon la mise serait confisquée).

Comme le débit est atomique et conditionnel, N parties simultanées ne peuvent plus miser que les crédits réellement détenus.

### Chemins d'argent vérifiés et corrects

`/shop` (débit puis rollback si l'attribution du rôle échoue), `/transfer` (débit de l'émetteur d'abord, remboursement si le crédit du destinataire échoue), `/rob` (débit atomique de la cible, avec abandon si elle a été vidée entre-temps), `/heist` (frais d'entrée pris au départ, remboursés si la partie est annulée), `/blackjack` et les modes PvP de `/coinflip` et `/rps` (débit des deux joueurs, remboursement si l'un des deux échoue). `/trivia` et `/wordle` ne font que créditer.

Reste un défaut d'affichage mineur, non corrigé : dans `/rob`, si l'amende ne peut pas être prélevée (voleur fauché), l'embed l'annonce quand même.

---

## Quatrième passe — modération (12/07/2026)

### P1 — L'automod ignorait les éditions de message

`events/messageUpdate.js` n'appelait jamais `runAutoMod`. Il suffisait donc de poster un message anodin puis de **l'éditer** en mot banni, lien d'invitation ou pluie de mentions : aucun filtre ne voyait passer le contenu final. Le contournement portait sur l'automod **entier**, pas sur un filtre en particulier.

Correctif : `runAutoMod(newMessage, guildData, { checkSpam: false })` en tête de `messageUpdate`, avant la mise en cache pour `/editsnipe` et avant le log — sinon le contenu supprimé ressortait via `/editsnipe`. Le filtre anti-spam est explicitement désactivé pour les éditions : une rafale d'éditions n'est pas une inondation de messages, et compter les corrections de fautes de frappe serait absurde. Les filtres de contenu, eux, s'appliquent pleinement.

### `utils/automod.js` n'avait aucun test

Un module qui décide de supprimer des messages, d'expulser et de bannir, sans une seule ligne de test. `tests/utils/automod.test.js` couvre désormais : mots bannis (insensible à la casse, mot entier uniquement — `badwordsmith` ne déclenche pas sur `badword`), liens d'invitation, seuil de mentions, exemption des modérateurs, seuil anti-spam, et les deux comportements de `checkSpam: false`.

Piège rencontré en écrivant ces tests, à connaître : le compteur anti-spam est un `Map` **au niveau du module**, partagé entre les tests d'un même fichier. Tout test qui touche au filtre spam doit utiliser son propre identifiant d'auteur, sinon il hérite des compteurs des tests précédents.

### Vérifié et correct

Les 22 commandes de modération ont bien **les deux** gardes : `setDefaultMemberPermissions` (Discord masque la commande) et le champ `permissions` (revérifié à l'exécution dans `interactionCreate`, car le premier peut être surchargé par un admin du serveur). Les contrôles de hiérarchie de rôles sont présents sur `kick`, `ban`, `timeout`, `mute` et `warn` ; `unmute` et `unban` n'en ont pas besoin.

---

## Cinquième passe — tickets, suggestions, starboard, anti-raid (12/07/2026)

### P1 — L'anti-raid laissait le raid entrer

`utils/antiRaid.js` ne gardait dans sa fenêtre glissante que des **horodatages**. Quand le seuil se déclenchait (par défaut 10 arrivées en 10 s), seul le **dernier arrivant** — celui qui avait fait franchir le compteur — était mis en quarantaine. Les 9 autres, c'est-à-dire le raid lui-même, restaient dans le serveur avec un accès complet.

Correctif : la fenêtre mémorise les membres, pas seulement les instants. Au déclenchement, **tous les membres arrivés dans la fenêtre** sont mis en quarantaine (bots et staff exclus, comme avant), et la fenêtre est vidée pour qu'une deuxième vague soit mesurée à neuf plutôt que de re-cibler les mêmes.

`utils/antiRaid.js` n'avait aucun test ; il en a maintenant, dont celui qui verrouille précisément ce comportement.

### P2 — Le starboard ignorait tout emoji personnalisé

`/starboard emoji` enregistre ce que l'admin a tapé — pour un emoji personnalisé, la mention complète `<:pepe:12345>`. La réaction, elle, n'expose que `emoji.id` (`12345`) et `emoji.name` (`pepe`). La comparaison était brute :

```js
const emojiKey = emoji.id ?? emoji.name;   // "12345"
if (emojiKey !== config.starboardEmoji) return;   // "<:pepe:12345>" → jamais égal
```

Un starboard configuré avec un emoji personnalisé ne se déclenchait donc **jamais**, sans le moindre message d'erreur. L'emoji unicode par défaut (⭐), lui, fonctionnait — ce qui explique que le défaut soit passé inaperçu.

Correctif : `matchesConfiguredEmoji()` normalise la valeur configurée (extrait l'identifiant de `<:name:id>` et `<a:name:id>`) et accepte aussi bien l'identifiant que le nom. Couvert par des tests, y compris l'emoji animé.

### P2 — Le rôle support ne pouvait pas fermer les tickets

`ticketClose` et `/ticket close` autorisaient la fermeture via `interaction.member.permissions.has(ManageChannels)`. Or `member.permissions` est le champ de bits **au niveau du serveur** : il ne voit pas les surcharges de salon. Le rôle support reçoit `ManageChannels` par une **surcharge sur le salon du ticket** — donc un membre du support sans droit de modération global se voyait refuser la fermeture des tickets qu'il est précisément chargé de traiter.

Correctif : `utils/tickets.js` `canCloseTicket(member, userId, ticket, config)` — auteur du ticket, **ou** porteur du rôle support configuré, **ou** modérateur global. Partagé par le bouton et la commande.

### Vérifié et correct

**Suggestions** : `canReview()` exige le rôle approbateur ou `ManageGuild`, et il est revérifié à chaque action de staff (pas seulement à l'affichage du bouton « Review »). Les votes utilisent `$addToSet` / `$pull` — un double clic ne peut pas produire un double vote.

**Défauts mineurs relevés, non corrigés** : deux clics simultanés sur « ouvrir un ticket » peuvent créer deux salons (aucun index unique sur `{guildId, userId, status}`), et deux réactions simultanées franchissant le seuil peuvent poster deux fois dans le starboard. Fenêtres très étroites, conséquence cosmétique.

---

## Sixième passe — musique, reaction-roles, leveling (12/07/2026)

### P2 — Élévation de privilèges par le bot

`/autorole set`, `/reactionrole add` et `/levelrole set` vérifiaient que le rôle visé est sous **le rôle le plus haut du bot** — jamais qu'il est sous celui de **la personne qui configure**.

Discord ne laisse jamais quelqu'un s'attribuer un rôle au-dessus du sien : cela demande `Manage Roles` **et** de le surclasser. Mais un modérateur avec `Manage Guild` (qui n'a pas forcément `Manage Roles`) pouvait contourner ça en passant par le bot : lier un rôle supérieur au sien à un autorole, à une récompense de niveau ou à une réaction, puis le déclencher. Le bot, lui, l'attribue sans sourciller — le rôle est bien sous *son* rôle à lui.

Correctif : `utils/roles.js` `memberOutranks(member, role)` — le rôle doit être **strictement** sous le plus haut rôle de l'appelant. Propriétaire du serveur et administrateurs ne sont pas restreints : ils surclassent déjà tout.

### P2 — Les contrôles de lecture n'exigeaient aucune présence vocale

`/skip`, `/stop`, `/pause`, `/resume`, `/volume`, `/loop`, `/shuffle`, `/remove` et `/skipto` s'exécutaient pour **n'importe quel membre du serveur**, y compris quelqu'un qui n'était pas dans le salon vocal et n'écoutait rien. Couper la musique de tout le monde depuis un salon texte ne demandait aucune permission. Seul `/play` vérifiait quelque chose.

Correctif : `utils/music.js` `voiceBlocker(interaction)` — il faut être dans le salon vocal où joue le bot. Si le bot est inactif, tout membre en vocal peut lancer une session (c'est le comportement de `/play`). Les 9 commandes de contrôle passent par ce garde ; les commandes de lecture seule (`/queue`, `/nowplaying`, `/lyrics`) restent libres.

### Vérifié et correct

**Reaction-roles** : rejette les rôles `managed` et `@everyone`, et convertit correctement `<:name:id>` en identifiant pour le stockage — c'est d'ailleurs le module qui faisait ça *bien*, contrairement au starboard (voir 5ᵉ passe).

**Leveling** : l'attribution d'XP et le passage de niveau sont des écritures atomiques (filtre sur `lastXpAt`, garde `xp: { $gte: xpNeeded }`) — déjà relevé en première passe. Rien à redire sur `/level`, `/leaderboard`, `/levelchannel`.

---

## Septième passe — sondages, embeds, messages de bienvenue (12/07/2026)

### P2 — Un vote de sondage pouvait en effacer un autre

`handlers/components/pollVote.js` appliquait le vote en mutant le document puis en appelant `poll.save()`. Deux personnes votant dans la même seconde réécrivaient chacune **son propre exemplaire du décompte** : le second `save()` écrasait le premier, et un vote disparaissait purement et simplement.

Correctif : une seule écriture atomique (`$pull` de l'option précédente, `$addToSet` sur la nouvelle) — exactement le modèle déjà utilisé par les participations aux giveaways et les votes de suggestions. Les deux autres composants faisaient donc déjà ça correctement ; seul le sondage était resté en lecture-modification-écriture.

### P2 — Un template de bienvenue pouvait pinger tout le serveur

`welcomeMessage` et `farewellMessage` sont configurables par quiconque a `Manage Guild` — une permission qui **ne donne pas** le droit de mentionner `@everyone`. Le message était envoyé sans `allowedMentions`, donc un template contenant `@everyone` faisait pinger le serveur entier **à chaque arrivée**, en empruntant les permissions du bot.

Correctif : liste blanche de mentions. Le message de bienvenue ne peut mentionner que le membre qui arrive ; le message d'adieu ne mentionne plus personne (le membre est parti, il n'y a rien à pinger).

### P3 — `parseHexColor` acceptait des valeurs malformées

`parseInt('12g4f2', 16)` vaut `18` : `parseInt` s'arrête au premier caractère qu'il ne sait pas lire, sans se plaindre. Les couleurs `12g4f2`, `#12` ou `5865F2F2` étaient donc acceptées et donnaient une couleur arbitraire. La chaîne entière est maintenant validée (`/^#?[0-9a-f]{6}$/i`) avant d'être convertie.

---

## Ce qui est déjà solide

À noter, pour ne pas casser ce qui va bien :

- **Concurrence** : `utils/upsertRetry.js` (retry sur duplicate-key 11000), l'attribution atomique d'XP via un filtre sur `lastXpAt`, le level-up gardé par `xp: { $gte: xpNeeded }`, l'allocation de numéro de case avec retry — ces patterns sont corrects et commentés.
- **Index** : tous les modèles interrogés sur plusieurs champs ont un index composé explicite ; les collections éphémères (blackjack) ont un TTL.
- **Reprise après redémarrage** : `events/clientReady.js` réhydrate giveaways, polls, rappels, sanctions, lockdowns, autorole et rembourse les heists interrompus.
- **Dashboard** : chaque server action commence par `requireGuildAccess(guildId)` — le `guildId` de l'URL n'est jamais accordé sans revérification de `Manage Guild` auprès de Discord. Les lectures REST Discord passent par des caches courts qui servent du périmé en 429. Le flux OAuth valide bien le paramètre `state` contre un cookie `httpOnly`, et le logout est en POST.
- **Injection** : les entrées utilisateur réinjectées dans des regex (triggers, mots bannis, recherche dashboard) sont échappées.

---

## Ordre de traitement recommandé

1. **Bind `0.0.0.0`** (`src/internalApi.js`) — une fonctionnalité du dashboard est aujourd'hui morte, plus un test qui couvre réellement l'adresse d'écoute.
2. **Cache du guild config** dans `messageCreate` — le gain de charge le plus net.
3. **Fisher–Yates + déduplication du reroll** — équité du tirage et suppression d'une divergence latente.
4. `USER node`, `timingSafeEqual`, `LAVALINK_PASSWORD` requis — durcissement rapide.
5. Restauration de la CI, puis chunking des timers de poll.

---

# 8ᵉ passe — 12/07/2026

Contrairement aux précédentes, cette passe a pu **exécuter** le code : les deux suites de tests tournent, le bot a été démarré, et le dashboard piloté dans un navigateur. Les deux constats les plus graves sont donc prouvés par observation, pas déduits d'une lecture.

État après correction : **833 tests bot** (133 suites) · **173 tests dashboard** · lint sans erreur · build de production OK · bot en ligne (`Logged in as CookieBot#1224`).

---

## P0 — Le bot ne pouvait pas se connecter à Discord

`src/index.js` réclame les intents privilégiés `GuildMembers` et `MessageContent`. Discord ferme la connexion tant qu'ils ne sont pas activés côté portail :

```
[ERROR] [index] [Unhandled Rejection] Error: Used disallowed intents
```

**Prouvé** : `GET /applications/@me` renvoyait `flags = 0` — aucun intent privilégié activé.

**Corrigé hors code** : intents activés dans le portail développeur. `flags = 565248` désormais, et le bot se connecte. Les deux sont réellement nécessaires (`GuildMembers` porte la bienvenue et l'autorole, `MessageContent` l'automod, le starboard et les déclencheurs).

---

## P0 — Récidive : l'API interne à nouveau injoignable

**Le P0 de la 1ʳᵉ passe est revenu par une autre porte.** Le correctif d'alors était juste — le défaut de `src/internalApi.js` est bien `0.0.0.0`. Mais `.env` définit `INTERNAL_API_HOST=127.0.0.1`, et le service `bot` de `docker-compose.yml` le charge via `env_file` **sans le surcharger**, contrairement à `MONGODB_URL` ou `LAVALINK_HOST`. La configuration annulait le correctif du code.

**Prouvé** depuis le conteneur dashboard :

```
$ docker compose exec dashboard node -e "fetch('http://bot:4000/internal/health')…"
ECHEC: fetch failed
```

Les trois mêmes fonctionnalités étaient donc mortes en Docker : fin et reroll de giveaway, changement de statut d'une suggestion.

**Correctif** — surcharge explicite dans `docker-compose.yml`, à côté des autres surcharges Docker :

```yaml
  bot:
    environment:
      INTERNAL_API_HOST: 0.0.0.0   # joignable sur le réseau compose
```

Sans danger : le service `bot` n'a toujours aucun `ports:`, le port reste privé au réseau compose, et `x-internal-secret` reste la garde effective. Vérifié après correction : `{"discord":"up","mongo":"up"}`.

**Leçon** : corriger le défaut dans le code ne suffit pas quand la configuration peut le contredire. `CLAUDE.md` documente maintenant les deux cas (bare-metal vs compose) et la raison.

---

## P1 — Les 92 commandes plantaient en message privé

`events/interactionCreate.js` lisait `interaction.member.permissions` — or en DM **`interaction.member` vaut `null`**. La ligne était de surcroît **hors du `try`**, donc la `TypeError` n'était jamais rattrapée : l'utilisateur voyait « L'application n'a pas répondu ».

Aucune des 92 commandes ne se restreignait aux serveurs (`setContexts` / `setDMPermission` : zéro occurrence), alors qu'elles sont toutes conçues pour un serveur.

**Correctif en deux temps, les deux nécessaires :**

1. `src/cmd.js` applique `setContexts(InteractionContextType.Guild)` à chaque builder à l'enregistrement — les 92 d'un coup, et une commande future ne peut pas l'oublier. Vérifié auprès de Discord : **92 commandes publiées, 92 réservées aux serveurs**.
2. `events/interactionCreate.js` re-teste `interaction.inGuild()` à l'exécution, car une commande publiée avant cette politique reste visible en DM jusqu'à sa republication.

---

## P1 — Deadline des 3 secondes dépassée

Une interaction Discord doit recevoir sa **première** réponse en 3 secondes. La règle appliquée : différer **seulement quand une I/O précède la réponse**, et choisir l'éphémérité **au moment du defer** pour ne rien changer à ce que voit l'utilisateur.

| Commande | Correction |
| --- | --- |
| `/weather` | Defer public. Deux appels HTTP externes à **5 s de timeout chacun** — le timeout dépassait la deadline. Plus une garde sur la clé API absente : le code partait en requête même sans clé. |
| `/userinfo` | Defer public. Le pire du lot : `guild.members.fetch()` **sans argument** télécharge la liste complète des membres pour calculer un rang d'arrivée. |
| `/unban` | Defer public. Deux appels Discord plus une écriture Mongo. |
| `/pollend`, `/remind`, `/birthday`, `/reactionrole`, `/tempvc` | Defer **éphémère** : toutes leurs réponses l'étaient déjà, le comportement visible est donc inchangé. |
| `/ticket` | Defer éphémère sur `setup`, `panel`, `stats`, `reset` ; **public sur `close`**, dont le succès est une annonce publique dans le salon. |
| `/case` | Defer public — les trois sous-commandes lisent Mongo avant de pouvoir décider. |
| `/server` | Defer **uniquement sur `info`**, seule branche à faire une I/O. |

Dans la plupart des cas, les gardes (validation de durée, hiérarchie de rôles, permissions) sont **synchrones** : elles continuent de répondre instantanément, et le defer ne se place qu'après elles. C'est ce qui préserve les réponses éphémères existantes.

**Volontairement non différées :**

- **`/poll`** répond **avant** de toucher Mongo. La deadline est déjà tenue, et le différer casserait le `fetchReply()` qui récupère l'ID du message du sondage.
- **`/server icon` et `banner`** lisent le cache. Ne pas les différer est ce qui **préserve l'éphémérité** de leurs réponses « pas d'icône ».
- **`/embed edit`** est insoluble sans redesign : il fait un `messages.fetch()` **puis** ouvre un modal, or **`showModal()` ne peut pas suivre un `deferReply()`** — un modal doit être la *première* réponse. Le fetch d'un seul message reste rapide ; risque résiduel.

**Effet de bord assumé** : dans `/afk`, `/case` et `/ticket close`, le succès est public, donc le defer l'est aussi — et les messages d'erreur de ces branches **perdent leur caractère éphémère**. Une erreur publique sur sa propre commande vaut mieux qu'une interaction qui expire sans réponse.

---

## P2 — Points secondaires corrigés

### `ephemeral: true` déprécié

8 commandes utilisaient encore l'ancienne forme, que `CLAUDE.md` proscrit déjà. Toutes migrées vers `flags: MessageFlags.Ephemeral` ; il n'en reste **aucune** occurrence.

Un bug non lié a surgi en corrigeant : `slashCommands/fun/poll.js` utilisait `MessageFlags` **sans l'importer**. Il aurait planté à la première durée invalide saisie.

### `ShopSchema` : requêtes sans index

`itemId` était `unique` (donc indexé) mais **pas `guildId`** — or la boutique est lue par `find({ guildId })`. Chaque affichage parcourait la collection entière, tous serveurs confondus. `shopSchema.index({ guildId: 1 })` ajouté. Seul modèle concerné ; les 21 autres étaient corrects.

### Interface bilingue par accident

Le produit est francophone, mais des chaînes anglaises subsistaient des deux côtés — jusqu'au **message d'anniversaire par défaut** (`"Happy Birthday {user}!…"`), affiché sur tout serveur ne l'ayant pas personnalisé. Balayage complet : giveaways, météo, anniversaires, serveur, sanctions, tickets, niveaux, salons vocaux temporaires, rôles par réaction, et côté dashboard « All », « No tickets created yet », « No one has any credits yet »…

Piège à connaître : l'**index 3** des champs de l'embed de giveaway est réécrit en place par `handlers/components/giveawayEnter.js` via `spliceFields(3, 1, …)` à chaque participation. Renommer le champ imposait de le faire **des deux côtés** — c'est fait, et commenté dans les deux fichiers.

### Secret d'API interne : échec silencieux

Le dashboard faisait `process.env.INTERNAL_API_SECRET ?? ""` : variable absente → en-tête vide → le bot répond 401 → l'erreur remontait comme « Bot returned 401 », ce qui **accuse le bot** au lieu de désigner une variable oubliée. Le code, dupliqué entre les actions giveaway et suggestion, est factorisé dans `dashboard/lib/botApi.ts` et nomme désormais le vrai problème : secret absent, secret divergent entre les deux processus, ou bot injoignable.

---

## Ce que cette passe a introduit, et qu'il faut surveiller

### MongoDB est désormais publié sur la loopback de l'hôte

La section « MongoDB sans authentification » plus haut disait : *« acceptable tant qu'aucun `ports:` ne le publie — ce qui est le cas aujourd'hui »*. **Ce n'est plus le cas** : le confort de développement local (faire tourner le dashboard hors Docker avec `npm run dev`) a nécessité de publier le port.

```yaml
  mongodb:
    ports:
      - "127.0.0.1:27017:27017"
```

Le binding est **volontairement limité à `127.0.0.1`** et non `0.0.0.0` : la base reste injoignable depuis le réseau, seuls les processus de la machine peuvent l'atteindre. Comme Mongo tourne toujours **sans authentification**, un `"27017:27017"` nu l'aurait exposée à tout le réseau local.

**À faire avant tout déploiement sur une machine qui n'est pas un poste de développement** : retirer ce bloc `ports:`, ou activer l'authentification Mongo. Le bloc porte un commentaire en ce sens dans `docker-compose.yml`.

### Un contournement d'authentification existe en local

`DEV_AUTH_BYPASS=true` désactive entièrement l'OAuth Discord du dashboard : session factice, Manage Server accordé sur tous les serveurs du bot. Deux gardes indépendantes empêchent qu'il n'ouvre une production : le flag **et** un `NODE_ENV` différent de `production` (que `next build` force systématiquement, ce qui rend le flag inerte dans l'image Docker). Couvert par des tests, dont un qui vérifie qu'il reste inactif en production.

---

## Deux constats de cette passe qui se sont révélés faux

Consignés parce qu'un audit qui ne dit que ce qu'il a trouvé est un audit qu'on ne peut pas relire.

- **« CLAUDE.md décrit une arborescence qui n'existe pas »** — faux. Le document utilise bien `slashCommands/<category>/`, `events/`, `handlers/`. J'avais généralisé à tort depuis les commandes `node src/cmd.js`. Une vraie erreur s'y cachait toutefois : il affirmait que l'API interne écoute sur `127.0.0.1`, précisément la configuration qui casse le dashboard. Ligne réécrite.
- **« `ShopSchema.itemId` unique globalement → collision entre serveurs »** — infondé. `itemId` est un `randomUUID()`, donc unique par construction.

Et un soulagement : **aucun secret n'a jamais été commité**, malgré un dépôt public et trois commits touchant `.env`. Ces fichiers ne contenaient que des clés vides et des commentaires.

---

## Ce qui a été confirmé solide

Vérifié cette fois **par exécution**, pas seulement par lecture :

- **Concurrence** — `$inc` atomiques ; les débits sont gardés par `balance: { $gte: -amount }`, ce qui rend un solde négatif structurellement impossible ; les cooldowns sont réclamés en une opération. Aucune commande ne manipule un solde à la main. Les participations aux giveaways utilisent `$addToSet` / `$pull` — pas de perte d'écriture sous les clics simultanés.
- **Index uniques composés** sur toutes les collections upsertées en rafale (`Level`, `Economy`, `Inventory`, `Birthday`). C'est ce qui fait fonctionner `upsertWithRetry` : sans eux, un membre en cooldown créerait un document en double **à chaque message**.
- **Sécurité du dashboard** — les **18 routes** de configuration appellent `requireGuildAccess()`, sans exception. Les trois actions de suggestion délèguent à une fonction interne qui porte la garde : un simple comptage laisse croire à un trou, il n'y en a pas.
- **`src/internalApi.js`** — comparaison de secret en temps constant, corps plafonné à 1 Mo, entrées validées.
