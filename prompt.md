# Prompt — Développement d'un bot Discord "tout-en-un" (Discord.js v14 + Dashboard Web)

## Contexte et objectif

Je veux développer un bot Discord complet et modulaire, destiné à un serveur communautaire orienté créateur de contenu (streaming/réseaux sociaux). Le bot doit être développé avec **Discord.js v14** (dernière version stable), en **TypeScript**, avec une architecture propre, modulaire et facilement extensible (chaque fonctionnalité = un module/plugin indépendant). Il doit être accompagné d'un **dashboard web** permettant aux admins de tout configurer sans toucher au code.

Merci de m'aider à construire ce projet étape par étape, en commençant par l'architecture globale puis en implémentant les modules un par un dans l'ordre de priorité que je donnerai.

---

## 1. Stack technique recommandée

- **Bot** : Node.js 20+, TypeScript, Discord.js v14, `@discordjs/rest`, `@discordjs/builders`
- **Base de données** : PostgreSQL hébergé par **Supabase**, en connexion directe via `postgres.js`
  (ni Prisma, ni `supabase-js`) ; **Upstash Redis** pour le cache/cooldowns/anti-raid
- **Dashboard** : Next.js (App Router) + Discord OAuth2 (via `next-auth`) + Tailwind CSS
- **Communication bot ↔ dashboard** : API REST interne (ou tRPC) partagée, backend commun
- **File d'attente musique** : `@discordjs/voice` + `play-dl` / `yt-dlp` (voir remarques légales plus bas)
- **IA** : API Claude (Anthropic) pour les réponses IA, résumés et traductions
- **Hébergement** : base et cache hébergés (Supabase, Upstash), administrés depuis leurs consoles.
  Aucun `docker-compose.yml`, aucun service local à lancer.
- **Slash commands** : gestion via un système de handlers auto-chargés (dossier `commands/`, `events/`)

---

## 2. Architecture générale demandée

- Structure en modules indépendants activables/désactivables par serveur (guild) depuis le dashboard
- Table `guildConfig` en base pour stocker la config par serveur (préfixes, salons, rôles, seuils XP, etc.)
- Système de permissions par rôle pour l'accès aux commandes sensibles
- Logger centralisé (fichiers + salon Discord dédié + dashboard)
- Gestion propre des erreurs (try/catch global, alertes en cas de crash)
- Déploiement des slash commands en mode "guild" pour le dev, "global" pour la prod

---

## 3. Modules de modération et sécurité

### 3.1 AutoMod & Anti-spam

- Détection de spam (messages répétés, flood, mentions massives, majuscules excessives, emojis excessifs)
- Sanctions progressives configurables (avertissement → mute → kick → ban)
- Whitelist de rôles/salons exemptés

### 3.2 Anti-raid intelligent

- Détection d'arrivées massives de comptes en peu de temps
- Détection de comptes récents (âge du compte < seuil configurable)
- Verrouillage automatique du serveur (lockdown) en cas de raid détecté
- Slowmode automatique déclenché selon l'activité

### 3.3 Modération avancée

- Anti Ghost Ping (détecte les mentions supprimées rapidement et les republie en log)
- Anti Scam / Anti Phishing / Anti Nitro Scam (base de données de liens malveillants + regex + API tierce type Google Safe Browsing)
- Détection de comptes récents à l'arrivée
- Détection VPN/Proxy (via service externe type IPQualityScore, si IP disponible — sinon documenter la limite technique : Discord ne fournit pas d'IP par défaut)
- Historique des sanctions par membre (consultable via commande et dashboard)
- Sanctions progressives avec paliers configurables

### 3.4 Logs complets

- Logs des messages supprimés/édités, arrivées/départs, changements de rôles/pseudo, sanctions, actions vocales
- Salons de logs séparés par catégorie (modération, membres, messages, vocal)
- Export/consultation des logs depuis le dashboard

---

## 4. Modules de gestion communautaire

### 4.1 Vérification des nouveaux membres

- Système de captcha ou bouton de confirmation avant accès au serveur
- Rôle "non vérifié" retiré après validation

### 4.2 Welcome personnalisable

- Message de bienvenue avec image générée (carte de bienvenue type Canvas), variables dynamiques (`{user}`, `{membercount}`, etc.)
- Configurable entièrement depuis le dashboard (texte, couleur, image de fond)

### 4.3 Reaction Roles & Auto Roles

- Attribution de rôle via réaction (ou menu de sélection / boutons)
- Attribution automatique de rôle à l'arrivée

### 4.4 Tickets de support

- Création de ticket via bouton/commande, salon privé généré, transcript sauvegardé à la fermeture
- Catégories de tickets configurables (support, signalement, candidature, etc.)

### 4.5 Suggestions

- Commande `/suggestion`, publication dans un salon dédié avec réactions 👍/👎, statut (acceptée/refusée/en cours) modifiable par les admins

### 4.6 Sondages

- Commande `/sondage` avec choix multiples, durée, résultats affichés en temps réel ou à la clôture

### 4.7 Messages temporaires

- Salons ou messages avec suppression automatique après un délai configurable

### 4.8 Statistiques du serveur

- Commande/dashboard affichant nombre de membres, messages/jour, activité vocale, etc. (voir section 8)

---

## 5. Système de niveaux, économie et fidélité

### 5.1 XP & Niveaux

- Gain d'XP par message (avec cooldown anti-spam d'XP) et par présence vocale
- Système de niveaux avec courbe configurable, annonces de level-up, rôles de récompense par palier

