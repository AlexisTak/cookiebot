import { EmbedBuilder } from 'discord.js';
import type { AutomodFiredPayload } from '@cookiebot/shared';

export function buildAutomodFiredEmbed(payload: AutomodFiredPayload): EmbedBuilder {
  const rules = payload.outcomes.map((o) => o.rule).join(', ');
  const details = payload.outcomes.map((o) => `- **${o.rule}** : ${o.reason}`).join('\n');
  return new EmbedBuilder()
    .setTitle('Automod déclenché')
    .setColor(0xff9900)
    .setDescription(details)
    .addFields(
      { name: 'Membre', value: `<@${payload.userId}>`, inline: true },
      {
        name: 'Salon',
        value: payload.channelId === null ? '(inconnu)' : `<#${payload.channelId}>`,
        inline: true,
      },
      { name: 'Règles', value: rules, inline: false },
    )
    .setTimestamp(new Date(payload.timestamp));
}
