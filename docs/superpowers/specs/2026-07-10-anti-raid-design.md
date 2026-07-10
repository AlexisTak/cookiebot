# Anti-raid (D2) — Design

> Statut : approuvé. Sous-projet D2, seconde moitié de l'étape 2 de la roadmap CLAUDE.md.

## 1. Contexte et motivation

L'étape 2 de CLAUDE.md est « Modération (automod, anti-raid) ». D1 a livré l'automod : la
modération **passive**, qui juge chaque message isolément. D2 livre l'anti-raid : la détection
d'**événements corrélés** — un pic de joins dont les comptes sont majoritairement récents.

Un automod ne voit pas un raid. Douze comptes qui rejoignent en trente secondes n'écrivent rien
de répréhensible tant qu'ils n'ont pas commencé ; quand ils commencent, il est trop tard. Le
signal est dans la corrélation des arrivées, pas dans le contenu.

CLAUDE.md ligne 11 désigne explicitement Redis comme le store de l'anti-raid.

## 2. Périmètre

**Dans le périmètre :**

- Détection : fenêtre glissante de joins + âge des comptes du lot.
- Alerte interactive dans un salon configuré, avec quatre actions manuelles.
- Lockdown / levée du lockdown au niveau du serveur.
- Kick et ban du lot suspect, avec confirmation et vérification de hiérarchie.
- `/antiraid` pour la configuration, et `/antiraid unlock` comme issue de secours.
- **Prélude :** réparer la dette D1 en branchant le subscriber `mod-logs`.

**Hors périmètre :**

- Aucune action automatique. Le bot n'agit jamais sans clic humain. C'est la contrainte
  structurante de tout ce document.
- Détection par similarité de pseudos (contournement trivial, coût non justifié).
- Détection par contenu après le join : c'est le travail de l'automod (D1).
- Détection de VPN / proxy : CLAUDE.md la documente comme non fiable, Discord ne fournit pas d'IP.
- Dashboard : viendra à l'étape 6.

## 3. Posture : alerte seule

Le bot **détecte et prévient**. Il n'agit pas de lui-même.

Ce choix a une conséquence agréable : le chemin de détection ne touche jamais aux permissions ni
à la hiérarchie de rôles, puisqu'il n'agit sur personne. Toute la surface dangereuse est
concentrée dans les handlers de boutons, où un humain est déjà dans la boucle.

Un faux positif coûte une notification. Un faux négatif coûte un raid non signalé. Les seuils
sont donc réglés pour être plutôt bavards que discrets, et sont configurables par serveur.

## 4. Architecture

```
apps/bot/src/modules/antiraid/
├── snowflake.ts          # pur : ID Discord -> date de création du compte
├── detector.ts           # pur : (userIds, config, now) -> RaidVerdict | null
├── window.ts             # I/O Redis : fenêtre glissante
├── alert.ts              # construit l'embed + les boutons
├── actions.ts            # lockdown, unlock, kick, ban
├── handlers.ts           # route les clics par customId, garde les permissions
├── commands/antiraid.ts  # /antiraid (status, set, unlock)
├── index.ts              # manifeste : guildMemberAdd + interactionCreate
└── config.ts             # antiraidConfigSchema
```

`detector.ts` et `snowflake.ts` sont **purs** : aucun I/O, aucun accès Discord, aucun logger. Ils
se testent aux bornes sans mock. C'est le même découpage que les `rules` de D1, qui s'est révélé
payant.

`window.ts` est le **seul** fichier qui parle à Redis.

### Flux

```
guildMemberAdd
  └─> (bot ? on ignore)
  └─> window.record(guildId, userId, now)   ── 1 pipeline Redis
        └─> retourne les userIds de la fenêtre
  └─> detector.evaluate(userIds, config, now)
        └─> null  -> fin
        └─> verdict
              └─> cooldown actif ? -> fin
              └─> alert.post(alertChannel)          [message interactif]
              └─> publish cookiebot:antiraid:detected  [trace mod-logs]

interactionCreate (bouton)
  └─> handlers.route(customId)
        └─> vérifie les permissions DU CLIQUEUR
        └─> kick/ban : demande confirmation
        └─> actions.*  -> createSanction par cible
        └─> réponse agrégée
```

### Séparation alerte / log

L'alerte interactive appartient à l'anti-raid : elle porte des boutons dont lui seul connaît les
`customId`. `mod-logs` ne reçoit qu'une **trace** via pub/sub. Faire transiter l'alerte elle-même
par le flux de logs coupleraient `mod-logs` aux identifiants de boutons d'un autre module.

