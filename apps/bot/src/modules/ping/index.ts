import type { Module } from '@cookiebot/shared';
import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import { z } from 'zod';

const configSchema = z.object({
  /** Réponse renvoyée par /ping. Configurable depuis le dashboard. */
  message: z.string().min(1).max(200),
});

type PingConfig = z.infer<typeof configSchema>;

const ping: Module<PingConfig> = {
  name: 'ping',
  description: 'Module témoin : vérifie que la chaîne config → commande → réponse fonctionne',
  configSchema,
  defaultConfig: { message: 'Pong !' },
  commands: [
    {
      name: 'ping',
      data: new SlashCommandBuilder()
        .setName('ping')
        .setDescription('Répond pong')
        .toJSON(),
      async execute(ctx, interaction) {
        if (interaction.guildId === null) {
          await interaction.reply({
            content: 'Cette commande ne fonctionne que dans un serveur.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        // Rien de codé en dur : la réponse vient de la config du serveur.
        const config = await ctx.config.get(interaction.guildId);
        await interaction.reply({ content: config.message });
      },
    },
  ],
};

export default ping;