### 5.2 Récompenses automatiques

- Attribution automatique de rôles à certains paliers de niveau ou d'ancienneté

### 5.3 Fan Club — Points de fidélité

Système de points cumulables :

```
+10 message
+50 présence vocale
+100 participation événement
+500 booster
```

Boutique de points échangeables :

```
🎨 Couleur personnalisée de pseudo
📢 Rôle "ping vidéo" (notifié en priorité)
🎖 Badge exclusif sur le profil
🎁 Ticket de tirage au sort
💬 Accès à un canal privé
```

### 5.4 Succès (achievements)

Exemples de succès à débloquer, avec badge associé :

```
Premier message
100 messages envoyés
1 mois d'ancienneté sur le serveur
Booster du serveur
Présent à 10 lives
Top 10 du classement XP
```

### 5.5 Carte de profil membre

Génération d'une image de profil (Canvas) affichant :

- Avatar, pseudo, niveau, XP (barre de progression)
- Monnaie/points de fidélité
- Badges et succès débloqués
- Temps vocal cumulé, nombre de messages
- Rang global sur le serveur

---

## 6. Notifications de réseaux sociaux

Détection automatique et publication dans un salon dédié, avec boutons interactifs :

```
▶ Regarder   ❤️ Liker   💬 Commenter   🔁 Partager
```

Plateformes à surveiller :

- **TikTok** : nouvelle vidéo, live, story
- **YouTube** : nouvelle vidéo, live
- **Twitch** : live
- **Instagram** : nouveau reel
- **Twitter/X** : nouveau tweet

⚠️ **Remarque technique importante** : YouTube et Twitch disposent d'API officielles fiables (YouTube Data API v3 + PubSubHubbub/webhooks, Twitch EventSub). TikTok, Instagram et Twitter/X n'ont pas d'API publique gratuite couvrant tous ces cas d'usage (story, reel, tweet) — il faudra soit utiliser des services tiers payants (ex. RSS.app, Fxtwitter/Nitter pour X, bibliothèques non-officielles pour TikTok/Instagram), soit accepter des limitations (scraping, quotas, risques de blocage/ban IP, instabilité). Ce point doit être clarifié et priorisé dès le début du projet.

### Live Tracker

Format d'annonce de live :

```
🔴 {créateur} est en LIVE !

Titre : {titre}
👥 {viewers} viewers

[Rejoindre le live]
```

- Mise à jour périodique du nombre de viewers dans le message (édition du message toutes les X minutes)
- Détection automatique de fin de live

### Clips

- Commande `/clip <url>` : le bot récupère les métadonnées (miniature, durée, auteur) via oEmbed/API disponible
- Classement des clips les plus soumis/likés (leaderboard)

---

## 7. Intelligence artificielle

