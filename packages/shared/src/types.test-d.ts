import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ROUTABLE_EVENTS, type AnyModule, type Db, type Module } from './index.js';

const schema = z.object({ enabled: z.boolean() });
type Config = z.infer<typeof schema>;

const example: Module<Config> = {
  name: 'example',
  description: 'test',
  configSchema: schema,
  defaultConfig: { enabled: true },
  events: [
    {
      event: 'messageCreate',
      async execute(ctx, message) {
        // `message` est typé Message<boolean> sans annotation
        const config = await ctx.config.get(message.guildId ?? '');
        // `config.enabled` est un boolean, pas un unknown
        if (config.enabled) ctx.logger.debug('ok');
        // `db` expose les trois dépôts, pas le client SQL
        await ctx.db.moduleState.listEnabled(message.guildId ?? '');
      },
    },
  ],
};

describe('contrat Module', () => {
  it('un Module<Config> est assignable à AnyModule', () => {
    const erased: AnyModule = example;
    expect(erased.name).toBe('example');
  });

  it('ROUTABLE_EVENTS contient interactionCreate', () => {
    expect(ROUTABLE_EVENTS).toContain('interactionCreate');
  });

  it('les noms de ROUTABLE_EVENTS sont uniques', () => {
    expect(new Set(ROUTABLE_EVENTS).size).toBe(ROUTABLE_EVENTS.length);
  });

  it('Db expose les quatre dépôts', () => {
    // Assertion de type : si l'un manque, ça ne compile pas.
    // On instancie un Db conforme (mais factice) pour que les expect() de
    // runtime puissent lire la forme. Le but est de prouver la surface,
    // pas de tester une implémentation.
    const db: Db = {
      guild: { upsert: () => Promise.resolve() },
      guildConfig: { find: () => Promise.resolve(null), upsert: () => Promise.resolve() },
      moduleState: { listEnabled: () => Promise.resolve([]), upsert: () => Promise.resolve() },
      sanction: {
        create: () => Promise.resolve({} as never),
        listByUser: () => Promise.resolve([]),
        findActiveMute: () => Promise.resolve(null),
        listByGuild: () => Promise.resolve([]),
        listExpiredMutes: () => Promise.resolve([]),
      },
    };
    expect(typeof db.guild.upsert).toBe('function');
    expect(typeof db.guildConfig.find).toBe('function');
    expect(typeof db.moduleState.listEnabled).toBe('function');
    expect(typeof db.sanction.create).toBe('function');
  });
});