## 5. Détection

### Âge du compte, sans appel API

Un ID Discord est un snowflake : ses 42 bits de poids fort encodent l'horodatage de création.

```ts
const DISCORD_EPOCH = 1_420_070_400_000n;
export function accountCreatedAt(userId: string): Date {
  return new Date(Number((BigInt(userId) >> 22n) + DISCORD_EPOCH));
}
```

La fenêtre n'a donc besoin de stocker que des IDs. Les âges se dérivent localement : zéro appel
API, zéro stockage supplémentaire.

### Fenêtre glissante (Redis)

Clé : `antiraid:joins:{guildId}`, un sorted set dont le score est l'horodatage du join et le
membre l'ID de l'utilisateur.

Un seul aller-retour par join, en pipeline (CLAUDE.md ligne 102 : regrouper plutôt qu'émettre une
commande par vérification) :

1. `ZREMRANGEBYSCORE key 0 (now - joinWindowSeconds*1000)` — évince les joins sortis de la fenêtre
2. `ZADD key now userId`
3. `ZRANGE key 0 -1` — les IDs encore dans la fenêtre
4. `EXPIRE key (joinWindowSeconds * 2)` — la clé se nettoie seule si le serveur se calme

Les joins sont rares, contrairement aux `messageCreate`. Le coût Upstash est négligeable.

Les **bots sont ignorés** : ils n'entrent jamais dans la fenêtre.

### Verdict

Le déclenchement exige **les deux** signaux :

```ts
const inWindow = userIds.length;
if (inWindow < config.joinThreshold) return null;

const young = userIds.filter(
  (id) => now - accountCreatedAt(id).getTime() < config.youngAccountHours * 3_600_000,
);
if (young.length / inWindow < config.youngAccountRatio) return null;

return { userIds, youngUserIds: young, detectedAt: now };
```

### Le lot actionnable, c'est `youngUserIds`

Distinction essentielle : `userIds` est **tout** ce qui a rejoint dans la fenêtre, `youngUserIds`
en est le sous-ensemble des comptes récents.

Les boutons `Kick` et `Ban` agissent sur `youngUserIds`, **jamais** sur `userIds`. Pendant un raid,
des membres légitimes rejoignent aussi ; les bannir parce qu'ils sont arrivés au mauvais moment
serait précisément le dégât que ce module doit éviter. `userIds` ne sert qu'à calculer le ratio et
à afficher le contexte dans l'alerte.

Exiger les deux est le cœur du design. Une vidéo virale produit un pic de joins de comptes
**anciens** : le seuil de joins est atteint, le ratio d'âge ne l'est pas, rien ne se déclenche.
C'est ce qui distingue l'anti-raid d'un simple compteur.

### Cooldown d'alerte

`SET antiraid:cooldown:{guildId} 1 NX EX alertCooldownSeconds`. Si la clé existait déjà, on ne
poste pas. Un raid de cent comptes produit une alerte, pas quatre-vingt-dix.

## 6. Configuration

```ts
export const antiraidConfigSchema = z.object({
  /** Sans salon d'alerte, le module ne peut rien signaler : il reste inerte. */
  alertChannelId: z.string().regex(/^\d{17,20}$/).nullable().default(null),
  joinWindowSeconds: z.number().int().min(5).max(600).default(30),
  joinThreshold: z.number().int().min(2).max(100).default(10),
  youngAccountHours: z.number().int().min(1).max(720).default(24),
  youngAccountRatio: z.number().min(0).max(1).default(0.7),
  /** Minimum 1 : Redis rejette `SET ... EX 0` (« invalid expire time »). */
  alertCooldownSeconds: z.number().int().min(1).max(3600).default(300),
  /** Plafonne les cibles d'un kick/ban déclenché depuis un bouton. */
  maxBatchSize: z.number().int().min(1).max(100).default(50),
  /** Niveau restauré à la levée du lockdown. */
  normalVerificationLevel: z.nativeEnum(GuildVerificationLevel).default(GuildVerificationLevel.Medium),
});
```

**Aucun état runtime n'est persisté.** Le lockdown ne mémorise pas le niveau de vérification
antérieur : il restaure vers `normalVerificationLevel`, déclaré en config. Le bot peut donc
redémarrer en plein lockdown sans rien perdre, et aucune migration n'est nécessaire.

