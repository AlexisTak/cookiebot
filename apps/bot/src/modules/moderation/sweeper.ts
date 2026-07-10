import { sweepExpired, type MuteDeps } from './muteService.js';

const SWEEP_INTERVAL_MS = 5 * 60_000; // 5 minutes

/**
 * Crée un sweeper périodique pour les mutes expirés.
 *
 * `start` lance un `setInterval` (non-unrefed : bloque `process.exit`,
 * le tick en cours finit avant la mort du process). `sweepOnce` est
 * exposé pour le rattrapage au boot (`init` du module l'appelle avant
 * `start`).
 */
export function createMuteSweeper(deps: MuteDeps): {
  start: () => void;
  sweepOnce: () => Promise<number>;
} {
  const tick = async (): Promise<number> => {
    try {
      const n = await sweepExpired(deps);
      if (n > 0) {
        deps.ctx.logger.info({ count: n }, 'Sweep mutes');
      }
      return n;
    } catch (error) {
      deps.ctx.logger.error({ error }, 'Sweep mutes : erreur');
      return 0;
    }
  };

  let timer: NodeJS.Timeout | null = null;

  return {
    start: () => {
      if (timer !== null) return;
      timer = setInterval(() => {
        void tick();
      }, SWEEP_INTERVAL_MS);
    },
    sweepOnce: tick,
  };
}
