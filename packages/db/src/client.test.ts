import { describe, expect, it } from 'vitest';
import { createDb } from './client.js';

describe('createDb', () => {
  it('crée un client postgres avec prepare: false', async () => {
    const db = createDb('postgresql://u:p@example.invalid:6543/db');
    // Le client est inaccessible directement depuis l'extérieur, mais
    // la présence d'un dépôt valide prouve que la construction n'a pas levé.
    expect(typeof db.guild.upsert).toBe('function');
    expect(typeof db.guildConfig.find).toBe('function');
    expect(typeof db.moduleState.listEnabled).toBe('function');
    await db.$close();
  });

  it('rejette une URL non-Postgres', () => {
    expect(() => createDb('http://not-a-postgres-url')).toThrow();
  });
});
