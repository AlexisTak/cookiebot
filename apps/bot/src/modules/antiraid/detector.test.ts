// apps/bot/src/modules/antiraid/detector.test.ts
import { describe, expect, it } from 'vitest';
import { antiraidConfigSchema } from './config.js';
import { evaluate } from './detector.js';

const NOW = 1_700_000_000_000;
const DISCORD_EPOCH = 1_420_070_400_000n;
const HOUR_MS = 3_600_000;

/** Fabrique un ID dont le compte a exactement `ageHours` heures. */
function idAged(ageHours: number, salt: number): string {
  const created = BigInt(NOW - ageHours * HOUR_MS);
  return (((created - DISCORD_EPOCH) << 22n) + BigInt(salt)).toString();
}

const config = antiraidConfigSchema.parse({});

describe('evaluate', () => {
  it('retourne null en dessous du seuil de joins (9 ≠ 10)', () => {
    const ids = Array.from({ length: 9 }, (_, i) => idAged(1, i));
    expect(evaluate(ids, config, NOW)).toBeNull();
  });

  it('déclenche exactement au seuil de joins (10)', () => {
    const ids = Array.from({ length: 10 }, (_, i) => idAged(1, i));
    expect(evaluate(ids, config, NOW)).not.toBeNull();
  });

  it('retourne null si le ratio de comptes récents est sous le seuil (0.6 < 0.7)', () => {
    const young = Array.from({ length: 6 }, (_, i) => idAged(1, i));
    const old = Array.from({ length: 4 }, (_, i) => idAged(1000, 100 + i));
    expect(evaluate([...young, ...old], config, NOW)).toBeNull();
  });

  it('déclenche exactement au ratio seuil (0.7)', () => {
    const young = Array.from({ length: 7 }, (_, i) => idAged(1, i));
    const old = Array.from({ length: 3 }, (_, i) => idAged(1000, 100 + i));
    expect(evaluate([...young, ...old], config, NOW)).not.toBeNull();
  });

  it('ne déclenche PAS sur un pic de comptes anciens (lien viral)', () => {
    // Le seuil de joins est atteint, le ratio d'âge ne l'est pas.
    const ids = Array.from({ length: 30 }, (_, i) => idAged(5000, i));
    expect(evaluate(ids, config, NOW)).toBeNull();
  });

  it('youngUserIds est un sous-ensemble strict de userIds', () => {
    const young = Array.from({ length: 8 }, (_, i) => idAged(1, i));
    const old = Array.from({ length: 2 }, (_, i) => idAged(1000, 100 + i));
    const verdict = evaluate([...young, ...old], config, NOW);
    expect(verdict).not.toBeNull();
    expect(verdict?.userIds).toHaveLength(10);
    expect(verdict?.youngUserIds).toHaveLength(8);
    expect(verdict?.youngUserIds.every((id) => verdict.userIds.includes(id))).toBe(true);
  });

  it("un compte de 23 h 59 est récent, un de 24 h 01 ne l'est pas", () => {
    const justUnder = idAged(23.99, 1);
    const justOver = idAged(24.01, 2);
    const rest = Array.from({ length: 9 }, (_, i) => idAged(1, 10 + i));
    const verdict = evaluate([justUnder, justOver, ...rest], config, NOW);
    expect(verdict?.youngUserIds).toContain(justUnder);
    expect(verdict?.youngUserIds).not.toContain(justOver);
  });

  it('reporte detectedAt tel quel', () => {
    const ids = Array.from({ length: 10 }, (_, i) => idAged(1, i));
    expect(evaluate(ids, config, NOW)?.detectedAt).toBe(NOW);
  });
});
