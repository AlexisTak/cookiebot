import type { ModuleContext } from '@cookiebot/shared';
import type { Logger } from 'pino';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMuteSweeper } from './sweeper.js';

vi.mock('./muteService.js', () => ({ sweepExpired: vi.fn() }));

const { sweepExpired } = await import('./muteService.js');

function makeDeps() {
  const logger = {
    info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(),
  } as unknown as Logger;
  const ctx = { logger } as unknown as ModuleContext;
  return {
    ctx,
    getConfig: vi.fn(),
    now: vi.fn(() => new Date('2026-07-10T12:00:00.000Z')),
    fetchGuild: vi.fn(),
  };
}

beforeEach(() => {
  vi.mocked(sweepExpired).mockReset();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it('start programme un intervalle ; sweepOnce appelle sweepExpired', async () => {
  vi.mocked(sweepExpired).mockResolvedValue(0);
  const deps = makeDeps();
  const sweeper = createMuteSweeper(deps);

  await sweeper.sweepOnce();
  expect(sweepExpired).toHaveBeenCalledTimes(1);

  sweeper.start();
  // Aucun appel supplémentaire immédiat
  expect(sweepExpired).toHaveBeenCalledTimes(1);

  vi.advanceTimersByTime(5 * 60_000);
  // L'intervalle a déclenché un sweep
  expect(sweepExpired).toHaveBeenCalledTimes(2);

  vi.advanceTimersByTime(5 * 60_000);
  expect(sweepExpired).toHaveBeenCalledTimes(3);
});

it('sweepExpired qui lève n\'arrête pas le sweeper', async () => {
  vi.mocked(sweepExpired).mockRejectedValueOnce(new Error('DB down'));
  vi.mocked(sweepExpired).mockResolvedValue(0);
  const deps = makeDeps();
  const sweeper = createMuteSweeper(deps);

  sweeper.start();
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(sweepExpired).toHaveBeenCalledTimes(1);
  // Le second tick passe (pas cassé par l'erreur précédente)
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(sweepExpired).toHaveBeenCalledTimes(2);
});