Le prix assumé : lever le lockdown restaure le niveau *configuré*, pas littéralement celui d'avant.
Si les deux divergent, c'est explicite et auditable.

## 7. Lockdown

```ts
// Verrouiller : ne JAMAIS abaisser le niveau existant.
const target = Math.max(guild.verificationLevel, GuildVerificationLevel.High);
if (guild.verificationLevel < target) await guild.setVerificationLevel(target, reason);
if (!guild.features.includes(GuildFeature.InvitesDisabled)) await guild.disableInvites(true);
```

Le `Math.max` n'est pas cosmétique : un serveur déjà en `VeryHigh` (4) verrait sa sécurité
**abaissée** si on lui posait `High` (3) sans réfléchir.

Lever :

```ts
await guild.setVerificationLevel(config.normalVerificationLevel, reason);
await guild.disableInvites(false);
```

Deux appels API au niveau du serveur. Les membres présents continuent d'écrire ; seules les
nouvelles arrivées sont freinées. Aucun overwrite de salon n'est touché, donc aucune permission
custom ne risque d'être écrasée.

**Issue de secours.** Le bouton « Lever » dépend d'un `alertId` en Redis. Si la clé expire ou que
Redis est purgé, le serveur resterait verrouillé sans bouton pour le libérer. `/antiraid unlock`
ne lit que la config et ne dépend d'aucun état d'alerte.

## 8. Alerte et boutons

L'alerte est un embed listant le nombre de joins, la fenêtre, le nombre de comptes récents, et un
échantillon des comptes concernés. Quatre boutons : `Lockdown`, `Kick le lot`, `Ban le lot`,
`Ignorer`.

### Le lot ne tient pas dans un customId

Un `customId` Discord plafonne à 100 caractères ; cinquante IDs n'y tiennent pas. L'alerte porte
un `alertId` court, et le lot vit dans Redis :

- `customId` : `antiraid:<action>:<alertId>`, et `antiraid:<action>:confirm:<alertId>` après le
  premier clic sur kick/ban.
- `antiraid:alert:{alertId}` : JSON `{ guildId, userIds, youngUserIds, detectedAt }`, `EX 86400`.
  Kick et ban n'agissent que sur `youngUserIds` (cf. §5).

Si la clé a expiré au moment du clic, le handler répond que l'alerte n'est plus actionnable plutôt
que d'agir sur un lot vide.

### Permissions du cliqueur — le vrai piège

`setDefaultMemberPermissions` **ne protège que les slash commands. Elle ne s'applique pas aux
boutons.** N'importe quel membre voyant le message d'alerte peut cliquer sur « Ban le lot ». Le
handler doit donc vérifier lui-même les permissions du cliqueur, faute de quoi on livre un bouton
de bannissement de masse à tout le serveur.

| Bouton | Permission exigée du cliqueur |
|---|---|
| `Lockdown` / `Lever` | `ManageGuild` |
| `Kick le lot` | `KickMembers` |
| `Ban le lot` | `BanMembers` |
| `Ignorer` | `ManageMessages` |

Un cliqueur sans la permission reçoit un refus éphémère. Le bot vérifie aussi **ses propres**
permissions avant de tenter l'action.

### Confirmation

Kick et ban demandent un second clic. Le premier remplace les boutons par « Confirmer / Annuler ».
Un bouton « Ban les 11 » actionnable en un clic dans un salon de modération est un accident qui
attend de se produire.

## 9. Actions sur le lot

Le lot actionnable est `youngUserIds` — les comptes récents, pas toute la fenêtre (§5). Il est
tronqué à `maxBatchSize` avant toute action.

Chaque cible passe par `assertCanModerate` (`apps/bot/src/lib/permissions.ts`), qui couvre la
hiérarchie de rôles. **Une cible refusée est sautée, pas fatale** : on continue le lot et le
rapport final dit « 9 bannis, 2 ignorés (hiérarchie) ». Un raid où le bot ne peut pas toucher un
compte ne doit pas laisser les dix autres en place.

Kick et ban créent leur `sanction` via `lib/createSanction.ts` : les actions apparaissent donc
dans `/history` et dans `mod-logs`, comme n'importe quelle sanction manuelle. Aucune table
nouvelle, aucune migration.

`Ignorer` archive l'alerte (édite le message, retire les boutons) et publie une trace
« faux positif » vers `mod-logs`, ce qui permettra plus tard de mesurer le taux de faux positifs
sans instrumentation supplémentaire.

## 10. Prélude : réparer la dette D1

