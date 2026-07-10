import type { AnyModule, ModuleContext, RoutableEvent } from '@cookiebot/shared';
import type { ChatInputCommandInteraction, Client } from 'discord.js';
import type { Logger } from 'pino';
import type { ModuleStateService } from './state.js';

export interface RouterDeps {
  client: Client;
  modules: AnyModule[];
  state: ModuleStateService;
  /** Contexte par nom de module, construit par le bootstrap. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- registre hétérogène : voir AnyModule dans shared/types.ts
  contexts: Map<string, ModuleContext<any>>;
  logger: Logger;
}

/**
 * Retrouve la guild d'un event. Un event sans guild (message privé) n'est
 * routé vers aucun module : la config et l'activation sont par serveur.
 */
export function guildIdFromEvent(event: RoutableEvent, args: unknown[]): string | null {
  const first = args[0] as Record<string, unknown> | undefined;
  if (first === undefined || first === null) return null;

  if (typeof first.guildId === 'string') return first.guildId;

  const guild = first.guild as { id?: unknown } | undefined | null;
  if (guild !== undefined && guild !== null && typeof guild.id === 'string') return guild.id;

  return null;
}

interface CommandEntry {
  moduleName: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- registre hétérogène : voir AnyModule dans shared/types.ts
  execute(ctx: ModuleContext<any>, interaction: ChatInputCommandInteraction): Promise<void>;
}

/**
 * Enregistre UN SEUL listener discord.js par type d'event.
 *
 * discord.js émet un MaxListenersExceededWarning au-delà de 10 listeners sur
 * un même event ; avec une quinzaine de modules écoutant `messageCreate`, on
 * l'atteindrait mécaniquement. Le routeur supprime le problème par construction,
 * et centralise le filtrage par module activé ainsi que l'isolation des erreurs.
 */
export class Router {
  readonly #deps: RouterDeps;
  readonly #commands = new Map<string, CommandEntry>();

  constructor(deps: RouterDeps) {
    this.#deps = deps;
    for (const module of deps.modules) {
      for (const command of module.commands ?? []) {
        this.#commands.set(command.name, {
          moduleName: module.name,
          execute: command.execute,
        });
      }
    }
  }

  register(): void {
    const byEvent = new Map<RoutableEvent, AnyModule[]>();

    for (const module of this.#deps.modules) {
      for (const handler of module.events ?? []) {
        const list = byEvent.get(handler.event) ?? [];
        list.push(module);
        byEvent.set(handler.event, list);
      }
    }

    // Le routage des slash commands est un cas particulier d'interactionCreate.
    if (this.#commands.size > 0 && !byEvent.has('interactionCreate')) {
      byEvent.set('interactionCreate', []);
    }

    for (const [event, modules] of byEvent) {
      this.#deps.client.on(event, (...args: unknown[]) => {
        void this.#dispatch(event, modules, args);
      });
    }
  }

  async #dispatch(event: RoutableEvent, modules: AnyModule[], args: unknown[]): Promise<void> {
    const guildId = guildIdFromEvent(event, args);
    if (guildId === null) return;

    if (event === 'interactionCreate') {
      await this.#dispatchCommand(guildId, args[0]);
    }

    await Promise.all(modules.map((module) => this.#invokeModule(module, event, guildId, args)));
  }

  async #invokeModule(
    module: AnyModule,
    event: RoutableEvent,
    guildId: string,
    args: unknown[],
  ): Promise<void> {
    try {
      if (!(await this.#deps.state.isEnabled(guildId, module.name))) return;

      const ctx = this.#deps.contexts.get(module.name);
      if (ctx === undefined) {
        this.#deps.logger.error({ module: module.name }, 'Contexte de module introuvable');
        return;
      }

      for (const handler of module.events ?? []) {
        if (handler.event !== event) continue;
        // `AnyRoutableEventHandler` est l'union discriminée sur `event`. Quand
        // on a filtré par `handler.event === event`, le type du handler est
        // réduit à la variante correspondante, mais le `for...of` ci-dessus
        // élargit à nouveau. Le spread de `args` sur le tuple exact est alors
        // rejeté par TS. Le `as never` rétablit l'appel : on a déjà filtré par
        // event, donc le reste des args est garanti compatible à l'exécution.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- registre hétérogène, cf. AnyModule
        type Erased = { execute: (ctx: ModuleContext<any>, ...args: unknown[]) => Promise<void> };
        await (handler as Erased).execute(ctx, ...args);
      }
    } catch (error) {
      // Frontière d'isolation : l'exception d'un module ne remonte jamais au
      // process ni aux autres modules. Promise.all reçoit une promesse résolue.
      this.#deps.logger.error({ error, module: module.name, guildId, event }, 'Handler en échec');
    }
  }

  async #dispatchCommand(guildId: string, raw: unknown): Promise<void> {
    const interaction = raw as ChatInputCommandInteraction;
    if (typeof interaction.isChatInputCommand !== 'function') return;
    if (!interaction.isChatInputCommand()) return;

    const entry = this.#commands.get(interaction.commandName);
    if (entry === undefined) return; // Commande orpheline (déploiement obsolète).

    try {
      if (!(await this.#deps.state.isEnabled(guildId, entry.moduleName))) return;

      const ctx = this.#deps.contexts.get(entry.moduleName);
      if (ctx === undefined) {
        this.#deps.logger.error({ module: entry.moduleName }, 'Contexte de module introuvable');
        return;
      }

      await entry.execute(ctx, interaction);
    } catch (error) {
      this.#deps.logger.error(
        { error, module: entry.moduleName, guildId, command: interaction.commandName },
        'Commande en échec',
      );
    }
  }
}
