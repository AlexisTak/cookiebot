# Socle technique du bot Discord — Design

**Date** : 2026-07-09
**Sous-projet** : 1/11 (voir ordre de priorité dans `CLAUDE.md`)
**Statut** : validé

## Contexte

Le dépôt ne contient aujourd'hui qu'un `package.json` CommonJS mono-package avec `discord.js` en dépendance. Aucun code source. Le projet cible est un bot Discord modulaire, configurable par serveur depuis un dashboard web, décrit dans `prompt.md` et `CLAUDE.md`.

La portée totale (11 chantiers, de la modération à la musique) est trop large pour un seul spec. Chaque chantier devient un sous-projet avec son propre cycle spec → plan → implémentation. Ce document couvre le premier : le socle.

## Objectif

Livrer l'infrastructure sur laquelle tous les modules suivants se brancheront, et prouver qu'elle fonctionne de bout en bout avec un module témoin `ping`.

Critère de succès : `pnpm dev:bot` démarre le bot ; `/ping` répond sur un serveur de test ; désactiver le module `ping` pour ce serveur dans `GuildModuleState` fait disparaître la réponse sans redémarrage.

## Environnement

- Node 24, pnpm 11.3, Docker 29 (vérifiés sur la machine de dev)
- Postgres et Redis lancés via `docker-compose.yml` en local

## Décisions d'architecture

### 1. Monorepo pnpm, ESM, TypeScript strict

Le `package.json` racine devient un manifeste de workspace privé, sans dépendances. `discord.js` redescend dans `apps/bot`. `node_modules/` et `package-lock.json` sont supprimés au profit de `pnpm-lock.yaml`. Aucun code n'est perdu — il n'y en a pas.

Alternative écartée : un package unique. Le dashboard devra partager les types et le client Prisma avec le bot ; sans workspace, cette mise en commun impose une refonte ultérieure.

### 2. Lecture de config : `ConfigService` avec cache Redis

Lecture depuis `GuildConfig` via Prisma, mise en cache Redis avec TTL, invalidation explicite à l'écriture. Le dashboard et le bot sont deux process distincts : ils communiquent l'invalidation par Redis pub/sub, pas par un appel HTTP direct.

Alternatives écartées :
- Config chargée en mémoire au boot — impose un redémarrage à chaque modification depuis le dashboard.
- Lecture Prisma à chaque event — une requête par message sur le chemin chaud de l'automod et du gain d'XP. Intenable.

### 3. Routeur d'events central

Le bot enregistre **un seul** listener par type d'event Discord. Le routeur résout la guild, lit `GuildModuleState`, et n'appelle que les handlers des modules activés pour cette guild.

Bénéfices : la logique d'activation vit à un seul endroit ; les exceptions des modules sont capturées à la frontière ; discord.js n'émet pas de `MaxListenersExceededWarning` (déclenché au-delà de 10 listeners sur un même event, atteint mécaniquement avec ~15 modules écoutant `messageCreate`).

Alternative écartée : chaque module attache ses propres listeners. Duplique la vérification d'activation dans chaque module et laisse une exception non capturée tuer le process.

## Arborescence

```
.
├── pnpm-workspace.yaml
├── package.json                    # privé, scripts racine seulement
├── docker-compose.yml              # postgres + redis (dev)
├── .env.example
├── apps/
│   └── bot/
│       └── src/
│           ├── index.ts            # bootstrap
│           ├── core/
│           │   ├── client.ts       # extension Client, intents
│           │   ├── logger.ts       # pino → console + fichier + salon Discord
│           │   ├── config.ts       # ConfigService (Prisma + Redis)
│           │   ├── registry.ts     # chargement + registre des modules
│           │   ├── router.ts       # routeur d'events central
│           │   └── errors.ts       # handler global, capture process
│           ├── modules/
│           │   └── ping/           # module témoin
│           ├── lib/redis.ts
│           └── deploy-commands.ts
└── packages/
    ├── db/                         # schema.prisma + client exporté
    └── shared/
        ├── env.ts                  # validation zod du .env
        └── types.ts                # Module, Command, EventHandler
```

Graphe de dépendances : `shared` ← `db` ← `bot`. Sens unique, pas de cycle.

## Modèle de données

Trois tables. Les tables XP, sanctions et tickets arriveront avec leurs sous-projets respectifs.

```prisma
model Guild {
  id        String   @id            // snowflake Discord
  name      String
  createdAt DateTime @default(now())
  configs   GuildConfig[]
  modules   GuildModuleState[]
}

model GuildConfig {
  guildId    String
  moduleName String
  config     Json                   // validé par le configSchema du module
  updatedAt  DateTime @updatedAt
  guild      Guild    @relation(fields: [guildId], references: [id], onDelete: Cascade)
  @@id([guildId, moduleName])
}

model GuildModuleState {
  guildId    String
  moduleName String
  enabled    Boolean  @default(false)
  guild      Guild    @relation(fields: [guildId], references: [id], onDelete: Cascade)
  @@id([guildId, moduleName])
}
```

