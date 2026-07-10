// apps/bot/src/modules/mod-logs/antiraidEmbeds.ts
import { EmbedBuilder } from 'discord.js';
import type { AntiraidDetectedPayload, AntiraidResolvedPayload } from '@cookiebot/shared';

export function buildAntiraidDetectedEmbed(p: AntiraidDetectedPayload): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle('Raid suspecté')
    .setColor(0xff0000)
    .setDescription(`**${p.joinCount}** arrivées en ${p.windowSeconds} s, dont **${p.youngCount}** comptes récents.`)
    .addFields({ name: 'Alerte', value: p.alertId, inline: true })
    .setTimestamp(new Date(p.detectedAt));
}

export function buildAntiraidResolvedEmbed(p: AntiraidResolvedPayload): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle(`Alerte anti-raid : ${p.action}`)
    .setColor(0x00aa55)
    .addFields(
      { name: 'Modérateur', value: `<@${p.moderatorId}>`, inline: true },
      { name: 'Cibles traitées', value: String(p.affected), inline: true },
      { name: 'Cibles ignorées', value: String(p.skipped), inline: true },
      { name: 'Alerte', value: p.alertId, inline: false },
    )
    .setTimestamp(new Date(p.resolvedAt));
}
