import type {
  ChatInputCommandInteraction,
  Client,
  ClientEvents,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { z } from 'zod';
import type { Db } from './db.js';

/**
 * Events Discord que le routeur central sait rattacher à une guild.
 *
 * Un event absent de cette liste ne peut pas être filtré par module activé,
 * puisqu'on ne saurait pas à quel serveur il appartient.
 */
export const ROUTABLE_EVENTS = [
  'messageCreate',
  'messageDelete',
  'messageUpdate',
  'guildMemberAdd',
  'guildMemberRemove',
  'guildMemberUpdate',
  'interactionCreate',
  'voiceStateUpdate',
] as const satisfies readonly (keyof ClientEvents)[];

export type RoutableEvent = (typeof ROUTABLE_EVENTS)[number];

/**
 * Accès à la config du module courant, et de lui seul.
 *
 * Aucune méthode ne prend de `moduleName` : un module ne peut pas
 * atteindre la config d'un autre module, même intentionnellement.
 */
export interface ModuleConfigAccessor<TConfig> {
  get(guildId: string): Promise<TConfig>;
  set(guildId: string, patch: Partial<TConfig>): Promise<void>;
}

export interface ModuleContext<TConfig = unknown> {
  client: Client;
  logger: Logger; // déjà préfixé du nom du module
  db: Db; // dépôts typés, pas le client SQL
  redis: Redis;
  config: ModuleConfigAccessor<TConfig>;
}

export interface Command<TConfig = unknown> {
  /** Nom exact de la slash command, doit correspondre à `data.name`. */
  name: string;
  data: RESTPostAPIChatInputApplicationCommandsJSONBody;
  /**
   * `this: void` interdit à l'implémentation de dépendre de `this` : le
   * routeur détache la méthode de son objet pour l'indexer par nom. Tout
   * état nécessaire passe par `ctx`.
   */
  execute(
    this: void,
    ctx: ModuleContext<TConfig>,
    interaction: ChatInputCommandInteraction,
  ): Promise<void>;
}

export interface EventHandler<TConfig = unknown, K extends RoutableEvent = RoutableEvent> {
  event: K;
  execute(ctx: ModuleContext<TConfig>, ...args: ClientEvents[K]): Promise<void>;
}

/**
 * Helper pour qu'un `event: 'messageCreate'` à l'intérieur d'un littéral
 * déduise K = 'messageCreate' plutôt que de retomber sur le défaut `RoutableEvent`.
 * Sans cette union discriminée, le `event` du littéral est élargi à
 * `RoutableEvent` et les arguments de `execute` deviennent l'union de tous
 * les tuples de `ClientEvents`, ce qui rend l'accès à `message.guildId`
 * impossible dans un handler `messageCreate`.
 */
export type AnyRoutableEventHandler<TConfig = unknown> = {
  [K in RoutableEvent]: {
    event: K;
    execute(ctx: ModuleContext<TConfig>, ...args: ClientEvents[K]): Promise<void>;
  };
}[RoutableEvent];

export interface Module<TConfig = unknown> {
  /** Identifiant unique, en kebab-case. Sert de clé en base et de préfixe de log. */
  name: string;
  description: string;
  configSchema: z.ZodType<TConfig>;
  defaultConfig: TConfig;
  commands?: Command<TConfig>[];
  events?: AnyRoutableEventHandler<TConfig>[];
  init?(ctx: ModuleContext<TConfig>): Promise<void>;
}

/**
 * Un module dont on a oublié le paramètre de type.
 * Utilisé par le registre et le routeur, qui manipulent des modules
 * hétérogènes sans connaître leur TConfig.
 *
 * `unknown` ne conviendrait pas : `TConfig` est en position contravariante
 * dans `init`/`execute`, donc `Module<unknown>` n'accepte pas un
 * `Module<ModLogsConfig>`. Seul `any` laisse le registre stocker des modules
 * de configs différentes. Le TConfig réel est rétabli à l'appel.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- registre hétérogène, cf. supra
export type AnyModule = Module<any>;
