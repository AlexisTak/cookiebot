-- Sanctions : table unique pour warn / mute / kick / ban.
--
-- Pourquoi plat (pas de polymorphisme) : 4 types fixes, pas un graphe
-- extensible. Le polymorphisme coûte plus en SQL brut qu'avec un ORM,
-- et nous utilisons postgres.js en tagged templates.
--
-- Pourquoi 'actif' calculé à la lecture : aucun cron ne bascule un
-- booléen, aucun invariant temporel à maintenir. findActiveMute filtre
-- `expires_at is null or expires_at > now()` au moment de la requête.
--
-- Pourquoi moderator_id pour tous (y compris le bot) : distinguer
-- 'manuel' vs 'auto' est une jointure guild.id = <bot_id>, pas une
-- colonne dédiée.
--
-- Conventions (cf. 0001_init.sql) :
--   - snake_case noms de tables / colonnes
--   - snowflake Discord en text
--   - on delete cascade : retirer le bot d'un serveur nettoie ses sanctions

create table sanction (
  id                  text primary key,                -- snowflake Discord ou nanoid
  guild_id            text not null references guild(id) on delete cascade,
  user_id             text not null,                   -- snowflake Discord
  moderator_id        text not null,                   -- snowflake Discord (humain ou bot)
  type                text not null check (type in ('warn', 'mute', 'kick', 'ban')),
  reason              text not null,
  duration_seconds    integer,                         -- null sauf pour mute
  delete_message_days integer check (delete_message_days between 0 and 7),  -- null sauf pour ban
  created_at          timestamptz not null default now(),
  expires_at          timestamptz,                     -- non-null pour mute, null pour les autres
  -- Contraintes différentielles par type (doublent la validation applicative) :
  constraint sanction_mute_has_duration
    check (type <> 'mute' or duration_seconds is not null),
  constraint sanction_mute_has_expiry
    check (type <> 'mute' or expires_at is not null),
  constraint sanction_not_mute_no_extras
    check (type = 'mute' or (duration_seconds is null and expires_at is null))
);

-- Audit par utilisateur : quelles sanctions pour ce user ?
create index sanction_guild_user_idx
  on sanction (guild_id, user_id, created_at desc);

-- Listing chronologique du serveur : toutes les sanctions récentes
create index sanction_guild_recent_idx
  on sanction (guild_id, created_at desc);

-- Détection de récidive : ce user a-t-il un mute actif ? Requête chaude
-- de l'automod, exécutée sur chaque messageCreate. Index partiel : ne
-- contient que les lignes mute non expirées, reste petit.
create index sanction_active_mute_idx
  on sanction (guild_id, user_id) where type = 'mute' and expires_at is not null;
