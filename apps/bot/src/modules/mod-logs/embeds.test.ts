import { describe, expect, it } from 'vitest';
import {
  buildMessageDeleteEmbed,
  buildMessageUpdateEmbed,
  buildMemberAddEmbed,
  buildMemberRemoveEmbed,
  buildMemberUpdateEmbed,
  buildSanctionEmbed,
  type MessageDeleteInput,
  type MessageUpdateInput,
  type MemberAddInput,
  type MemberRemoveInput,
  type MemberUpdateInput,
} from './embeds.js';
import type { Sanction } from '@cookiebot/shared';

const baseSanction: Sanction = {
  id: 's1',
  guildId: '12345678901234567',
  userId: '12345678901234568',
  moderatorId: '12345678901234569',
  type: 'warn',
  reason: 'spam',
  durationSeconds: null,
  deleteMessageDays: null,
  createdAt: new Date('2026-07-10T12:00:00Z'),
  expiresAt: null,
};

describe('buildMessageDeleteEmbed', () => {
  const input: MessageDeleteInput = {
    authorTag: 'alice',
    authorId: '12345678901234568',
    channelId: '12345678901234570',
    guildId: '12345678901234567',
    length: 42,
    sentAt: new Date('2026-07-10T11:00:00Z'),
  };
  it("a le bon title et la couleur rouge (#ED4245)", () => {
    const embed = buildMessageDeleteEmbed(input);
    expect(embed.data.title).toBe('Message supprimé');
    expect(embed.data.color).toBe(0xed4245);
  });
});

describe('buildMessageUpdateEmbed', () => {
  const input: MessageUpdateInput = {
    authorTag: 'alice',
    authorId: '12345678901234568',
    channelId: '12345678901234570',
    guildId: '12345678901234567',
    messageId: '12345678901234571',
    lengthBefore: 10,
    lengthAfter: 25,
  };
  it("a le bon title et la couleur orange (#FAA61A)", () => {
    const embed = buildMessageUpdateEmbed(input);
    expect(embed.data.title).toBe('Message modifié');
    expect(embed.data.color).toBe(0xfaa61a);
  });
});

describe('buildMemberAddEmbed', () => {
  const input: MemberAddInput = {
    userTag: 'bob',
    userId: '12345678901234572',
    guildId: '12345678901234567',
    accountCreatedAt: new Date('2026-01-01T00:00:00Z'),
  };
  it("a le bon title et la couleur verte (#57F287)", () => {
    const embed = buildMemberAddEmbed(input);
    expect(embed.data.title).toBe('Membre arrivé');
    expect(embed.data.color).toBe(0x57f287);
  });
});

describe('buildMemberRemoveEmbed', () => {
  const input: MemberRemoveInput = {
    userTag: 'bob',
    userId: '12345678901234572',
    guildId: '12345678901234567',
    joinedAt: new Date('2026-06-01T00:00:00Z'),
    topRoles: [{ id: '12345678901234573', name: 'Membre' }],
  };
  it("a le bon title et la couleur grise (#99AAB5)", () => {
    const embed = buildMemberRemoveEmbed(input);
    expect(embed.data.title).toBe('Membre parti');
    expect(embed.data.color).toBe(0x99aab5);
  });
});

describe('buildMemberUpdateEmbed', () => {
  const input: MemberUpdateInput = {
    userTag: 'bob',
    userId: '12345678901234572',
    guildId: '12345678901234567',
    changeKind: 'nickname',
    before: 'BobAncien',
    after: 'BobNouveau',
  };
  it("a le bon title et la couleur jaune (#FEE75C)", () => {
    const embed = buildMemberUpdateEmbed(input);
    expect(embed.data.title).toBe('Membre modifié');
    expect(embed.data.color).toBe(0xfee75c);
  });
});

describe('buildSanctionEmbed (4 variantes)', () => {
  it('warn : title "Sanction : avertissement", jaune', () => {
    const embed = buildSanctionEmbed({
      sanction: baseSanction,
      moderatorTag: 'modo',
    });
    expect(embed.data.title).toBe('Sanction : avertissement');
    expect(embed.data.color).toBe(0xfee75c);
  });

  it('mute : title "Sanction : mute", champ Durée présent', () => {
    const embed = buildSanctionEmbed({
      sanction: { ...baseSanction, type: 'mute', durationSeconds: 3600, expiresAt: new Date('2026-07-10T13:00:00Z') },
      moderatorTag: 'modo',
    });
    expect(embed.data.title).toBe('Sanction : mute');
    expect(embed.data.color).toBe(0xfaa61a);
    expect(embed.data.fields?.some((f) => f.name === 'Durée')).toBe(true);
  });

  it('kick : title "Sanction : expulsion", rouge', () => {
    const embed = buildSanctionEmbed({
      sanction: { ...baseSanction, type: 'kick' },
      moderatorTag: 'modo',
    });
    expect(embed.data.title).toBe('Sanction : expulsion');
    expect(embed.data.color).toBe(0xed4245);
  });

  it('ban : title "Sanction : bannissement", champ Suppression présent', () => {
    const embed = buildSanctionEmbed({
      sanction: { ...baseSanction, type: 'ban', deleteMessageDays: 3 },
      moderatorTag: 'modo',
    });
    expect(embed.data.title).toBe('Sanction : bannissement');
    expect(embed.data.color).toBe(0x992d22);
    expect(embed.data.fields?.some((f) => f.name === 'Suppression')).toBe(true);
  });
});
