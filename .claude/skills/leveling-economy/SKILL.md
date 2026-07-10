---
name: leveling-economy
description: >-
  Guide d'implémentation du système d'XP/niveaux, de l'économie (monnaie), des points de fidélité
  Fan Club, de la boutique, des succès/badges et de la carte de profil. Consulte CE skill dès qu'il
  faut coder ou ajuster le gain d'XP, les paliers de niveau, les récompenses de rôle, les points de
  fidélité, la boutique, les achievements, ou la génération de la carte de profil.
---

# XP / Niveaux / Économie / Fan Club

> Objectif : un système équilibré, anti-triche (cooldowns), configurable par serveur, et cohérent
> entre XP, économie, fidélité et succès.

## 1. Gain d'XP

- **Par message** : XP aléatoire dans une fourchette (ex. 15–25) avec **cooldown Redis** (ex. 60s
  par user) pour éviter le farm par spam. Ignore les salons/rôles exemptés.
- **Par vocal** : XP proportionnel au temps réellement passé en vocal (exclure AFK, exclure seul dans
  un salon selon config). Accumule `voiceSeconds` et convertis en XP par tranche.
- Tout est configurable par guild (fourchette, cooldown, exemptions) via `GuildConfig`.

## 2. Courbe de niveaux

Choisis une courbe progressive claire et documentée. Exemple (style MEE6-like) :

```
xpPourNiveau(n) = 5 * n^2 + 50 * n + 100
xpTotal(N) = somme de xpPourNiveau(0..N-1)
```

- Stocke `xp` cumulé et calcule le `level` (ou stocke les deux et garde-les cohérents).
- À chaque changement de niveau : annonce (salon configurable) + attribution des **rôles de
  récompense** du palier atteint (récompenses automatiques).

## 3. Économie (monnaie)

- `Wallet(guildId, userId, balance)`. Gains : activité, événements, tirages ; dépenses : boutique.
- Toute mutation de solde est **transactionnelle** (`sql.begin()` de `postgres.js`) pour éviter les incohérences.
- Anti-abus : cooldowns sur les commandes de gain (daily, work…), plafonds configurables.

## 4. Fan Club — points de fidélité

Barème par défaut (configurable) :

```
+10   message
+50   présence vocale (par tranche)
+100  participation à un événement
+500  boost du serveur
```

- Table `LoyaltyPoint` séparée de la monnaie si tu veux deux économies distinctes, OU un seul solde
  si tu veux simplifier — décide selon le besoin et documente le choix.

### Boutique

`ShopItem` configurables par le dashboard. Exemples :

```
🎨 Couleur perso (crée/assigne un rôle de couleur)
📢 Rôle "ping vidéo"        🎖 Badge de profil
🎁 Ticket de tirage         💬 Accès canal privé
```

- Achat = vérifier le solde → débiter en transaction → appliquer l'effet (assigner un rôle, débloquer
  un badge, ajouter une entrée de tirage). Idempotent, avec `Purchase` en historique.

## 5. Succès (achievements)

`Achievement` (défini) + `UserAchievement` (débloqué). Exemples et déclencheurs :

```
Premier message           → au 1er message
100 messages              → compteur messages
1 mois sur le serveur      → ancienneté (joinedAt)
Booster                    → event guildMemberUpdate (premium)
Présent à 10 lives         → compteur de présence aux lives
Top 10 XP                  → recalcul périodique du classement
```

- Un moteur d'achievements centralisé écoute les events pertinents et débloque + notifie + attribue le
  badge. Rends les définitions data-driven (pas de `if` en dur par succès).

## 6. Carte de profil (image)

Génère une image avec `@napi-rs/canvas` (`lib/canvas/profile.ts`) affichant :
avatar, pseudo, niveau, barre d'XP (xp actuel / xp requis pour le prochain niveau), monnaie/points,
badges & succès, temps vocal, nombre de messages, rang global.

- Précharge les polices et le fond ; mets en cache l'avatar téléchargé.
- Rends le rendu paramétrable (thème/couleur achetable en boutique).
- Commande `/profil [@membre]` → `deferReply()` puis `editReply` avec l'`AttachmentBuilder`.

## Règles transverses

- Tous les seuils/barèmes/rôles → `GuildConfig`, jamais en dur, éditables au dashboard.
- Sépare la logique pure (calcul XP/niveau/scoring) des effets Discord → testable.
- Chaque mutation de solde/points est loggée pour l'audit.
