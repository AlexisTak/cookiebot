import type { Guild } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { banSpec, kickSpec, warnSpec } from './specs.js';

const USER_ID = '400000000000000000';

function guildWith(overrides: Record<string, unknown>): Guild {
  return overrides as unknown as Guild;
}

describe('specs', () => {
  it('warn.apply ne touche pas à Discord', async () => {
    const kick = vi.fn();
    const banCreate = vi.fn();
    const guild = guildWith({
      members: { fetch: vi.fn().mockResolvedValue({ kick }) },
      bans: { create: banCreate },
    });

    await warnSpec.apply(guild, USER_ID, 'spam', {});

    expect(kick).not.toHaveBeenCalled();
    expect(banCreate).not.toHaveBeenCalled();
    expect(warnSpec.type).toBe('warn');
    expect(warnSpec.requiresPresentMember).toBe(true);
  });

  it('kick.apply appelle member.kick(reason)', async () => {
    const kick = vi.fn().mockResolvedValue(undefined);
    const guild = guildWith({ members: { fetch: vi.fn().mockResolvedValue({ kick }) } });

    await kickSpec.apply(guild, USER_ID, 'raid', {});

    expect(kick).toHaveBeenCalledWith('raid');
    expect(kickSpec.requiresPresentMember).toBe(true);
  });

  it('ban.apply appelle guild.bans.create avec deleteMessageSeconds', async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    const guild = guildWith({ bans: { create } });

    await banSpec.apply(guild, USER_ID, 'scam', { deleteMessageDays: 2 });

    expect(create).toHaveBeenCalledWith(USER_ID, {
      reason: 'scam',
      deleteMessageSeconds: 2 * 86_400,
    });
    // Le hackban est le seul cas où la cible peut être absente du serveur.
    expect(banSpec.requiresPresentMember).toBe(false);
  });

  it('ban.apply sans delete_days ne supprime aucun message', async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    const guild = guildWith({ bans: { create } });

    await banSpec.apply(guild, USER_ID, 'scam', {});

    expect(create).toHaveBeenCalledWith(USER_ID, { reason: 'scam', deleteMessageSeconds: 0 });
  });
});
