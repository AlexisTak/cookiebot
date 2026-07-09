import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { Router, guildIdFromEvent } from './router.js';

function fakeContext() {
  return {
    client: {} as never,
    logger: { error: vi.fn(), warn: vi.fn(), debug: vi.fn(), info: vi.fn() } as never,
    db: {} as never,
    redis: {} as never,
    config: { get: vi.fn(), set: vi.fn() },
  };
}

const base = { description: 'x', configSchema: z.object({}), defaultConfig: {} };

let client: EventEmitter;
let logger: { error: ReturnType<typeof vi.fn> };
let state: { isEnabled: ReturnType<typeof vi.fn> };

beforeEach(() => {
  client = new EventEmitter();
  logger = { error: vi.fn() };
  state = { isEnabled: vi.fn().mockResolvedValue(true) };
});

function build(modules: unknown[]) {
  const contexts = new Map(
    (modules as { name: string }[]).map((m) => [m.name, fakeContext()]),
  );
  return new Router({
    client: client as never,
    modules: modules as never,
    state: state as never,
    contexts: contexts as never,
    logger: logger as never,
  });
}

describe('guildIdFromEvent', () => {
  it("extrait guildId d'un message", () => {
    expect(guildIdFromEvent('messageCreate', [{ guildId: 'g1' }])).toBe('g1');
  });

  it("extrait guildId d'un guildMemberAdd", () => {
    expect(guildIdFromEvent('guildMemberAdd', [{ guild: { id: 'g2' } }])).toBe('g2');
  });

  it('renvoie null pour un DM sans guild', () => {
    expect(guildIdFromEvent('messageCreate', [{ guildId: null }])).toBeNull();
  });
});

describe('Router', () => {
  it('un seul listener Discord par type d\'event, quel que soit le nombre de modules', () => {
    const a = { ...base, name: 'a', events: [{ event: 'messageCreate', execute: vi.fn() }] };
    const b = { ...base, name: 'b', events: [{ event: 'messageCreate', execute: vi.fn() }] };
    build([a, b]).register();

    expect(client.listenerCount('messageCreate')).toBe(1);
  });

  it('appelle les handlers des modules activés', async () => {
    const execute = vi.fn().mockResolvedValue(undefined);
    const a = { ...base, name: 'a', events: [{ event: 'messageCreate', execute }] };
    build([a]).register();

    client.emit('messageCreate', { guildId: 'g1' });
    await vi.waitFor(() => expect(execute).toHaveBeenCalled());
  });

  it("n'appelle pas les handlers d'un module désactivé", async () => {
    state.isEnabled.mockResolvedValue(false);
    const execute = vi.fn();
    const a = { ...base, name: 'a', events: [{ event: 'messageCreate', execute }] };
    build([a]).register();

    client.emit('messageCreate', { guildId: 'g1' });
    await vi.waitFor(() => expect(state.isEnabled).toHaveBeenCalled());
    expect(execute).not.toHaveBeenCalled();
  });

  it('ignore un event sans guild (DM)', async () => {
    const execute = vi.fn();
    const a = { ...base, name: 'a', events: [{ event: 'messageCreate', execute }] };
    build([a]).register();

    client.emit('messageCreate', { guildId: null });
    await new Promise((r) => setImmediate(r));
    expect(execute).not.toHaveBeenCalled();
  });

  it("un module qui lève n'empêche pas le second de recevoir l'event", async () => {
    const boom = vi.fn().mockRejectedValue(new Error('boom'));
    const fine = vi.fn().mockResolvedValue(undefined);
    const a = { ...base, name: 'a', events: [{ event: 'messageCreate', execute: boom }] };
    const b = { ...base, name: 'b', events: [{ event: 'messageCreate', execute: fine }] };
    build([a, b]).register();

    client.emit('messageCreate', { guildId: 'g1' });
    await vi.waitFor(() => expect(fine).toHaveBeenCalled());
    expect(boom).toHaveBeenCalled();
  });

  it("journalise l'erreur avec module, guildId et event", async () => {
    const boom = vi.fn().mockRejectedValue(new Error('boom'));
    const a = { ...base, name: 'a', events: [{ event: 'messageCreate', execute: boom }] };
    build([a]).register();

    client.emit('messageCreate', { guildId: 'g1' });
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalled());
    expect(logger.error.mock.calls[0]?.[0]).toMatchObject({
      module: 'a',
      guildId: 'g1',
      event: 'messageCreate',
    });
  });

  it("n'enregistre pas de listener pour un event qu'aucun module n'écoute", () => {
    const a = { ...base, name: 'a', events: [{ event: 'messageCreate', execute: vi.fn() }] };
    build([a]).register();

    expect(client.listenerCount('guildMemberAdd')).toBe(0);
  });

  it('route une slash command vers le module propriétaire', async () => {
    const execute = vi.fn().mockResolvedValue(undefined);
    const a = {
      ...base,
      name: 'a',
      commands: [{ name: 'ping', data: { name: 'ping', description: 'x' }, execute }],
    };
    build([a]).register();

    client.emit('interactionCreate', {
      guildId: 'g1',
      isChatInputCommand: () => true,
      commandName: 'ping',
    });
    await vi.waitFor(() => expect(execute).toHaveBeenCalled());
  });

  it('ignore une commande inconnue sans lever', async () => {
    const a = { ...base, name: 'a', commands: [] };
    build([a]).register();

    client.emit('interactionCreate', {
      guildId: 'g1',
      isChatInputCommand: () => true,
      commandName: 'inconnue',
    });
    await new Promise((r) => setImmediate(r));
    expect(logger.error).not.toHaveBeenCalled();
  });
});
