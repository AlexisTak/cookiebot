import { describe, expect, it } from 'vitest';
import {
  ANTIRAID_DETECTED_CHANNEL,
  ANTIRAID_RESOLVED_CHANNEL,
  parseAntiraidDetected,
  parseAntiraidResolved,
  serializeAntiraidDetected,
  serializeAntiraidResolved,
  type AntiraidDetectedPayload,
  type AntiraidResolvedPayload,
} from './antiraidEvents.js';

const detected: AntiraidDetectedPayload = {
  shardIndex: 0,
  guildId: '123456789012345678',
  alertId: 'a1b2c3',
  joinCount: 12,
  youngCount: 11,
  windowSeconds: 30,
  detectedAt: 1_700_000_000_000,
};

const resolved: AntiraidResolvedPayload = {
  shardIndex: 0,
  guildId: '123456789012345678',
  alertId: 'a1b2c3',
  action: 'ban',
  moderatorId: '234567890123456789',
  affected: 9,
  skipped: 2,
  resolvedAt: 1_700_000_001_000,
};

describe('antiraidEvents', () => {
  it('expose les noms de canaux attendus', () => {
    expect(ANTIRAID_DETECTED_CHANNEL).toBe('cookiebot:antiraid:detected');
    expect(ANTIRAID_RESOLVED_CHANNEL).toBe('cookiebot:antiraid:resolved');
  });

  it('detected fait un aller-retour sans perte', () => {
    expect(parseAntiraidDetected(serializeAntiraidDetected(detected))).toEqual(detected);
  });

  it('resolved fait un aller-retour sans perte', () => {
    expect(parseAntiraidResolved(serializeAntiraidResolved(resolved))).toEqual(resolved);
  });

  it('rejette une action inconnue', () => {
    expect(() => parseAntiraidResolved(JSON.stringify({ ...resolved, action: 'banane' }))).toThrow(
      /antiraid:resolved/,
    );
  });

  it('rejette une fenêtre de 0 seconde', () => {
    expect(() => parseAntiraidDetected(JSON.stringify({ ...detected, windowSeconds: 0 }))).toThrow(
      /antiraid:detected/,
    );
  });
});
