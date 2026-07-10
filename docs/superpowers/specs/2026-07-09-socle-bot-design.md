# Socle technique du bot Discord — Design

**Date** : 2026-07-09
**Révisé** : 2026-07-09 — Prisma + Docker remplacés par Supabase + Upstash
**Sous-projet** : 1/11 (voir ordre de priorité dans `CLAUDE.md`)
**Statut** : validé

## Contexte

Le dépôt ne contenait qu'un `package.json` CommonJS mono-package. Le projet cible est un bot Discord modulaire, configurable par serveur depuis un dashboard web, décrit dans `prompt.md` et `CLAUDE.md`.

La portée totale (11 chantiers, de la modération à la musique) est trop large pour un seul spec. Chaque chantier devient un sous-projet avec son propre cycle spec → plan → implémentation. Ce document couvre le premier : le socle.

## Objectif

Livrer l'infrastructure sur laquelle tous les modules suivants se brancheront, et prouver qu'elle fonctionne de bout en bout avec un module témoin `ping`.

Critère de succès : `pnpm dev:bot` démarre le bot ; `/ping` répond sur un serveur de test ; désactiver le module `ping` pour ce serveur dans `guild_module_state` fait disparaître la réponse sans redémarrage.

## Environnement

- Node 24, pnpm 11.3
- **PostgreSQL hébergé par Supabase**, administré à la main depuis sa console
- **Redis hébergé par Upstash**, administré à la main depuis sa console
- Aucun Docker. Aucun service local à lancer.

## Décisions d'architecture

### 1. Monorepo pnpm, ESM, TypeScript strict

Le `package.json` racine est un manifeste de workspace privé, sans dépendances applicatives.

Alternative écartée : un package unique. Le dashboard devra partager les types et la couche d'accès aux données avec le bot ; sans workspace, cette mise en commun impose une refonte ultérieure.

### 2. Accès Postgres direct, pas de `supabase-js`

Supabase _est_ un PostgreSQL. Le bot s'y connecte par sa chaîne de connexion, avec `postgres.js`.

Alternatives écartées :

- **`supabase-js` (PostgREST)** — chaque requête est un aller-retour HTTP. Le gain d'XP et l'automod s'exécutent sur `messageCreate`, le chemin le plus chaud du bot. PostgREST n'offre pas non plus de transaction couvrant plusieurs requêtes.
- **Prisma** — écarté par décision produit. Sa génération de client et sa CLI de migration supposent un contrôle de la base que l'administration manuelle rend superflu.
- **Drizzle** — proposé, non retenu. Une dépendance de plus pour un socle dont les requêtes tiennent en quelques fonctions.

### 3. Pooler Supabase, port 6543, `prepare: false`

Supabase expose deux points d'entrée :

|                          | Port | Réseau                        | Prepared statements |
| ------------------------ | ---- | ----------------------------- | ------------------- |
| Connexion directe        | 5432 | IPv6 seulement (IPv4 payante) | Oui                 |
| Pooler, mode transaction | 6543 | IPv4                          | **Non**             |

On prend le pooler. Le mode transaction multiplexe plusieurs clients sur une même connexion Postgres : un prepared statement préparé sur l'un serait invisible de l'autre. `postgres.js` doit donc être créé avec `prepare: false`.

**C'est la décision la plus facile à oublier et la plus pénible à diagnostiquer** : sans ce réglage, les erreurs sont intermittentes, dépendent de la charge, et leur message ne désigne pas la cause.

### 4. Cache Redis chez Upstash, avec `ConfigService`

Lecture depuis `guild_config`, mise en cache Redis avec TTL, invalidation explicite à l'écriture. Le dashboard et le bot sont deux process distincts : ils communiquent l'invalidation par Redis pub/sub, pas par un appel HTTP direct.

Upstash facture à la commande. Le socle émet au plus une commande Redis par lecture de config, et le TTL amortit le reste.

Alternatives écartées :

- Config chargée en mémoire au boot — impose un redémarrage à chaque modification depuis le dashboard.
- Lecture Postgres à chaque event — une requête par message sur le chemin chaud. Intenable, et coûteux chez un hébergeur qui limite les connexions.

### 5. Routeur d'events central

Le bot enregistre **un seul** listener par type d'event Discord. Le routeur résout la guild, lit `guild_module_state`, et n'appelle que les handlers des modules activés pour cette guild.

Bénéfices : la logique d'activation vit à un seul endroit ; les exceptions des modules sont capturées à la frontière ; discord.js n'émet pas de `MaxListenersExceededWarning` (déclenché au-delà de 10 listeners sur un même event, atteint mécaniquement avec ~15 modules écoutant `messageCreate`).

Alternative écartée : chaque module attache ses propres listeners. Duplique la vérification d'activation dans chaque module et laisse une exception non capturée tuer le process.

### 6. Les modules ne voient jamais le SQL

`packages/db` expose des fonctions de dépôt typées (`guildConfig.find`, `moduleState.listEnabled`), pas le client SQL. `ModuleContext.db` porte ces fonctions.

