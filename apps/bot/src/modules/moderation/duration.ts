const MIN_SECONDS = 1;
const MAX_SECONDS = 31_536_000; // 1 an

const UNIT_SECONDS: Record<string, number> = {
  s: 1,
  m: 60,
  h: 3_600,
  d: 86_400,
  w: 604_800,
  o: 2_592_000, // 30 j
  y: 31_536_000,
};

/** Regex : capture chaque segment (nombre ≥ 1, lettre reconnue). */
const SEGMENT = /(?<n>\d+)(?<unit>[a-z])/g;

export class DurationParseError extends Error {
  readonly input: string;
  constructor(input: string, reason: string) {
    super(`Durée invalide « ${input} » : ${reason}`);
    this.name = 'DurationParseError';
    this.input = input;
  }
}

export class DurationOutOfRangeError extends Error {
  readonly input: string;
  readonly total: number;
  constructor(input: string, total: number) {
    super(`Durée invalide « ${input} » : ${total} secondes (plafond 1 an = ${MAX_SECONDS} s).`);
    this.name = 'DurationOutOfRangeError';
    this.input = input;
    this.total = total;
  }
}

/**
 * Parse une durée relative de la forme `[nombre][lettre]+`.
 *
 * Lettres : s (1), m (60), h (3600), d (86400), w (604800),
 * o (2592000 = 30 j), y (31536000 = 365 j).
 *
 * Pas d'espace, pas de virgule, pas de décimale. Total borné à
 * [1, 31 536 000] secondes.
 *
 * @throws {DurationParseError} format invalide
 * @throws {DurationOutOfRangeError} total hors bornes
 */
export function parseDuration(input: string): number {
  if (input.length === 0) {
    throw new DurationParseError(input, 'chaîne vide');
  }

  let total = 0;
  const matches: RegExpExecArray[] = [];
  let m: RegExpExecArray | null;
  SEGMENT.lastIndex = 0;
  while ((m = SEGMENT.exec(input)) !== null) {
    matches.push(m);
  }

  if (matches.length === 0) {
    throw new DurationParseError(input, 'aucun segment « nombre + unité » reconnu');
  }

  // Reconstitution de la chaîne reconnue : tout caractère hors segments
  // (espaces, ponctuation) doit rejeter l'entrée.
  const consumedLength = matches.reduce((acc, x) => acc + x[0].length, 0);
  if (consumedLength !== input.length) {
    throw new DurationParseError(input, 'caractères parasites');
  }

  for (const match of matches) {
    // Les groupes nommés sont toujours définis : le pattern les rend obligatoires.
    const { n, unit } = match.groups as { n: string; unit: string };
    const factor = UNIT_SECONDS[unit];
    if (factor === undefined) {
      // Ne devrait jamais arriver : la regex n'accepte que [a-z].
      // Garde explicite au cas où la regex évoluerait.
      throw new DurationParseError(input, `unité inconnue « ${unit} »`);
    }
    total += Number.parseInt(n, 10) * factor;
  }

  if (total < MIN_SECONDS) {
    throw new DurationOutOfRangeError(input, total);
  }
  if (total > MAX_SECONDS) {
    throw new DurationOutOfRangeError(input, total);
  }

  return total;
}
