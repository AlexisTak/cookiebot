import { readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { ROUTABLE_EVENTS, type AnyModule } from '@cookiebot/shared';

class ModuleValidationError extends Error {
  constructor(message: string) {
    super(`Module invalide : ${message}`);
    this.name = 'ModuleValidationError';
  }
}

function assertShape(candidate: unknown, index: number): asserts candidate is AnyModule {
  if (typeof candidate !== 'object' || candidate === null) {
    throw new ModuleValidationError(`entrée ${index} n'est pas un objet`);
  }
  const m = candidate as Record<string, unknown>;

  if (typeof m.name !== 'string' || m.name.length === 0) {
    throw new ModuleValidationError(`entrée ${index} : champ "name" manquant ou vide`);
  }
  if (typeof m.description !== 'string') {
    throw new ModuleValidationError(`"${m.name}" : champ "description" manquant`);
  }
  if (
    typeof m.configSchema !== 'object' ||
    m.configSchema === null ||
    typeof (m.configSchema as { safeParse?: unknown }).safeParse !== 'function'
  ) {
    throw new ModuleValidationError(`"${m.name}" : champ "configSchema" manquant ou non zod`);
  }
  if (!('defaultConfig' in m)) {
    throw new ModuleValidationError(`"${m.name}" : champ "defaultConfig" manquant`);
  }
}

export function validateModules(candidates: unknown[]): AnyModule[] {
  const seen = new Map<string, number>();
  const modules: AnyModule[] = [];

  candidates.forEach((candidate, index) => {
    assertShape(candidate, index);

    const previous = seen.get(candidate.name);
    if (previous !== undefined) {
      throw new ModuleValidationError(
        `nom en double "${candidate.name}" (entrées ${previous} et ${index})`,
      );
    }
    seen.set(candidate.name, index);

    // Un defaultConfig qui ne valide pas son propre schéma casserait chaque
    // serveur n'ayant pas de config personnalisée. On l'attrape au boot.
    const defaults = candidate.configSchema.safeParse(candidate.defaultConfig);
    if (!defaults.success) {
      throw new ModuleValidationError(
        `"${candidate.name}" : defaultConfig ne valide pas configSchema ` +
          `(champs : ${defaults.error.issues.map((i) => i.path.join('.')).join(', ')})`,
      );
    }

    for (const handler of candidate.events ?? []) {
      if (!(ROUTABLE_EVENTS as readonly string[]).includes(handler.event)) {
        throw new ModuleValidationError(
          `"${candidate.name}" : event "${handler.event}" absent de ROUTABLE_EVENTS`,
        );
      }
    }

    for (const command of candidate.commands ?? []) {
      if (command.name !== command.data.name) {
        throw new ModuleValidationError(
          `"${candidate.name}" : commande "${command.name}" ne correspond pas à data.name ` +
            `"${command.data.name}"`,
        );
      }
    }

    modules.push(candidate);
  });

  return modules;
}

/**
 * Scanne `dir` et importe le default export de chaque `<dir>/<module>/index.ts`.
 */
export async function loadModules(dir: string): Promise<AnyModule[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const candidates: unknown[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const entrypoint = path.join(dir, entry.name, 'index.ts');
    const imported: unknown = await import(pathToFileURL(entrypoint).href);
    const mod = (imported as { default?: unknown }).default;
    if (mod === undefined) {
      throw new ModuleValidationError(`"${entry.name}" : pas de default export dans index.ts`);
    }
    candidates.push(mod);
  }

  return validateModules(candidates);
}