Un module ne peut donc pas écrire de requête, ni ouvrir sa propre connexion. Les requêtes elles-mêmes sont écrites avec les _tagged templates_ de `postgres.js`, qui paramètrent les valeurs. La concaténation de chaînes est interdite : c'est la seule façon d'introduire une injection SQL dans ce projet.

## Arborescence

```
.
├── pnpm-workspace.yaml
├── package.json                    # privé, scripts racine seulement
├── .env.example
├── apps/
│   └── bot/
│       └── src/
│           ├── index.ts            # bootstrap
│           ├── core/
│           │   ├── client.ts       # extension Client, intents
│           │   ├── logger.ts       # pino → console + fichier + salon Discord
│           │   ├── config.ts       # ConfigService (db + Redis)
│           │   ├── state.ts        # ModuleStateService
│           │   ├── registry.ts     # chargement + registre des modules
│           │   ├── router.ts       # routeur d'events central
│           │   └── errors.ts       # handler global, capture process
│           ├── modules/
│           │   └── ping/           # module témoin
│           ├── lib/redis.ts
│           └── deploy-commands.ts
└── packages/
    ├── db/
    │   ├── migrations/             # SQL numéroté, immuable
    │   └── src/                    # client postgres.js + dépôts typés
    └── shared/
        ├── env.ts                  # validation zod du .env
        └── types.ts                # Module, Command, EventHandler
```

Graphe de dépendances : `db` ← `shared` ← `bot`. Sens unique, pas de cycle.

`db` ne dépend d'aucun paquet interne. C'est lui qui définit le type `Db`, que `shared` importe pour typer `ModuleContext`.

## Modèle de données

Trois tables, en `snake_case`. Les tables XP, sanctions et tickets arriveront avec leurs sous-projets.

```sql
create table guild (
  id          text primary key,          -- snowflake Discord
  name        text not null,
  created_at  timestamptz not null default now()
);

create table guild_config (
  guild_id    text not null references guild(id) on delete cascade,
  module_name text not null,
  config      jsonb not null,
  updated_at  timestamptz not null default now(),
  primary key (guild_id, module_name)
);

create table guild_module_state (
  guild_id    text not null references guild(id) on delete cascade,
  module_name text not null,
  enabled     boolean not null default false,
  primary key (guild_id, module_name)
);

create index guild_module_state_enabled_idx
  on guild_module_state (guild_id) where enabled;
```

**`config` est un `jsonb`, pas des colonnes typées.** Chaque module possède son propre schéma zod ; des colonnes typées imposeraient une migration à chaque nouveau module. Le typage est restitué à la lecture : `ConfigService` parse le JSON avec le `configSchema` du module et renvoie un objet typé. Le parse zod est obligatoire à _chaque_ lecture — aucune contrainte SQL ne protège le contenu de la colonne.

**Un JSON qui ne valide plus** (après évolution du schéma) est journalisé en `warn` puis remplacé par `defaultConfig` du module. Le module ne plante pas. Ce fallback rend les migrations de config non bloquantes.

**Clés primaires composites** : une seule ligne par module et par serveur, unicité garantie par la base.

**`on delete cascade`** : le retrait du bot d'un serveur supprime la `guild` et tout ce qui en dépend.

**Index partiel** `where enabled` : le routeur ne demande jamais que les modules actifs. L'index ne contient que ces lignes.

**Pas de table `module`.** La liste des modules est le code source. Une table serait un miroir à tenir synchronisé sans bénéfice.

### Row Level Security

Supabase active RLS sur les tables créées via son éditeur graphique, mais **pas** sur celles créées en SQL. Le bot se connecte avec le rôle propriétaire et contourne RLS de toute façon. La question ne se pose que le jour où le dashboard interrogera Supabase depuis le navigateur — ce que ce spec ne prévoit pas : le dashboard passera par son propre backend.

## Migrations

Un fichier SQL numéroté par changement de schéma, dans `packages/db/migrations/`. Immuable une fois appliqué : on n'édite jamais une migration passée, on en ajoute une.

Elles sont appliquées à la main, en collant leur contenu dans l'éditeur SQL de la console Supabase. Aucun outil de migration n'est installé, et aucune table de suivi n'existe : l'historique est celui de git.

C'est un compromis assumé, cohérent avec une base administrée manuellement. Il devient insuffisant le jour où plusieurs environnements (dev, prod) doivent rester synchronisés — auquel cas la CLI Supabase reprendra ce rôle.

## Contrat `Module`

```ts
export interface ModuleContext<TConfig = unknown> {
  client: Client;
  logger: Logger; // déjà préfixé du nom du module
  db: Db; // dépôts typés, pas le client SQL
  redis: Redis;
  config: {
    get(guildId: string): Promise<TConfig>;
    set(guildId: string, patch: Partial<TConfig>): Promise<void>;
  };
}

export interface Module<TConfig = unknown> {
  name: string;
  description: string;
  configSchema: z.ZodType<TConfig>;
  defaultConfig: TConfig;
  commands?: Command[];
  events?: EventHandler[];
  init?(ctx: ModuleContext<TConfig>): Promise<void>;
}
```

