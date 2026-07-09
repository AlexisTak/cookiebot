import { env } from '@cookiebot/shared';
import pino, { type Logger } from 'pino';

export type DiscordSink = (line: string) => Promise<void>;

let discordSink: DiscordSink | null = null;

/**
 * Branche la destination Discord. Appelé par le bootstrap une fois le client
 * connecté — donc bien après que le logger a commencé à servir.
 */
export function attachDiscordTransport(sink: DiscordSink): void {
  discordSink = sink;
}

const isDev = env.NODE_ENV === 'development';

export const logger: Logger = pino({
  level: env.LOG_LEVEL,
  ...(isDev
    ? { transport: { target: 'pino-pretty', options: { colorize: true } } }
    : {}),
  hooks: {
    logMethod(args, method, level) {
      // 50 = error, 60 = fatal
      if (level >= 50 && discordSink) {
        const line = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
        // Fire-and-forget : le salon de logs peut avoir été supprimé, ses
        // permissions révoquées, ou Discord peut être indisponible. Un logger
        // qui lève depuis un `catch` ferait perdre l'erreur d'origine.
        void discordSink(line).catch(() => {
          // Volontairement muet : c'est le seul endroit du socle où avaler une
          // erreur est correct. Journaliser ici rappellerait ce même hook.
        });
      }
      method.apply(this, args);
    },
  },
});

export function moduleLogger(name: string): Logger {
  return logger.child({ module: name });
}
