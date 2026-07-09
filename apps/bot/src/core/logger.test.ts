import { describe, expect, it, vi } from 'vitest';
import { attachDiscordTransport, moduleLogger } from './logger.js';

describe('moduleLogger', () => {
  it('attache le nom du module à chaque ligne', () => {
    const child = moduleLogger('ping');
    expect(child.bindings().module).toBe('ping');
  });
});

describe('attachDiscordTransport', () => {
  it("n'appelle le sink que pour les erreurs", async () => {
    const sink = vi.fn().mockResolvedValue(undefined);
    attachDiscordTransport(sink);

    const log = moduleLogger('test-sink');
    log.warn('un avertissement');
    log.error('une erreur');

    await vi.waitFor(() => expect(sink).toHaveBeenCalledTimes(1));
    expect(sink.mock.calls[0]?.[0]).toContain('une erreur');
  });

  it("n'explose jamais si le sink lève", async () => {
    const sink = vi.fn().mockRejectedValue(new Error('salon de logs supprimé'));
    attachDiscordTransport(sink);

    const log = moduleLogger('test-throw');
    expect(() => log.error('boom')).not.toThrow();
    await vi.waitFor(() => expect(sink).toHaveBeenCalled());
  });
});
