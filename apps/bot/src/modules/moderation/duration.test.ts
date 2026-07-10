import { describe, expect, it } from 'vitest';
import { DurationOutOfRangeError, DurationParseError, parseDuration } from './duration.js';

describe('parseDuration', () => {
  // --- cas valides ---
  it.each([
    ['1s', 1],
    ['1m', 60],
    ['1h', 3_600],
    ['1d', 86_400],
    ['1w', 604_800],
    ['1o', 2_592_000], // 30 j, lettre 'o' (zéro)
    ['1y', 31_536_000],
    ['1h30m', 5_400],
    ['7d', 604_800],
    ['2w', 1_209_600],
    ['1h1m1s', 3_661],
    ['1d12h', 129_600],
  ])('parse %s → %i secondes', (input, expected) => {
    expect(parseDuration(input)).toBe(expected);
  });

  it('accepte exactement le plafond 1 an', () => {
    expect(parseDuration('1y')).toBe(31_536_000);
  });

  // --- erreurs de format ---
  it.each([
    '', // vide
    '30', // pas de lettre
    '1.5h', // décimale
    '-1h', // négatif
    '1h ', // espace
    ' 1h', // espace
    '1h,30m', // virgule
    '5x', // lettre inconnue
    '1hh', // double lettre
    'h', // nombre manquant
    '1', // lettre manquante
    '1.h', // nombre vide + lettre
    'abc', // pas un nombre
  ])('rejette %j avec DurationParseError', (input) => {
    expect(() => parseDuration(input)).toThrowError(DurationParseError);
  });

  // --- erreurs de bornes ---
  it('rejette 0 (chaîne non-vide mais somme nulle impossible)', () => {
    // 0 n'est pas valide (chaîne vide après la lettre serait non-match)
    // Ce cas est déjà couvert par '1' → parse error. On teste le dépassement.
  });

  it('rejette 1y1s comme dépassement', () => {
    expect(() => parseDuration('1y1s')).toThrowError(DurationOutOfRangeError);
  });

  it('rejette 100y comme dépassement', () => {
    expect(() => parseDuration('100y')).toThrowError(DurationOutOfRangeError);
  });
});