`applyActions` (D1) publie chaque déclenchement sur `cookiebot:automod:fired`. Le commentaire du
code et le README annoncent un « pickup par mod-logs ». Or `mod-logs/listener.ts` ne s'abonne qu'à
`SANCTIONS_CHANNEL` : **personne n'écoute ce canal, nulle part dans le repo.** Chaque détection
d'automod publie dans le vide depuis D1.

La première tâche de D2 branche le subscriber sur `cookiebot:automod:fired` et sur le nouveau
`cookiebot:antiraid:detected`. Sans ça, D2 reproduirait la même erreur.

## 11. Gestion des erreurs

- Un kick/ban de lot dépasse les 3 secondes de Discord : `deferReply({ flags: MessageFlags.Ephemeral })`
  d'abord, agrégation ensuite.
- Aucun `catch` vide (CLAUDE.md règle 4). Les échecs par cible sont comptés, loggés avec le
  `userId`, et remontés dans la réponse agrégée.
- `alertChannelId` absent, salon introuvable, ou bot sans droit d'écrire : un `warn` structuré, et
  on n'essaie pas de poster.
- Un échec Redis sur la fenêtre ne doit pas faire tomber le handler `guildMemberAdd` : on loggue et
  on laisse passer le join. Un anti-raid muet vaut mieux qu'un bot qui crashe.

## 12. Tests

| Cible | Nature | Cas |
|---|---|---|
| `snowflake.ts` | pur | ID connu -> date connue ; compte de 23 h 59 vs 24 h 01 |
| `detector.ts` | pur | 9 joins ≠ 10 ; ratio 0.69 ≠ 0.70 ; pic de comptes anciens -> `null` ; `youngUserIds` ⊆ `userIds` |
| `window.ts` | Redis mocké | une seule pipeline par join ; éviction hors fenêtre |
| `handlers.ts` | mocks | cliqueur sans permission -> refus ; alerte expirée -> refus ; confirmation exigée ; kick/ban ciblent `youngUserIds` et **pas** `userIds` |
| `actions.ts` | mocks | `VeryHigh` non abaissé ; cible hors hiérarchie sautée, lot poursuivi |
| `index.ts` | manifeste | 2 events déclarés ; defaultConfig valide le schéma ; un join de bot n'entre pas dans la fenêtre |

## 13. Risques et mitigations

| Risque | Mitigation |
|---|---|
| **Bouton destructif cliquable par n'importe qui** | `setDefaultMemberPermissions` ne couvre pas les boutons : le handler vérifie les permissions du cliqueur à chaque clic |
| **Ban de masse sur faux positif** | Alerte seule (aucune action auto), seconde confirmation, plafond `maxBatchSize`, sanctions tracées dans `/history` |
| **Bannir un membre légitime arrivé pendant le raid** | Les actions ciblent `youngUserIds`, jamais toute la fenêtre `userIds` (§5) |
| **Serveur verrouillé sans moyen de le libérer** | `/antiraid unlock` ne dépend d'aucun état d'alerte ni de Redis |
| **Lockdown abaisse la sécurité d'un serveur en `VeryHigh`** | Le niveau ne fait que monter (`Math.max`) |
| Faux positif sur un lien viral | Les deux signaux sont exigés : un pic de comptes anciens ne déclenche pas |
| Tempête d'alertes pendant un raid | Cooldown par guild (`SET NX EX`) |
| Quota Upstash | Une pipeline par join ; les joins sont rares, contrairement aux messages |
| Perte d'état au redémarrage | Aucun état runtime persisté : la levée restaure un niveau **configuré** |

## 14. Plan d'exécution (SDD)

1. **T1** — Prélude : `mod-logs` s'abonne à `automod:fired` + `antiraid:detected` (dette D1).
2. **T2** — `antiraidConfigSchema` + tests.
3. **T3** — `snowflake.ts` (pur) + tests aux bornes.
4. **T4** — `detector.ts` (pur) + tests aux bornes.
5. **T5** — `window.ts` (Redis, une pipeline) + tests.
6. **T6** — `alert.ts` : embed, boutons, `alertId`, stockage du lot.
7. **T7** — `actions.ts` : lockdown (avec `Math.max`), unlock, kick, ban.
8. **T8** — `handlers.ts` : routage, permissions du cliqueur, confirmation.
9. **T9** — `commands/antiraid.ts` : status, réglage des seuils, `unlock`.
10. **T10** — manifeste `index.ts`, README, revue de branche.
