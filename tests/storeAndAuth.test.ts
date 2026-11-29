import { describe, expect, it } from 'vitest';
import {
  hashPassword,
  roundUsdt,
  store,
  verifyPassword,
} from '../server/store.ts';

describe('Password hashing & verification', () => {
  it('verifies matching password and rejects wrong password', () => {
    const { hash, salt } = hashPassword('StrongPass!2026');
    expect(verifyPassword('StrongPass!2026', hash, salt)).toBe(true);
    expect(verifyPassword('WrongPass', hash, salt)).toBe(false);
  });
});

describe('Store tokens & USDT escrow math', () => {
  it('creates and resolves session tokens and invalidates on request', () => {
    const testUser = {
      id: 'usr_test_vitest',
      username: 'VitestBee',
      isGuest: false,
      role: 'player' as const,
      status: 'active' as const,
      avatarId: 'bee_ace',
      bio: 'Test',
      platform: 'web' as const,
      xp: 0,
      level: 1,
      coins: 100,
      subscription: 'free' as const,
      cosmeticsOwned: ['frame_honeycomb'],
      equippedFrame: 'frame_honeycomb',
      stats: { matchesPlayed: 0, wins: 0, losses: 0, draws: 0, winStreak: 0, bestStreak: 0 },
      achievements: [],
      lastDailyClaimAt: null,
      createdAt: Date.now(),
      onlineStatus: 'online' as const,
    };
    store.users.set(testUser.id, testUser);
    const token = store.createToken(testUser.id);
    expect(store.getUserByToken(token)?.id).toBe(testUser.id);

    store.invalidateUserSessions(testUser.id);
    expect(store.getUserByToken(token)).toBeNull();
    store.users.delete(testUser.id);
  });

  it('computes USDT prize pool minus clamped platform fee accurately', () => {
    expect(roundUsdt(10.129)).toBe(10.13);
    expect(store.computeWinningPrizeUsdt(20, 10)).toBe(18);
    expect(store.computeWinningPrizeUsdt(20, 99)).toBe(10); // Clamped to max 50%
  });
});
