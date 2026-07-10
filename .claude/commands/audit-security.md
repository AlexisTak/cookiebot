---
description: Lance un audit de sécurité/modération du code (secrets, permissions, anti-raid, ToS).
argument-hint: [chemin ou module optionnel]
allowed-tools: Read, Grep, Glob, Bash
---

Réalise un audit de sécurité en déléguant à l'agent `code-reviewer`, avec l'appui du specialist
`security-mod-specialist` pour la logique de modération.

Périmètre : $ARGUMENTS (si vide, audite l'ensemble de `apps/bot/src`).

Vérifie en priorité :

- Secrets/clés/tokens en dur ou loggés.
- Permissions Discord + hiérarchie de rôles avant toute action de modération.
- Garde-fous des actions de masse (anti-raid, lockdown) : réversibilité, seuils configurables,
  mode "alerte seulement" possible.
- Respect des quotas API et signalement des risques ToS (musique YouTube, scraping TikTok/IG/X).
- Validation des entrées (zod), gestion d'erreurs, rate-limits/cooldowns.

Rends un rapport priorisé 🔴 bloquant / 🟠 important / 🟡 suggestion, avec fichier:ligne et correctif.
Conclus par un verdict mergeable oui/non.
