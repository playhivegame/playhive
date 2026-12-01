import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WALLET_PROMO,
  hashPassword,
  roundUsdt,
  sanitizeWalletPromoUrl,
  store,
  verifyPassword,
} from '../server/store.ts';
import { createRoomOnServer } from '../server/ws.ts';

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

  it('validates wallet promotion navigation URLs and reflects publish/hide state in public config', () => {
    expect(sanitizeWalletPromoUrl('')).toEqual({ ok: true, url: '' });
    expect(sanitizeWalletPromoUrl('https://accounts.binance.com/register?ref=PLAYHIVE')).toEqual({
      ok: true,
      url: 'https://accounts.binance.com/register?ref=PLAYHIVE',
    });
    expect(sanitizeWalletPromoUrl('www.okx.com/join/playhive')).toEqual({
      ok: true,
      url: 'https://www.okx.com/join/playhive',
    });
    expect(sanitizeWalletPromoUrl('javascript:alert(1)').ok).toBe(false);
    expect(sanitizeWalletPromoUrl('data:text/html,<script>alert(1)</script>').ok).toBe(false);

    const prevPromo = store.paymentSettings.walletPromo;
    try {
      store.paymentSettings.walletPromo = {
        published: false,
        title: 'Custom Exchange',
        text: 'Buy USDT easily',
        buttonLabel: 'Go to Exchange',
        buttonUrl: 'https://example.com/buy-usdt',
      };
      const hiddenCfg = store.getPublicPaymentConfig();
      expect(hiddenCfg.walletPromo?.published).toBe(false);
      expect(hiddenCfg.walletPromo?.buttonUrl).toBe('https://example.com/buy-usdt');

      store.paymentSettings.walletPromo.published = true;
      const shownCfg = store.getPublicPaymentConfig();
      expect(shownCfg.walletPromo?.published).toBe(true);
      expect(DEFAULT_WALLET_PROMO.buttonUrl).toMatch(/^https:\/\//);
    } finally {
      store.paymentSettings.walletPromo = prevPromo;
    }
  });

  it('exposes and enforces entryFeeMatchesEnabled and showCryptoWallet while keeping free private rooms working', () => {
    const prevEntryFee = store.paymentSettings.entryFeeMatchesEnabled;
    const prevShowWallet = store.paymentSettings.showCryptoWallet;
    const testUser = {
      id: 'usr_test_toggle_host',
      username: 'ToggleHostBee',
      isGuest: false,
      role: 'player' as const,
      status: 'active' as const,
      avatarId: 'bee_ace',
      bio: 'Test host',
      platform: 'web' as const,
      xp: 0,
      level: 1,
      coins: 100,
      subscription: 'premium' as const,
      cosmeticsOwned: ['frame_honeycomb'],
      equippedFrame: 'frame_honeycomb',
      stats: { matchesPlayed: 0, wins: 0, losses: 0, draws: 0, winStreak: 0, bestStreak: 0 },
      achievements: [],
      lastDailyClaimAt: null,
      createdAt: Date.now(),
      onlineStatus: 'online' as const,
    };
    const prevWallet = store.usdtWallets.get(testUser.id);
    const createdRoomIds: string[] = [];

    store.users.set(testUser.id, testUser);
    const wallet = store.getOrCreateUsdtWallet(testUser.id);
    wallet.balanceUsdt = 50;

    try {
      store.paymentSettings.entryFeeMatchesEnabled = true;
      store.paymentSettings.showCryptoWallet = true;

      expect(store.getPublicPaymentConfig().entryFeeMatchesEnabled).toBe(true);
      expect(store.getPublicPaymentConfig().showCryptoWallet).toBe(true);

      store.paymentSettings.entryFeeMatchesEnabled = false;
      store.paymentSettings.showCryptoWallet = false;

      const cfgOff = store.getPublicPaymentConfig();
      expect(cfgOff.entryFeeMatchesEnabled).toBe(false);
      expect(cfgOff.showCryptoWallet).toBe(false);

      const paidAttempt = createRoomOnServer(testUser.id, 'ludo', false, 2, 'classic', 'solo', {
        entryFeeUsdt: 5,
      });
      expect(paidAttempt.ok).toBe(false);
      expect(paidAttempt.error).toMatch(/turned off/i);

      const freePrivateAttempt = createRoomOnServer(testUser.id, 'ludo', false, 2, 'classic', 'solo', {
        entryFeeUsdt: 0,
      });
      expect(freePrivateAttempt.ok).toBe(true);
      expect(freePrivateAttempt.room?.isPublic).toBe(false);
      expect(freePrivateAttempt.room?.entryFeeUsdt ?? 0).toBe(0);
      if (freePrivateAttempt.room?.id) createdRoomIds.push(freePrivateAttempt.room.id);
    } finally {
      for (const roomId of createdRoomIds) {
        store.rooms.delete(roomId);
      }
      if (prevWallet) {
        store.usdtWallets.set(testUser.id, prevWallet);
      } else {
        store.usdtWallets.delete(testUser.id);
      }
      store.users.delete(testUser.id);
      store.paymentSettings.entryFeeMatchesEnabled = prevEntryFee;
      store.paymentSettings.showCryptoWallet = prevShowWallet;
    }
  });
});
