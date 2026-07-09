import { Client, GatewayIntentBits, Partials } from 'discord.js';

/**
 * Intents du socle.
 *
 * `GuildMessages` + `MessageContent` sont des intents privilégiés : ils doivent
 * être cochés dans le portail développeur Discord, onglet Bot. Sans cela,
 * `message.content` est vide et l'automod ne verra jamais rien.
 *
 * `Partials.Message` est nécessaire pour recevoir `messageDelete` sur des
 * messages absents du cache (donc : la quasi-totalité des messages anciens).
 */
export function createClient(): Client {
  return new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildVoiceStates,
    ],
    partials: [Partials.Message, Partials.Channel, Partials.GuildMember],
  });
}
