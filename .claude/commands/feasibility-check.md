---
description: Évalue la faisabilité d'une intégration externe (API/ToS) avant de coder.
argument-hint: [plateforme + fonctionnalité, ex: 'tiktok live']
allowed-tools: Read, Grep, Glob, WebSearch, WebFetch
---

Avant toute implémentation d'intégration externe, produis un rapport de faisabilité en déléguant à
l'agent `integrations-specialist` et en consultant le skill `social-notifications`.

Cible : $ARGUMENTS

Rends :

1. Classement de la source : ✅ API officielle fiable / ⚠️ non officielle et risquée.
2. La ou les voies techniques possibles (webhook, polling, service tiers, lib non-officielle) avec
   leurs contraintes (quotas, coût, stabilité, risque de ban IP, conformité ToS).
3. Une recommandation claire : implémenter maintenant / implémenter en "best effort" avec
   avertissement / utiliser un service tiers payant / reporter.
4. Si feu vert : l'esquisse d'architecture (Provider testable + Notifier Discord, idempotence via
   `lastItemId`, gestion des erreurs/backoff).

Ne commence à coder qu'après validation de l'utilisateur sur la recommandation.