**`config` est un `Json`, pas des colonnes typées.** Chaque module possède son propre schéma zod ; des colonnes typées imposeraient une migration à chaque nouveau module. Le typage est restitué à la lecture : `ConfigService` parse le JSON avec le `configSchema` du module et renvoie un objet typé. Le parse zod est obligatoire à *chaque* lecture, pas seulement à l'écriture — aucune contrainte SQL ne protège le contenu de la colonne.

**Un JSON qui ne valide plus** (après évolution du schéma) est journalisé en `warn` puis remplacé par `defaultConfig` du module. Le module ne plante pas. Ce fallback rend les migrations de config non bloquantes.

**Clés primaires composites `[guildId, moduleName]`** : une seule ligne de config par module et par serveur, unicité garantie par la base.

**`onDelete: Cascade`** : le retrait du bot d'un serveur supprime la `Guild` et tout ce qui en dépend.

**Pas de table `Module`.** La liste des modules est le code source. Une table serait un miroir à tenir synchronisé sans bénéfice.

## Contrat `Module`

```ts
export interface ModuleContext<TConfig = unknown> {
  client: BotClient;
  logger: Logger;                          // déjà préfixé du nom du module
  prisma: PrismaClient;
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
2. Connexion Prisma, puis Redis. L'échec de l'un des deux empêche la connexion à Discord : un bot en ligne sans base ne produit que des erreurs visibles par les membres. En particulier, l'anti-raid sans son état Redis partagé ne tourne pas — silencieusement.
3. `registry.ts` scanne `src/modules/*/index.ts`, valide la conformité au contrat `Module`, et refuse deux modules portant le même `name`.
4. `router.ts` agrège les `events` de tous les modules et enregistre un seul listener par type d'event Discord.
5. `client.login()`.
6. Sur `ready`, chaque `init()` est appelé. Un `init()` qui échoue désactive ce module et laisse les autres tourner.

**Les slash commands ne sont pas déployées au boot.** `pnpm deploy:commands` est un script séparé lancé manuellement : cible guild en dev, globale en prod. Discord rate-limit lourdement le déploiement global ; le redéployer à chaque redémarrage en watch mode atteint la limite.

## Gestion des erreurs

Le routeur enveloppe chaque appel de handler de module. Une exception est capturée, journalisée avec `{ module, guildId, event }`, et n'atteint ni les autres modules ni le process.

Trois destinations de log : console (dev), fichier rotatif (prod), salon Discord (erreurs seulement). Le salon de logs est une config par serveur — il peut être absent, supprimé, ou inaccessible. **Le logger ne doit jamais lever d'exception depuis un `catch`.** Un `catch` vide reste interdit ; le logger est le moyen de ne pas en écrire.

`process.on('unhandledRejection')` et `process.on('uncaughtException')` : journalisation, extinction propre (déconnexion Discord, fermeture Prisma et Redis), sortie avec un code non nul. Docker redémarre le conteneur.

## Sécurité

Aucun secret en dur. `DISCORD_TOKEN`, `DATABASE_URL`, `REDIS_URL` et `DISCORD_CLIENT_ID` vivent dans `.env`, validés par `packages/shared/env.ts`. `.env` est ignoré par git ; `.env.example` liste les clés sans valeurs. Aucun log ne contient de token, y compris dans les messages d'erreur de validation zod.

## Tests

Vitest.

- `env.ts` — variable manquante ; variable au mauvais type ; l'erreur ne contient jamais la valeur.
- `ConfigService` — cache hit ; cache miss ; JSON invalide en base qui retombe sur `defaultConfig` ; invalidation du cache après `set`.
- `registry.ts` — module valide ; `name` dupliqué rejeté ; export malformé rejeté.
- `router.ts` — via un faux client Discord : un module qui lève ne doit pas empêcher un second module de recevoir l'event ; un module désactivé pour la guild ne reçoit pas l'event.

Pas de test d'intégration Discord dans le socle. Le module `ping` sert de vérification manuelle de bout en bout.

## Hors périmètre

Pas de dashboard, pas de commandes de modération, pas de XP, pas de Dockerfile de production, pas de CI. `docker-compose.yml` ne contient que Postgres et Redis, pour le développement local.

## Sous-projet suivant

Modération (automod, anti-raid, logs), selon l'ordre de priorité de `CLAUDE.md`.
