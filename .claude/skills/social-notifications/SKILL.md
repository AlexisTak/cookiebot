---
name: social-notifications
description: >-
  Guide de faisabilité et d'implémentation des notifications réseaux sociaux du bot (nouvelle
  vidéo/live/story/reel/tweet sur YouTube, Twitch, TikTok, Instagram, Twitter/X), du live tracker
  avec compteur de viewers, et du système de clips. Consulte CE skill AVANT d'implémenter toute
  détection de contenu externe : il indique quelles sources sont fiables (API officielle) et
  lesquelles sont risquées (non officielles), pour éviter de construire des intégrations instables
  sans prévenir l'utilisateur.
---

# Notifications réseaux sociaux — faisabilité & implémentation

> Règle d'or : **classer la source avant de coder**. Prévenir l'utilisateur des sources instables
> et proposer une alternative. Ne jamais promettre une fiabilité qu'on ne peut pas tenir.

## Tableau de faisabilité

| Plateforme | Cas                  | Voie recommandée                                                | Fiabilité                  |
| ---------- | -------------------- | --------------------------------------------------------------- | -------------------------- |
| YouTube    | Nouvelle vidéo       | PubSubHubbub (webhook push)                                     | ✅ Élevée                  |
| YouTube    | Live                 | YouTube Data API v3 (polling `search?eventType=live`)           | ✅ Bonne (attention quota) |
| Twitch     | Live on/off          | EventSub (webhook `stream.online`/`stream.offline`)             | ✅ Élevée                  |
| TikTok     | Vidéo / Live / Story | Pas d'API publique → service tiers payant ou lib non-officielle | ⚠️ Faible/instable         |
| Instagram  | Reel                 | Pas d'API publique adaptée → service tiers (Apify/RSS.app)      | ⚠️ Faible                  |
| Twitter/X  | Tweet                | API X payante, ou Nitter/Fxtwitter (instables)                  | ⚠️ Moyenne/faible          |

## Détail par plateforme

### YouTube — nouvelles vidéos (✅)

Utilise **PubSubHubbub** : abonne l'URL de flux de la chaîne
(`https://www.youtube.com/xml/feeds/videos.xml?channel_id=...`) au hub Google ; YouTube pousse une
notif à ton webhook à chaque nouvelle vidéo. Zéro polling, quasi temps réel. Renouvelle
l'abonnement (lease ~5 jours). Vérifie la signature HMAC du hub.

### YouTube — lives (✅ avec quota)

Data API v3 : `search.list` avec `eventType=live` sur la chaîne. Coûte ~100 unités/appel → espace
les appels (quota 10 000 unités/jour par défaut). Mémorise l'ID de la diffusion pour ne pas
re-notifier.

### Twitch — lives (✅)

**EventSub** en mode webhook : abonne-toi à `stream.online` et `stream.offline` par broadcaster.
Twitch signe les requêtes (vérifie la signature). C'est la source la plus fiable de tout le bot
pour les lives. Idéal pour le **live tracker**.

### TikTok / Instagram / Twitter-X (⚠️)

Aucune API officielle gratuite ne couvre story TikTok, reel IG, ou tweet de façon durable.
Options, à présenter à l'utilisateur :

1. **Service tiers payant** (RSS.app, Apify, fournisseurs d'API sociales) — plus stable, coûte.
2. **Proxys communautaires** (Fxtwitter/Nitter pour X) — gratuits mais instables, peuvent disparaître.
3. **Libs non-officielles** (scraping TikTok/IG) — cassent souvent, risque de ban IP, maintenance lourde.
4. **Reporter** la fonctionnalité.

Toujours : implémenter derrière une interface commune (`SocialProvider`) pour pouvoir remplacer la
source sans toucher au reste, et logger clairement quand une source tombe.

## Live tracker

À `stream.online` (Twitch) ou détection de live (YouTube) :

```
🔴 {user} est en LIVE !

Titre : {titre}
👥 {viewers} viewers

[Rejoindre le live]  ← bouton Link vers l'URL du live
```

- Poste le message, stocke `messageId` + `channelId` en base (`LiveSession`).
- Rafraîchis le compteur de viewers en **éditant** le message toutes les N minutes (API viewers).
- À `stream.offline` : édite en "Live terminé" ou supprime, puis clôture la `LiveSession`.
- Ne crée jamais un nouveau message à chaque refresh (spam).

## Boutons d'action des notifs

`▶ Regarder / ❤️ Liker / 💬 Commenter / 🔁 Partager` :

- **Réalité technique** : un bot ne peut PAS liker/commenter/partager à la place de l'utilisateur sur
  une plateforme tierce. Ces boutons sont des **liens** (`ButtonStyle.Link`) qui ouvrent la vidéo à
  l'endroit voulu (page vidéo, section commentaires, dialogue de partage natif de la plateforme).
- Documente-le pour ne pas laisser croire à une interaction automatisée.

## Clips (`/clip <url>`)

- Récupère les métadonnées via **oEmbed** (YouTube, Twitch fournissent un endpoint oEmbed) : titre,
  auteur, miniature, et durée quand exposée.
- Stocke le clip (`Clip`) pour un **classement** (par soumissions/likes internes Discord).
- Pour TikTok, la miniature/durée dépend d'un provider oEmbed non garanti → best effort + fallback.

## Idempotence & robustesse (toutes sources)

- Stocke `lastItemId` par abonnement ; ne notifie que si l'item est nouveau.
- Backoff + retry sur erreurs réseau ; respecte les quotas.
- Sépare `Provider` (récupère les données) de `Notifier` (poste sur Discord) → testable et remplaçable.
