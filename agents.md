# Setup agentique Claude Code — Bot Discord

Ce dossier contient la configuration **Claude Code** pour développer le bot Discord : mémoire
projet, sous-agents spécialisés, skills et slash commands.

## Installation

Copie le contenu à la racine de ton dépôt Git :

```
ton-projet/
├── CLAUDE.md                 ← mémoire projet (conventions, stack, règles)
└── .claude/
    ├── agents/               ← sous-agents spécialisés
    ├── skills/               ← guides de bonnes pratiques
    └── commands/             ← slash commands (/new-module, etc.)
```

Ouvre le dossier dans Claude Code : `CLAUDE.md` et les agents/skills/commandes sont chargés
automatiquement.

## Sous-agents (`.claude/agents/`)

| Agent                     | Rôle                                                                     |
| ------------------------- | ------------------------------------------------------------------------ |
| `discord-module-builder`  | Crée un module du bot (leveling, tickets, welcome…) selon la convention. |
| `prisma-db-architect`     | Conçoit/évolue le schéma Prisma + migrations.                            |
| `dashboard-builder`       | Pages Next.js de config, protégées OAuth + rôles.                        |
| `security-mod-specialist` | Automod, anti-raid, anti-scam, sanctions progressives.                   |
| `integrations-specialist` | Notifs sociales, live tracker, clips, musique, IA.                       |
| `code-reviewer`           | Revue de code : sécurité, secrets, ToS, permissions, perfs.              |

Ils sont invoqués automatiquement selon la tâche, ou explicitement :
« Utilise l'agent `prisma-db-architect` pour ajouter les tables de tickets ».

## Skills (`.claude/skills/`)

| Skill                    | Contenu                                                             |
| ------------------------ | ------------------------------------------------------------------- |
| `discordjs-v14-patterns` | Interactions, composants, embeds, intents, pièges de la v14.        |
| `social-notifications`   | Faisabilité par plateforme (✅/⚠️), live tracker, clips.            |
| `leveling-economy`       | XP/niveaux, économie, points de fidélité, boutique, succès, profil. |

Ils se déclenchent tout seuls quand la tâche correspond.

## Slash commands (`.claude/commands/`)

| Commande                          | Effet                                                  |
| --------------------------------- | ------------------------------------------------------ |
| `/new-module <nom> <desc>`        | Scaffolde un module complet.                           |
| `/audit-security [chemin]`        | Audit sécurité/modération priorisé.                    |
| `/feasibility-check <plateforme>` | Rapport de faisabilité avant de coder une intégration. |

## Ordre de développement conseillé

Voir la section « Ordre de priorité » dans `CLAUDE.md` (socle → modération → onboarding → XP →
tickets → dashboard → notifs → IA → événements → musique → stats).

## Rappels importants intégrés aux agents

- **YouTube/Twitch** = APIs fiables (à prioriser). **TikTok/Instagram/X** = non officiel, instable →
  les agents préviennent et proposent une alternative avant d'implémenter.
- **Musique YouTube** = risque ToS signalé.
- **Aucun secret en dur**, permissions/hiérarchie toujours vérifiées, rate-limits sur XP et IA.