- **Mention du bot** (`@Bot <question>`) → réponse générée via l'API Claude, avec contexte du salon si pertinent
- **`/resume`** → résumé des N derniers messages d'un salon (respect des limites de contexte, découpage si nécessaire)
- **`/trad <texte>`** → traduction automatique (via l'API Claude ou une API de traduction dédiée)
- Prévoir un système de rate-limit/coût pour éviter les abus (l'API IA a un coût par appel)

---

## 8. Événements et rappels

Commande `/event` avec paramètres :

```
Nom, Date, Heure, Nombre de places
```

- Inscription des membres via bouton (avec liste d'attente si places limitées)
- Rappels automatiques envoyés : 24h avant / 1h avant / 15 min avant
- Annulation/modification d'événement par l'organisateur ou un admin

---

## 9. Musique

- Sources : Spotify (métadonnées uniquement, Spotify ne permet pas le streaming direct), Deezer, YouTube, SoundCloud
- File d'attente, pause/reprise, skip, boucle, volume
- ⚠️ Remarque légale : le streaming audio de YouTube via des bots tiers est contraire aux conditions d'utilisation de YouTube et l'accès à l'API peut être instable/bloqué. À évaluer selon la tolérance au risque du projet.

---

## 10. Statistiques avancées (admins)

- Messages/jour, activité vocale, heures de pointe
- Membres actifs vs inactifs, taux de rétention
- Nouveaux membres / départs (courbe dans le temps)
- Salons les plus actifs
- Temps de réponse moyen du staff (sur les tickets par exemple)
- Visualisation sous forme de graphiques sur le dashboard

---

## 11. Dashboard Web (admin)

Fonctionnalités à couvrir :

- Authentification via Discord OAuth2, sélection du serveur à administrer
- Configuration de tous les modules ci-dessus (activation/désactivation, salons, rôles, textes, seuils)
- Consultation des logs
- Gestion des tickets ouverts/fermés
- Création/gestion de giveaways
- Historique et gestion des sanctions
- Visualisation des statistiques (graphiques)
- Gestion de la file de musique en cours
- Gestion des niveaux et de l'économie (ajustement manuel, reset, config des taux d'XP)
- Interface responsive, accès restreint selon les rôles Discord des utilisateurs

---

## 12. Priorisation — état d'avancement

Légende : `[x]` livré et testé · `[~]` partiel · `[ ]` non commencé.
Cet état est vérifiable : `pnpm lint && pnpm typecheck && pnpm test`.

- [x] **1. Socle technique** — monorepo pnpm, `packages/{shared,db}`, chargeur de modules,
      routeur d'events, config par guild, activation par guild, logger pino, déploiement
      des slash commands, module témoin `ping`.
- [~] **2. Modération** — fondations de sécurité
  - [x] Couche de données des sanctions (`sanction`, migration `0002`, dépôt typé, zod)
  - [x] Logs (`mod-logs`) : messages supprimés/édités, arrivées/départs, rôles, pseudo,
        timeout, et les sanctions via Redis pub/sub
  - [ ] Commandes `/warn`, `/kick`, `/ban`, `/history` — **plan écrit**, à implémenter
        (`docs/superpowers/plans/2026-07-10-moderation-commands.md`)
  - [ ] `/mute` et `/unmute` (sous-projet C2 : sanction avec état, à défaire plus tard)
  - [ ] AutoMod (spam, flood, mentions, majuscules, sanctions progressives)
  - [ ] Anti-raid, lockdown, slowmode automatique
  - [ ] Anti ghost ping, anti scam / phishing
  - [ ] Salons de logs séparés par catégorie ; logs vocaux
- [ ] **3. Onboarding** (vérification, welcome, auto-roles, reaction roles)
- [ ] **4. Niveaux/XP + économie + profils**
- [ ] **5. Tickets, suggestions, sondages**
- [ ] **6. Dashboard web** (config de base) — `apps/dashboard` n'existe pas encore
- [ ] **7. Notifications réseaux sociaux** (YouTube/Twitch d'abord, plus fiables)
- [ ] **8. IA** (mention, résumé, traduction)
- [ ] **9. Événements avec rappels**
- [ ] **10. Musique**
- [ ] **11. Statistiques avancées + Fan Club/boutique/succès**

---

## 13. Ce que j'attends de toi (assistant)

- Me proposer une arborescence de projet complète (bot + dashboard)
- Me générer le schéma de base de données (migrations SQL numérotées) pour l'ensemble des modules
- Implémenter les modules dans l'ordre de priorité ci-dessus, un par un, avec du code commenté et prêt à l'emploi
- Signaler clairement les limitations techniques ou légales rencontrées (APIs non officielles, quotas, ToS) avant de les implémenter
- Proposer des alternatives quand une fonctionnalité demandée n'est pas réalisable proprement (ex. story TikTok, streaming YouTube)
