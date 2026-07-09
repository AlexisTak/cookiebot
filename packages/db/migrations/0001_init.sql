-- Socle : trois tables pour la config et l'activation des modules par serveur.
--
-- Conventions :
--   - snake_case pour noms de tables et de colonnes
--   - snowflake Discord en `text` (la précision du BIGINT varie selon les
--     versions ; text évite toute surprise)
--   - jsonb pour les configs : la forme est imposée par le configSchema zod
--     de chaque module, jamais par SQL
--   - on delete cascade : retirer le bot d'un serveur supprime tout ce qui en
--     dépend, sans intervention manuelle

create table guild (
  id          text primary key,                -- snowflake Discord
  name        text not null,
  created_at  timestamptz not null default now()
);

create table guild_config (
  guild_id    text not null references guild(id) on delete cascade,
  module_name text not null,
  config      jsonb not null,
  updated_at  timestamptz not null default now(),
  primary key (guild_id, module_name)
);

create table guild_module_state (
  guild_id    text not null references guild(id) on delete cascade,
  module_name text not null,
  enabled     boolean not null default false,
  primary key (guild_id, module_name)
);

-- Index partiel : le routeur ne demande QUE les modules actifs.
-- L'index ne contient donc que ces lignes, et reste petit.
create index guild_module_state_enabled_idx
  on guild_module_state (guild_id) where enabled;
