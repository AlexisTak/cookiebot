import type { Logger } from 'pino';

/**
 * Capture les erreurs qui échappent à toute frontière applicative.
 *
 * On journalise, on tente une extinction propre, on sort avec un code non nul.
 * Poursuivre l'exécution après un `uncaughtException` laisse le process dans un
 * état indéterminé — le système d'init (systemd, Fly machines) redémarrera.
 */
export function installProcessHandlers(shutdown: () => Promise<void>, logger: Logger): void {
  let shuttingDown = false;

  const exit = async (code: number): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await shutdown();
    } catch (error) {
      logger.error({ error }, "Échec de l'extinction propre");
    }
    process.exit(code);
  };

  process.on('unhandledRejection', (reason) => {
    logger.error({ reason }, 'Promesse rejetée non gérée');
    void exit(1);
  });

  process.on('uncaughtException', (error) => {
    logger.error({ error }, 'Exception non capturée');
    void exit(1);
  });

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      logger.info({ signal }, 'Arrêt demandé');
      void exit(0);
    });
  }
}
