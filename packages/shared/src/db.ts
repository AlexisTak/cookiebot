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

export interface Db {
  guild: GuildRepo;
  guildConfig: GuildConfigRepo;
  moduleState: ModuleStateRepo;
}
