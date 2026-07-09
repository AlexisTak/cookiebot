# CLAUDE.md — Bot Discord communautaire (all-in-one)

> Fichier de mémoire projet lu automatiquement par Claude Code à chaque session.
> Il décrit l'architecture, les conventions et les règles non négociables du projet.

## Vue d'ensemble

Bot Discord modulaire pour serveur communautaire orienté créateur de contenu.
Chaque fonctionnalité est un **module indépendant**, activable/désactivable par serveur (guild)
depuis un **dashboard web**. Les données sont persistées en PostgreSQL hébergé par Supabase ;
Redis (Upstash) sert au cache, aux cooldowns et à l'anti-raid.

## Stack (à respecter strictement)

- **Langage** : TypeScript strict (`"strict": true`), Node.js 20+, ESM
- **Bot** : discord.js v14 (`@discordjs/rest`, `@discordjs/builders`, `@discordjs/voice`)
- **DB** : PostgreSQL hébergé par **Supabase**, en **connexion directe** via `postgres.js`.
  Pas de Prisma. Pas de `supabase-js` côté bot : PostgREST ajoute un aller-retour HTTP
  sur le chemin chaud (automod, gain d'XP) et ne donne pas de vraies transactions.
- **Cache / éphémère** : Redis hébergé par **Upstash** (`ioredis`)
- **Dashboard** : Next.js (App Router) + Tailwind + next-auth (Discord OAuth2)
- **IA** : SDK Anthropic (`@anthropic-ai/sdk`)
- **Monorepo** : pnpm workspaces — `apps/bot`, `apps/dashboard`, `packages/db`, `packages/shared`
- **Lint / format** : ESLint + Prettier ; commits conventionnels

### Connexion Supabase — deux pièges

1. **Utiliser le pooler** (`...pooler.supabase.com:6543`, mode transaction), pas la connexion
   directe port 5432 : celle-ci n'écoute qu'en IPv6, l'IPv4 étant une option payante.
2. Le pooler en mode transaction **interdit les prepared statements**. Le client doit être
   créé avec `prepare: false`. Sans ce réglage, les erreurs sont intermittentes et le
   message ne désigne pas la cause.

## Arborescence cible

```
.
├── apps/
│   ├── bot/
│   │   └── src/
│   │       ├── index.ts            # bootstrap client + chargement modules
│   │       ├── core/               # client, logger, config loader, error handler
│   │       ├── modules/            # 1 dossier = 1 module (voir convention module)
│   │       ├── commands/           # slash commands auto-chargées
│   │       ├── events/             # handlers d'events Discord auto-chargés
│   │       └── lib/                # helpers partagés (canvas, embeds, buttons)
│   └── dashboard/                  # Next.js
└── packages/
    ├── db/                         # migrations SQL versionnées + couche d'accès typée
    └── shared/                     # types, constantes, zod schemas partagés bot<->dashboard
```

Il n'y a pas de `docker-compose.yml` : la base (Supabase) et le cache (Upstash) sont hébergés,
et administrés à la main depuis leurs consoles respectives.

## Convention "module"

Chaque module vit dans `apps/bot/src/modules/<nom>/` et exporte un objet `Module` :

```ts
export interface Module {
  name: string;                 // identifiant unique (ex: "leveling")
  description: string;
  configSchema: z.ZodType;      // schéma zod de la config par guild
  defaultConfig: unknown;
  commands?: Command[];         // slash commands du module
  events?: EventHandler[];      // listeners Discord
  init?(ctx: ModuleContext): Promise<void>;  // setup (crons, webhooks...)
}
```

Règles :
- Un module ne lit JAMAIS la config d'un autre module directement — il passe par `ctx.config`.
- Toute config par serveur passe par la table `GuildConfig` (JSON typé par module) et est
  éditable depuis le dashboard. Rien de codé en dur (IDs de salon, rôles, seuils).
- Les modules sont activables/désactivables par guild (`GuildModuleState`).

## Règles non négociables

1. **Aucun secret en dur.** Tokens, clés API, DSN → `.env` + `packages/shared/env.ts` (validation zod). Ne jamais logger un token.
2. **Toujours vérifier les permissions** avant une action de modération (ban/kick/mute) et gérer le cas "hiérarchie de rôles insuffisante".
3. **Rate-limit & cooldowns** systématiques sur : gain d'XP, commandes IA (coût $), appels API externes.
4. **Gestion d'erreurs** : jamais de `catch` vide. Toute erreur remonte au logger centralisé + salon de logs.
5. **Interactions** : toujours `deferReply()` si le traitement dépasse ~2s. Respecter la limite des 3s de Discord.
6. **Slash commands** : déploiement "guild" en dev, "global" en prod. Ne pas re-déployer à chaque boot.
7. **DB** : tout accès passe par la couche `packages/db`. Un module n'ouvre jamais sa propre
   connexion et n'écrit jamais de SQL dans `apps/bot`. Les requêtes sont écrites en SQL
   paramétré via les tagged templates de `postgres.js` — **jamais** par concaténation de
   chaînes, qui rouvrirait la porte à l'injection SQL.
8. **Migrations** : chaque changement de schéma est un fichier SQL numéroté et immuable dans
   `packages/db/migrations/`. Une migration déjà appliquée ne se modifie pas ; on en ajoute une
   nouvelle. Elles sont appliquées à la main depuis la console Supabase.

## Limitations techniques connues (à rappeler avant d'implémenter)

- **YouTube / Twitch** : APIs officielles fiables (YouTube Data API v3 + PubSubHubbub ; Twitch EventSub). ✅ à prioriser.
- **TikTok / Instagram / Twitter(X)** : pas d'API publique fiable. Story TikTok, Reel IG, Tweet → services tiers payants ou libs non-officielles (instables, risque de ban IP). ⚠️ Toujours prévenir et proposer une alternative avant d'implémenter.
- **Musique** : le streaming YouTube via bot est contraire aux ToS de YouTube. Spotify ne permet pas le streaming direct (métadonnées seulement). ⚠️ À signaler.
- **VPN/Proxy detection** : Discord ne fournit pas l'IP des membres → nécessite un service externe et n'est pas fiable à 100%. Documenter la limite.
- **Supabase (offre gratuite)** : le projet est **mis en pause après 7 jours d'inactivité** et doit être réveillé à la main. Limites de connexions simultanées sur le pooler. ⚠️ À surveiller avant de dépendre du bot en production.
- **Upstash (offre gratuite)** : facturation à la commande, quota journalier. Un `messageCreate` très bavard (cooldown d'XP, automod) consomme des commandes Redis en continu. ⚠️ Regrouper les lectures (pipeline) plutôt que d'émettre une commande par vérification.

## Ordre de priorité de développement

1. Socle (core, DB, chargeur de modules, logs) → 2. Modération (automod, anti-raid) →
3. Onboarding (vérif, welcome, roles) → 4. XP/économie/profils → 5. Tickets/suggestions/sondages →
6. Dashboard (config de base) → 7. Notifs sociales (YT/Twitch d'abord) → 8. IA →
9. Événements/rappels → 10. Musique → 11. Stats avancées + Fan Club/boutique/succès.

## Sous-agents disponibles (`.claude/agents/`)

- `discord-module-builder` — crée un module complet suivant la convention ci-dessus.
- `prisma-db-architect` — conçoit/fait évoluer le schéma Prisma et les migrations.
- `dashboard-builder` — pages Next.js de config, protégées par OAuth + rôles.
- `security-mod-specialist` — automod, anti-raid, anti-scam, sanctions.
- `integrations-specialist` — notifications réseaux sociaux, live tracker, clips.
- `code-reviewer` — revue de code (sécurité, ToS, perfs, conventions projet).

## Commandes de dev

```bash
pnpm dev:bot          # bot en watch mode
pnpm dev:dashboard    # dashboard Next.js
pnpm deploy:commands  # (re)déploie les slash commands
pnpm test             # vitest
pnpm lint && pnpm typecheck
```

Les migrations ne sont pas scriptées : coller le contenu du fichier SQL dans l'éditeur SQL de
la console Supabase. Les données s'inspectent depuis cette même console (Table Editor).