`ctx.config` est lié au module courant : la signature ne prend qu'un `guildId`, jamais un `moduleName`. Un module ne peut donc pas atteindre la config d'un autre module. La règle « un module ne lit jamais la config d'un autre » devient une propriété du type plutôt qu'une convention.

## Séquence de boot

Chaque étape échoue bruyamment plutôt que de continuer à moitié.

1. `env.ts` valide le `.env` avec zod. Une variable manquante arrête le process, en nommant la variable. **Jamais sa valeur** — aucun secret ne doit atteindre les logs.
2. Connexion Postgres (Supabase), puis Redis (Upstash). L'échec de l'un des deux empêche la connexion à Discord : un bot en ligne sans base ne produit que des erreurs visibles par les membres. En particulier, l'anti-raid sans son état Redis partagé ne tourne pas — silencieusement.
3. `registry.ts` scanne `src/modules/*/index.ts`, valide la conformité au contrat `Module`, et refuse deux modules portant le même `name`.
4. `router.ts` agrège les `events` de tous les modules et enregistre un seul listener par type d'event Discord.
5. `client.login()`.
6. Sur `ready`, chaque `init()` est appelé. Un `init()` qui échoue désactive ce module et laisse les autres tourner.

**Les slash commands ne sont pas déployées au boot.** `pnpm deploy:commands` est un script séparé lancé manuellement : cible guild en dev, globale en prod. Discord rate-limit lourdement le déploiement global ; le redéployer à chaque redémarrage en watch mode atteint la limite.

**Le projet Supabase gratuit est mis en pause après 7 jours sans activité.** Un démarrage qui échoue à se connecter après une longue pause n'est pas un bug du bot ; le message d'erreur de connexion doit le rappeler.

## Gestion des erreurs

Le routeur enveloppe chaque appel de handler de module. Une exception est capturée, journalisée avec `{ module, guildId, event }`, et n'atteint ni les autres modules ni le process.

Trois destinations de log : console (dev), fichier rotatif (prod), salon Discord (erreurs seulement). Le salon de logs est une config par serveur — il peut être absent, supprimé, ou inaccessible. **Le logger ne doit jamais lever d'exception depuis un `catch`.** Un `catch` vide reste interdit ; le logger est le moyen de ne pas en écrire.

`process.on('unhandledRejection')` et `process.on('uncaughtException')` : journalisation, extinction propre (déconnexion Discord, fermeture Postgres et Redis), sortie avec un code non nul.

## Sécurité

Aucun secret en dur. `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DATABASE_URL` et `REDIS_URL` vivent dans `.env`, validés par `packages/shared/src/env.ts`. `.env` est ignoré par git ; `.env.example` liste les clés sans valeurs.

`DATABASE_URL` et `REDIS_URL` contiennent désormais de **vrais mots de passe de services hébergés**, et non plus des identifiants de développement local jetables. Deux conséquences :

- Aucun log ne contient ces URL, y compris dans les messages d'erreur de validation zod et dans les erreurs de connexion. `postgres.js` et `ioredis` incluent parfois l'hôte dans leurs messages ; l'hôte seul est acceptable, la chaîne complète ne l'est pas.
- Une fuite de `DATABASE_URL` donne un accès total en écriture à la base. Elle se révoque en changeant le mot de passe de la base depuis la console Supabase.

Toutes les requêtes utilisent les tagged templates de `postgres.js`, qui envoient les valeurs comme paramètres liés. Aucune requête n'est construite par concaténation.

## Tests

Vitest.

- `env.ts` — variable manquante ; variable au mauvais type ; l'erreur ne contient jamais la valeur.
- `ConfigService` — cache hit ; cache miss ; JSON invalide en base qui retombe sur `defaultConfig` ; invalidation du cache après `set`.
- `ModuleStateService` — module absent, cache hit, cache corrompu, purge après écriture.
- `registry.ts` — module valide ; `name` dupliqué rejeté ; export malformé rejeté ; `defaultConfig` incohérent rejeté.
- `router.ts` — via un faux client Discord : un module qui lève ne doit pas empêcher un second module de recevoir l'event ; un module désactivé pour la guild ne reçoit pas l'event.

Les services sont testés contre une **fausse implémentation de `Db`**, pas contre Supabase. Un test unitaire qui ouvre une connexion réseau n'est pas un test unitaire : il est lent, non déterministe, et échoue quand le projet Supabase est en pause.

La couche `packages/db` elle-même n'a pas de test unitaire : ses fonctions ne contiennent que du SQL, dont la seule vérification utile est de l'exécuter contre un vrai Postgres. C'est le rôle de la vérification de bout en bout.

Pas de test d'intégration Discord dans le socle. Le module `ping` sert de vérification manuelle de bout en bout.

## Hors périmètre

Pas de dashboard, pas de commandes de modération, pas de XP, pas de conteneurisation, pas de CI, pas d'outil de migration automatisé.

## Sous-projet suivant

Modération (automod, anti-raid, logs), selon l'ordre de priorité de `CLAUDE.md`.
