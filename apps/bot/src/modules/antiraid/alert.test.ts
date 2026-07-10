import type { Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';
import { type APIButtonComponentWithCustomId } from 'discord.js';
import {
  ANTIRAID_CUSTOM_ID_PREFIX,
  alertKey,
  buildAlertButtons,
  buildAlertEmbed,
  buildConfirmButtons,
  loadAlert,
  parseCustomId,
  storeAlert,
  type AlertRecord,
} from './alert.js';

/** `row.components` est une union trop large : on caste pour lire `data.custom_id`. */
const customIds = (row: ReturnType<typeof buildAlertButtons>): string[] =>
  row.components.map(
    (c) => (c as unknown as { data: APIButtonComponentWithCustomId }).data.custom_id,
  );

const record: AlertRecord = {
  guildId: '123456789012345678',
  userIds: ['1', '2', '3'],
  youngUserIds: ['1', '2'],
  detectedAt: 1_700_000_000_000,
};

describe('parseCustomId', () => {
  it('décode une action simple', () => {
    expect(parseCustomId(`${ANTIRAID_CUSTOM_ID_PREFIX}:lockdown:abc`)).toEqual({
      action: 'lockdown',
      confirmed: false,
      alertId: 'abc',
    });
  });

  it('décode une action confirmée', () => {
    expect(parseCustomId(`${ANTIRAID_CUSTOM_ID_PREFIX}:ban:confirm:abc`)).toEqual({
      action: 'ban',
      confirmed: true,
      alertId: 'abc',
    });
  });

  it('rend null pour un customId étranger', () => {
    expect(parseCustomId('autre:module:abc')).toBeNull();
  });

  it('rend null pour une action inconnue', () => {
    expect(parseCustomId(`${ANTIRAID_CUSTOM_ID_PREFIX}:banane:abc`)).toBeNull();
  });
});

describe('storeAlert / loadAlert', () => {
  it('stocke le lot sous une clé dédiée avec un TTL', async () => {
    const set = vi.fn().mockResolvedValue('OK');
    await storeAlert({ set } as unknown as Redis, 'abc', record);
    expect(set).toHaveBeenCalledWith(alertKey('abc'), JSON.stringify(record), 'EX', 86_400);
  });

  it('relit le lot', async () => {
    const get = vi.fn().mockResolvedValue(JSON.stringify(record));
    await expect(loadAlert({ get } as unknown as Redis, 'abc')).resolves.toEqual(record);
  });

  it('rend null si la clé a expiré', async () => {
    const get = vi.fn().mockResolvedValue(null);
    await expect(loadAlert({ get } as unknown as Redis, 'abc')).resolves.toBeNull();
  });

  it('rend null si le JSON est corrompu plutôt que de lever', async () => {
    const get = vi.fn().mockResolvedValue('{pas du json');
    await expect(loadAlert({ get } as unknown as Redis, 'abc')).resolves.toBeNull();
  });
});

describe('buildAlertButtons', () => {
  it("produit quatre boutons dont les customId portent l'alertId", () => {
    const ids = customIds(buildAlertButtons('abc'));
    expect(ids).toEqual([
      `${ANTIRAID_CUSTOM_ID_PREFIX}:lockdown:abc`,
      `${ANTIRAID_CUSTOM_ID_PREFIX}:kick:abc`,
      `${ANTIRAID_CUSTOM_ID_PREFIX}:ban:abc`,
      `${ANTIRAID_CUSTOM_ID_PREFIX}:ignored:abc`,
    ]);
  });

  it('garde chaque customId sous la limite Discord de 100 caractères', () => {
    const ids = customIds(buildAlertButtons('a'.repeat(32)));
    for (const id of ids) {
      expect(id.length).toBeLessThanOrEqual(100);
    }
  });
});

describe('buildConfirmButtons', () => {
  it('produit un bouton confirmer et un bouton annuler', () => {
    const ids = customIds(buildConfirmButtons('ban', 'abc'));
    expect(ids).toEqual([
      `${ANTIRAID_CUSTOM_ID_PREFIX}:ban:confirm:abc`,
      `${ANTIRAID_CUSTOM_ID_PREFIX}:ignored:abc`,
    ]);
  });
});

describe('buildAlertEmbed', () => {
  it('affiche le nombre de joins et de comptes récents', () => {
    const embed = buildAlertEmbed(record, 30);
    const json = embed.toJSON();
    expect(json.description).toContain('3');
    expect(json.description).toContain('2');
  });
});
