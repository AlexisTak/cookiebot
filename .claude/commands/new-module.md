---
description: Scaffolde un nouveau module du bot en suivant la convention Module du projet.
argument-hint: [nom-du-module] [courte description]
allowed-tools: Read, Write, Edit, Grep, Glob, Bash
---

Crée un nouveau module de bot nommé **$1** (description : "$2") en délégant à l'agent
`discord-module-builder`.

Étapes attendues :

1. Lis `CLAUDE.md` et le skill `discordjs-v14-patterns`, et inspire-toi d'un module existant.
2. Génère `apps/bot/src/modules/$1/index.ts` avec l'objet `Module` complet (name, description,
   configSchema zod, defaultConfig, commands, events, init).
3. Crée les slash commands et listeners nécessaires.
4. Si des tables Prisma manquent, NE les invente pas : liste-les et propose de lancer l'agent
   `prisma-db-architect`.
5. Ajoute le schéma zod de config dans `packages/shared` et prévois l'onglet de config dashboard.
6. Termine par une note "Comment tester" + la liste des dépendances/migrations à ajouter.

Respecte strictement : aucune config en dur, gestion d'erreurs, defer si > 2s, permissions vérifiées.
