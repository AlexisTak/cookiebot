import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { loadModules, validateModules } from './registry.js';

const ok = {
  name: 'ping',
  description: 'répond pong',
  configSchema: z.object({}),
  defaultConfig: {},
};

describe('validateModules', () => {
  it('accepte un module conforme', () => {
    expect(validateModules([ok])).toHaveLength(1);
  });

  it('accepte un module avec commands et events', () => {
    const withHandlers = {
      ...ok,
      commands: [
        { name: 'ping', data: { name: 'ping', description: 'x' }, execute: async () => {} },
      ],
      events: [{ event: 'messageCreate' as const, execute: async () => {} }],
    };
    expect(validateModules([withHandlers])).toHaveLength(1);
  });

  it('rejette deux modules de même nom', () => {
    expect(() => validateModules([ok, { ...ok, description: 'autre' }])).toThrowError(/ping/);
  });

  it('rejette un module sans name', () => {
    const { name, ...broken } = ok;
    expect(() => validateModules([broken])).toThrowError(/name/);
  });

  it('rejette un module sans configSchema', () => {
    const { configSchema, ...broken } = ok;
    expect(() => validateModules([broken])).toThrowError(/configSchema/);
  });

  it('rejette un event hors de ROUTABLE_EVENTS', () => {
    const broken = { ...ok, events: [{ event: 'typingStart', execute: async () => {} }] };
    expect(() => validateModules([broken])).toThrowError(/typingStart/);
  });

  it('rejette un defaultConfig qui ne valide pas son propre configSchema', () => {
    const broken = {
      ...ok,
      configSchema: z.object({ n: z.number() }),
      defaultConfig: { n: 'pas un nombre' },
    };
    expect(() => validateModules([broken])).toThrowError(/defaultConfig/);
  });

  it('rejette une commande dont le name diffère de data.name', () => {
    const broken = {
      ...ok,
      commands: [
        { name: 'ping', data: { name: 'pong', description: 'x' }, execute: async () => {} },
      ],
    };
    expect(() => validateModules([broken])).toThrowError(/pong/);
  });
});

// `loadModules` importe `<dir>/<sous-dossier>/index.ts` pour CHAQUE sous-dossier
// de `modules/`. Un helper rangé là sans `index.ts` fait échouer le boot, et
// rien ne le dit : l'import est dynamique (invisible au typecheck) et aucun
// test ne chargeait le vrai répertoire. Celui-ci le charge.
describe('loadModules sur le répertoire réel', () => {
  it('charge tous les modules de apps/bot/src/modules sans lever', async () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const modules = await loadModules(path.join(here, '..', 'modules'));
    expect(modules.map((m) => m.name).sort()).toEqual(['antiraid', 'automod', 'mod-logs', 'moderation', 'ping']);
  });
});
