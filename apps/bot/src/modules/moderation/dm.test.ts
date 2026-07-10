import type { Client } from 'discord.js';
import type { Logger } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { tryDm } from './dm.js';

function loggerWith(warn = vi.fn()): Logger {
  return { warn, error: vi.fn(), info: vi.fn() } as unknown as Logger;
}

function clientWith(send: ReturnType<typeof vi.fn>): Client {
  return { users: { fetch: vi.fn().mockResolvedValue({ send }) } } as unknown as Client;
}

const base = {
  userId: '400000000000000000',
  guildName: 'CookieServer',
  type: 'kick' as const,
  reason: 'raid',
};

describe('tryDm', () => {
  it('rend true et envoie un message contenant le motif et le serveur', async () => {
    const send = vi.fn().mockResolvedValue(undefined);

    expect(await tryDm({ ...base, client: clientWith(send), logger: loggerWith() })).toBe(true);

    const { content } = send.mock.calls[0]?.[0] as { content: string };
    expect(content).toContain('raid');
    expect(content).toContain('CookieServer');
  });

  // Un DM fermé est le cas courant, pas une erreur : on ne lève pas.
  it('rend false quand le DM est fermé, sans lever', async () => {
    const send = vi.fn().mockRejectedValue(new Error('Cannot send messages to this user'));
    expect(await tryDm({ ...base, client: clientWith(send), logger: loggerWith() })).toBe(false);
  });

  it('rend false quand le fetch de l’utilisateur échoue, sans lever', async () => {
    const client = {
      users: { fetch: vi.fn().mockRejectedValue(new Error('Unknown User')) },
    } as unknown as Client;
    expect(await tryDm({ ...base, client, logger: loggerWith() })).toBe(false);
  });

  // Jamais de catch vide : l'échec est tracé.
  it('loggue l’échec', async () => {
    const warn = vi.fn();
    const send = vi.fn().mockRejectedValue(new Error('closed'));

    await tryDm({ ...base, client: clientWith(send), logger: loggerWith(warn) });

    expect(warn).toHaveBeenCalled();
  });

  it('adapte le verbe au type de sanction', async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    await tryDm({ ...base, type: 'ban', client: clientWith(send), logger: loggerWith() });

    const { content } = send.mock.calls[0]?.[0] as { content: string };
    expect(content).toContain('banni');
  });
});
