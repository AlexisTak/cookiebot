/**
 * Surface publique de la couche d'accès aux données.
 *
 * Ce type est défini dans `shared` (et non dans `db`) pour briser le cycle :
 * `db` dépend de `shared` (pour `Module`), `shared` doit donc pouvoir
 * décrire la forme d'un `Db` sans l'importer.
 *
 * Un module reçoit un `db: Db` par son `ModuleContext`. Il ne peut PAS
 * ouvrir sa propre connexion ni écrire de SQL : les méthodes exposées sont
 * les seules fenêtres sur la base.
 */
export interface GuildConfigRepo {
  find(guildId: string, moduleName: string): Promise<unknown | null>;
  upsert(guildId: string, moduleName: string, config: unknown): Promise<void>;
}

export interface ModuleStateRepo {
  listEnabled(guildId: string): Promise<string[]>;
  upsert(guildId: string, moduleName: string, enabled: boolean): Promise<void>;
}

export interface GuildRepo {
  upsert(id: string, name: string): Promise<void>;
}

export type SanctionType = 'warn' | 'mute' | 'kick' | 'ban';

export interface Sanction {
  id: string;
  guildId: string;
  userId: string;
  moderatorId: string;
  type: SanctionType;
  reason: string;
  durationSeconds: number | null;
  deleteMessageDays: number | null;
  createdAt: Date;
  expiresAt: Date | null;
}

export interface CreateSanctionInput {
  id: string;
  guildId: string;
  userId: string;
  moderatorId: string;
  type: SanctionType;
  reason: string;
  durationSeconds?: number | null;
  deleteMessageDays?: number | null;
  expiresAt?: Date | null;
}

export interface SanctionRepo {
  create(input: CreateSanctionInput): Promise<Sanction>;
  listByUser(guildId: string, userId: string, limit?: number): Promise<Sanction[]>;
  findActiveMute(guildId: string, userId: string): Promise<Sanction | null>;
  listByGuild(guildId: string, opts?: { since?: Date; limit?: number }): Promise<Sanction[]>;
}

export interface Db {
  guild: GuildRepo;
  guildConfig: GuildConfigRepo;
  moduleState: ModuleStateRepo;
  sanction: SanctionRepo;
}
