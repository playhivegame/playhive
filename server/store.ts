import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AdminAnnouncement,
  AdminTeamMember,
  AdminTeamMemberView,
  AnnouncementPriority,
  AppNotification,
  ChatMessage,
  CmsPage,
  CryptoCurrency,
  FamilyMember,
  FriendRelation,
  GameDefinition,
  GameRoom,
  MatchComment,
  MatchHistoryRecord,
  ModerationReport,
  NotificationAudience,
  NotificationCategory,
  PaymentPlanId,
  PaymentSettings,
  PaymentTransaction,
  PublicPaymentConfig,
  RoomInvitation,
  SiteSeoSettings,
  Tournament,
  TournamentMatch,
  TournamentParticipant,
  TournamentRoundSummary,
  UsdtChainId,
  UsdtChainMeta,
  UsdtTransferRecord,
  UsdtWallet,
  UserNotificationItem,
  UserProfile,
  WalletPromotionConfig,
} from '../src/types/platform.ts';
import {
  getSupabaseSyncDiagnostics,
  isSupabaseConfigured,
  loadStateFromSupabase,
  persistStateToSupabase,
} from './supabaseSync.ts';

export const SESSION_SIGNING_KEY =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, hash?: string, salt?: string): boolean {
  if (!hash || !salt) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const target = Buffer.from(hash, 'hex');
  if (derived.length !== target.length) return false;
  return crypto.timingSafeEqual(derived, target);
}

export const DEFAULT_WALLET_PROMO: WalletPromotionConfig = {
  published: true,
  title: 'Need USDT to Play?',
  text: 'Don’t have USDT yet? Visit our recommended partner exchange or wallet to buy USDT and transfer straight to your Play Hive wallet.',
  buttonLabel: 'Buy USDT on Exchange',
  buttonUrl: 'https://www.binance.com/en/buy-sell-crypto',
};

export function sanitizeWalletPromoUrl(
  raw: unknown
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = String(raw ?? '').trim().slice(0, 500);
  if (!trimmed) return { ok: true, url: '' };
  const hasExplicitScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const candidate = hasExplicitScheme ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, error: 'Promotion navigation link must start with https:// or http://' };
    }
    if (!parsed.hostname || parsed.hostname.length < 3 || !parsed.hostname.includes('.')) {
      return { ok: false, error: 'Please enter a valid exchange or wallet website URL' };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, error: 'Please enter a valid exchange or wallet website URL' };
  }
}

export interface StoredCredentials {
  userId: string;
  username: string;
  email: string;
  phone?: string;
  passwordHash?: string;
  salt?: string;
  googleId?: string;
}

export interface PasswordResetRecord {
  userId: string;
  email: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
}

export interface OAuthStateRecord {
  redirectUri: string;
  origin: string;
  platform: 'web' | 'android' | 'desktop';
  mode: 'login' | 'register';
  flow?: 'popup' | 'redirect';
  expiresAt: number;
}

export interface GoogleExchangeRecord {
  userId: string;
  expiresAt: number;
}

export interface SessionRecord {
  token: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
}

export interface CosmeticItem {
  id: string;
  name: string;
  category: 'frame' | 'title' | 'dice_skin' | 'snake_trail';
  priceCoins: number;
  premiumOnly: boolean;
  previewClass: string;
  description: string;
}

export const COSMETIC_CATALOG: CosmeticItem[] = [
  {
    id: 'frame_honeycomb',
    name: 'Amber Honeycomb Frame',
    category: 'frame',
    priceCoins: 0,
    premiumOnly: false,
    previewClass: 'ring-2 ring-amber-400',
    description: 'Signature Play Hive amber border.',
  },
  {
    id: 'frame_cobalt',
    name: 'Cobalt Surge Frame',
    category: 'frame',
    priceCoins: 150,
    premiumOnly: false,
    previewClass: 'ring-2 ring-sky-400 shadow-sm shadow-sky-500/30',
    description: 'High-contrast electric sky avatar border.',
  },
  {
    id: 'frame_royal_hive',
    name: 'Royal Crown Frame',
    category: 'frame',
    priceCoins: 350,
    premiumOnly: true,
    previewClass: 'ring-2 ring-amber-300 shadow-md shadow-amber-400/40',
    description: 'Exclusive Hive Pro championship frame.',
  },
  {
    id: 'frame_emerald',
    name: 'Emerald Vanguard Frame',
    category: 'frame',
    priceCoins: 200,
    premiumOnly: false,
    previewClass: 'ring-2 ring-emerald-400',
    description: 'Tactical emerald border for arena champions.',
  },
];

export const ACHIEVEMENT_DEFS: Record<string, { title: string; description: string; xpReward: number }> = {
  first_match: { title: 'First Buzz', description: 'Complete your first multiplayer match', xpReward: 50 },
  first_win: { title: 'Hive Victor', description: 'Win your first match in any game', xpReward: 100 },
  streak_3: { title: 'Unstoppable', description: 'Reach a 3-game win streak', xpReward: 200 },
  social_bee: { title: 'Squad Up', description: 'Play or chat inside a multiplayer room', xpReward: 40 },
  tournament_entry: { title: 'Contender', description: 'Register for a Global Tournament', xpReward: 75 },
};

export const PAYMENT_PLANS: {
  id: PaymentPlanId;
  label: string;
  description: string;
  amountUsd: number;
  coinsBonus: number;
  grantsPro: boolean;
}[] = [
  {
    id: 'premium_monthly',
    label: 'Hive Pro Monthly',
    description: '2x daily coins, Royal cosmetics, Pro tournaments + 500 bonus coins.',
    amountUsd: 5.99,
    coinsBonus: 500,
    grantsPro: true,
  },
  {
    id: 'premium_annual',
    label: 'Hive Pro Annual',
    description: 'Full year of Hive Pro perks + 1,500 bonus coins.',
    amountUsd: 49.99,
    coinsBonus: 1500,
    grantsPro: true,
  },
  {
    id: 'coin_pack_500',
    label: '500 Hive Coins Pack',
    description: 'Instant cosmetic & arena coin bundle.',
    amountUsd: 4.99,
    coinsBonus: 500,
    grantsPro: false,
  },
  {
    id: 'coin_pack_1500',
    label: '1,500 Hive Coins Pack',
    description: 'Best-value Hive Coin bundle for cosmetics.',
    amountUsd: 11.99,
    coinsBonus: 1500,
    grantsPro: false,
  },
];

export const CRYPTO_USD_RATES: Record<CryptoCurrency, number> = {
  USDT: 1,
};

export const ADMIN_TREASURY_ID = 'admin_treasury';

export const USDT_SUPPORTED_CHAINS: UsdtChainMeta[] = [
  {
    id: 'TRC20',
    name: 'Tron (TRC20)',
    networkLabel: 'TRON TRC20',
    addressHint: 'Starts with T (34 chars)',
    confirmTime: '~15 sec',
  },
  {
    id: 'ERC20',
    name: 'Ethereum (ERC20)',
    networkLabel: 'Ethereum ERC20',
    addressHint: 'Starts with 0x (42 hex chars)',
    confirmTime: '~12 sec',
  },
  {
    id: 'BEP20',
    name: 'BNB Smart Chain (BEP20)',
    networkLabel: 'BSC BEP20',
    addressHint: 'Starts with 0x (42 hex chars)',
    confirmTime: '~3 sec',
  },
  {
    id: 'POLYGON',
    name: 'Polygon (POS)',
    networkLabel: 'Polygon POS',
    addressHint: 'Starts with 0x (42 hex chars)',
    confirmTime: '~2 sec',
  },
  {
    id: 'ARBITRUM',
    name: 'Arbitrum One',
    networkLabel: 'Arbitrum One',
    addressHint: 'Starts with 0x (42 hex chars)',
    confirmTime: '~1 sec',
  },
  {
    id: 'SOL',
    name: 'Solana (SPL)',
    networkLabel: 'Solana SPL',
    addressHint: 'Base58 address (44 chars)',
    confirmTime: '~1 sec',
  },
  {
    id: 'TON',
    name: 'TON Network',
    networkLabel: 'TON Jetton',
    addressHint: 'Starts with UQ (48 chars)',
    confirmTime: '~5 sec',
  },
];

export function getChainMeta(chain: UsdtChainId): UsdtChainMeta {
  return USDT_SUPPORTED_CHAINS.find((c) => c.id === chain) || USDT_SUPPORTED_CHAINS[0];
}

export function roundUsdt(val: number): number {
  return Math.round(val * 100) / 100;
}

const BASE58_ALPHA = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const TON_ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';

export function generateUsdtAddress(ownerId: string, chain: UsdtChainId): string {
  const digest = crypto.createHash('sha256').update(`playhive_usdt:${ownerId}:${chain}`).digest();
  if (chain === 'TRC20') {
    let out = 'T';
    for (let i = 0; i < 33; i++) {
      const b = digest[i % digest.length] ^ (i * 17);
      out += BASE58_ALPHA[b % BASE58_ALPHA.length];
    }
    return out;
  }
  if (chain === 'SOL') {
    let out = '';
    for (let i = 0; i < 44; i++) {
      const b = digest[i % digest.length] ^ ((i * 29) & 0xff);
      out += BASE58_ALPHA[b % BASE58_ALPHA.length];
    }
    return out;
  }
  if (chain === 'TON') {
    let out = 'UQ';
    for (let i = 0; i < 46; i++) {
      const b = digest[i % digest.length] ^ ((i * 31) & 0xff);
      out += TON_ALPHA[b % TON_ALPHA.length];
    }
    return out;
  }
  // EVM chains: ERC20, BEP20, POLYGON, ARBITRUM
  const digest2 = crypto.createHash('sha256').update(digest).digest('hex');
  return `0x${digest2.slice(0, 40)}`;
}

export function buildAllChainAddresses(ownerId: string): Record<UsdtChainId, string> {
  return {
    TRC20: generateUsdtAddress(ownerId, 'TRC20'),
    ERC20: generateUsdtAddress(ownerId, 'ERC20'),
    BEP20: generateUsdtAddress(ownerId, 'BEP20'),
    POLYGON: generateUsdtAddress(ownerId, 'POLYGON'),
    ARBITRUM: generateUsdtAddress(ownerId, 'ARBITRUM'),
    SOL: generateUsdtAddress(ownerId, 'SOL'),
    TON: generateUsdtAddress(ownerId, 'TON'),
  };
}

class PlatformStore {
  users = new Map<string, UserProfile>();
  credentials = new Map<string, StoredCredentials>(); // key: email lowercase
  sessions = new Map<string, SessionRecord>(); // key: token
  passwordResets = new Map<string, PasswordResetRecord>(); // key: email lowercase
  oauthStates = new Map<string, OAuthStateRecord>(); // key: random state nonce
  googleExchangeCodes = new Map<string, GoogleExchangeRecord>(); // key: one-time code
  games = new Map<string, GameDefinition>();
  rooms = new Map<string, GameRoom>();
  roomComments = new Map<string, MatchComment[]>();
  invitations: RoomInvitation[] = [];
  friends: FriendRelation[] = [];
  familyMembers: FamilyMember[] = [];
  chatMessages: ChatMessage[] = [];
  matchHistory: MatchHistoryRecord[] = [];
  tournaments = new Map<string, Tournament>();
  cmsPages = new Map<string, CmsPage>();
  reports: ModerationReport[] = [];
  transactions: PaymentTransaction[] = [];
  usdtWallets = new Map<string, UsdtWallet>(); // key: userId or ADMIN_TREASURY_ID
  usdtTransfers: UsdtTransferRecord[] = [];
  walletCredentials = new Map<string, { hash: string; salt: string }>(); // key: userId or ADMIN_TREASURY_ID (server-only)
  notifications: AppNotification[] = [];
  announcements: AdminAnnouncement[] = [];
  adminTeam = new Map<string, AdminTeamMember>();

  adminClaimHash: { hash: string; salt: string } | null = null;
  adminAccount: { userId: string; adminId: string; passwordHash: string; salt: string } | null = null;

  googleAuthConfig: {
    enabled: boolean;
    clientId: string;
    clientSecret: string;
    allowSignup: boolean;
  } = {
    enabled: Boolean(
      (process.env.GOOGLE_CLIENT_ID || '').trim() &&
        (process.env.GOOGLE_CLIENT_SECRET || '').trim()
    ),
    clientId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
    clientSecret: (process.env.GOOGLE_CLIENT_SECRET || '').trim(),
    allowSignup: true,
  };

  seoSettings: SiteSeoSettings = {
    siteName: 'Play Hive',
    siteTagline: 'Cross-Platform Multiplayer Arcade',
    metaTitle: 'Play Hive — Cross-Platform Multiplayer Arcade',
    metaDescription:
      'Play real-time 2D multiplayer Tic Tac Toe, Ludo, and Snake Arena across Android, desktop, and web with unified rooms and global tournaments.',
    canonicalUrl: process.env.APP_URL || 'https://playhive.vercel.app',
    googleSearchConsoleCode: '',
    domainVerificationMeta: '',
    metaPixelId: '',
    googleAnalyticsId: '',
    maintenanceMode: false,
    allowRegistration: true,
    allowGuestPlay: true,
    roomExpirationMinutes: 30,
    reconnectGraceSeconds: 30,
  };

  private initialChainAddresses = buildAllChainAddresses(ADMIN_TREASURY_ID);

  paymentSettings: PaymentSettings = {
    showPaymentMethods: true,
    showCryptoWallet: true,
    entryFeeMatchesEnabled: true,
    cryptoEnabled: true,
    standardEnabled: true,
    autoApproveCrypto: false,
    autoValidateWalletPurchase: true,
    privateMatchFeePct: 10,
    matchWinnerPct: 90,
    adminTeamMatchWinnerPct: 90,
    tournamentWinnerPct: 90,
    tournamentAdminTeamWinnerPct: 90,
    activeChain: 'TRC20',
    chainAddresses: { ...this.initialChainAddresses },
    cryptoInstructions:
      'Use your Play Hive USDT Wallet for instant auto-verified checkout, or send USDT on the platform active chain and submit your TxHash.',
    wallets: [
      {
        currency: 'USDT',
        network: getChainMeta('TRC20').networkLabel,
        address: this.initialChainAddresses.TRC20,
        enabled: true,
      },
    ],
    walletPromo: { ...DEFAULT_WALLET_PROMO },
  };

  private stateFilePath = path.resolve(process.cwd(), '.data', 'playhive-state.json');
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.seedInitialCatalog();
    this.seedInitialTournaments();
    this.seedInitialCms();
    this.seedInitialCommunityData();
    this.loadFromDisk();
    this.getAdminTreasuryWallet();
  }

  async initPersistence(): Promise<void> {
    if (!isSupabaseConfigured()) {
      console.log('Play Hive persistence: local JSON fallback (.data/playhive-state.json)');
      return;
    }
    try {
      const res = await loadStateFromSupabase(this);
      console.log(
        res.seededInitial
          ? 'Play Hive persistence: initialized Supabase PostgreSQL with default catalog & treasury.'
          : 'Play Hive persistence: hydrated state from Supabase PostgreSQL.'
      );
    } catch (err) {
      console.warn('Supabase hydration warning (using local fallback until next sync):', err);
    }
  }

  getPersistenceInfo() {
    return {
      backend: isSupabaseConfigured() ? ('supabase' as const) : ('local-json' as const),
      supabase: getSupabaseSyncDiagnostics(),
    };
  }

  private loadFromDisk() {
    try {
      if (!fs.existsSync(this.stateFilePath)) return;
      const raw = fs.readFileSync(this.stateFilePath, 'utf8');
      if (!raw.trim()) return;
      const data = JSON.parse(raw) as Record<string, unknown>;
      const now = Date.now();

      if (Array.isArray(data.users)) {
        this.users = new Map(data.users as [string, UserProfile][]);
      }
      if (Array.isArray(data.credentials)) {
        this.credentials = new Map(data.credentials as [string, StoredCredentials][]);
      }
      if (Array.isArray(data.sessions)) {
        this.sessions = new Map(
          (data.sessions as [string, SessionRecord][]).filter(([, s]) => s && s.expiresAt > now)
        );
      }
      if (data.adminClaimHash && typeof data.adminClaimHash === 'object') {
        this.adminClaimHash = data.adminClaimHash as { hash: string; salt: string };
      }
      if (data.adminAccount && typeof data.adminAccount === 'object') {
        this.adminAccount = data.adminAccount as {
          userId: string;
          adminId: string;
          passwordHash: string;
          salt: string;
        };
      }
      if (data.googleAuthConfig && typeof data.googleAuthConfig === 'object') {
        this.googleAuthConfig = {
          ...this.googleAuthConfig,
          ...(data.googleAuthConfig as typeof this.googleAuthConfig),
        };
      }
      if (data.seoSettings && typeof data.seoSettings === 'object') {
        this.seoSettings = {
          ...this.seoSettings,
          ...(data.seoSettings as SiteSeoSettings),
        };
      }
      if (data.paymentSettings && typeof data.paymentSettings === 'object') {
        this.paymentSettings = {
          ...this.paymentSettings,
          ...(data.paymentSettings as PaymentSettings),
        };
      }
      if (Array.isArray(data.cmsPages) && data.cmsPages.length > 0) {
        this.cmsPages = new Map(data.cmsPages as [string, CmsPage][]);
      }
      if (Array.isArray(data.games) && data.games.length > 0) {
        this.games = new Map(data.games as [string, GameDefinition][]);
      }
      if (Array.isArray(data.tournaments) && data.tournaments.length > 0) {
        this.tournaments = new Map(data.tournaments as [string, Tournament][]);
      }
      if (Array.isArray(data.usdtWallets)) {
        this.usdtWallets = new Map(data.usdtWallets as [string, UsdtWallet][]);
      }
      if (Array.isArray(data.walletCredentials)) {
        this.walletCredentials = new Map(
          data.walletCredentials as [string, { hash: string; salt: string }][]
        );
      }
      if (Array.isArray(data.usdtTransfers)) {
        this.usdtTransfers = data.usdtTransfers as UsdtTransferRecord[];
      }
      if (Array.isArray(data.transactions)) {
        this.transactions = data.transactions as PaymentTransaction[];
      }
      if (Array.isArray(data.friends)) {
        this.friends = data.friends as FriendRelation[];
      }
      if (Array.isArray(data.familyMembers)) {
        this.familyMembers = data.familyMembers as FamilyMember[];
      }
      if (Array.isArray(data.notifications)) {
        this.notifications = data.notifications as AppNotification[];
      }
      if (Array.isArray(data.announcements)) {
        this.announcements = data.announcements as AdminAnnouncement[];
      }
      if (Array.isArray(data.adminTeam)) {
        this.adminTeam = new Map(data.adminTeam as [string, AdminTeamMember][]);
      }
      if (Array.isArray(data.matchHistory)) {
        this.matchHistory = data.matchHistory as MatchHistoryRecord[];
      }
      if (Array.isArray(data.reports)) {
        this.reports = data.reports as ModerationReport[];
      }
      if (Array.isArray(data.chatMessages) && data.chatMessages.length > 0) {
        this.chatMessages = data.chatMessages as ChatMessage[];
      }
    } catch (err) {
      console.warn('Could not load persisted Play Hive state, starting with defaults:', err);
    }
  }

  saveNow() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    try {
      const dir = path.dirname(this.stateFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const now = Date.now();
      const validSessions = Array.from(this.sessions.entries()).filter(
        ([, s]) => s && s.expiresAt > now
      );
      const payload = {
        users: Array.from(this.users.entries()),
        credentials: Array.from(this.credentials.entries()),
        sessions: validSessions,
        adminClaimHash: this.adminClaimHash,
        adminAccount: this.adminAccount,
        googleAuthConfig: this.googleAuthConfig,
        seoSettings: this.seoSettings,
        paymentSettings: this.paymentSettings,
        cmsPages: Array.from(this.cmsPages.entries()),
        games: Array.from(this.games.entries()),
        tournaments: Array.from(this.tournaments.entries()),
        usdtWallets: Array.from(this.usdtWallets.entries()),
        walletCredentials: Array.from(this.walletCredentials.entries()),
        usdtTransfers: this.usdtTransfers.slice(0, 500),
        transactions: this.transactions.slice(0, 500),
        friends: this.friends,
        familyMembers: this.familyMembers,
        notifications: this.notifications.slice(0, 500),
        announcements: this.announcements,
        adminTeam: Array.from(this.adminTeam.entries()),
        matchHistory: this.matchHistory.slice(0, 500),
        reports: this.reports.slice(0, 500),
        chatMessages: this.chatMessages.slice(-200),
      };
      const tmpPath = `${this.stateFilePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmpPath, this.stateFilePath);
    } catch (err) {
      if (!isSupabaseConfigured()) {
        console.warn('Could not persist Play Hive state to disk:', err);
      }
    }
    if (isSupabaseConfigured()) {
      void persistStateToSupabase(this);
    }
  }

  async flushPersistence(): Promise<void> {
    this.saveNow();
    if (isSupabaseConfigured()) {
      await persistStateToSupabase(this);
    }
  }

  scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow();
    }, 300);
  }

  private seedInitialCatalog() {
    const initialGames: GameDefinition[] = [
      {
        id: 'tictactoe',
        slug: 'tictactoe',
        title: 'Tic Tac Toe',
        tagline: 'Tactical 2-player honeycomb duel',
        description:
          'Classic 3x3 and 4x4 grid showdown with server-verified turns, instant rematch loops, and optional Hive Bot sparring.',
        category: 'Strategy',
        minPlayers: 2,
        maxPlayers: 2,
        coverImage: '/src/assets/images/game_cover_tictactoe_1795810900508.jpg',
        published: true,
        featured: true,
        sourceType: 'builtin',
        supportsSpectators: true,
        supportsBots: true,
        stats: { activeRooms: 0, totalMatches: 142 },
      },
      {
        id: 'ludo',
        slug: 'ludo',
        title: 'Ludo',
        tagline: '2 to 4 player tabletop race & capture',
        description:
          'Full 15x15 cross-track Ludo with safe star tiles, opponent pawn captures, bonus rolls on sixes, and cross-platform touch controls.',
        category: 'Board',
        minPlayers: 2,
        maxPlayers: 4,
        coverImage: '/src/assets/images/game_cover_ludo_1795810900840.jpg',
        published: true,
        featured: true,
        sourceType: 'builtin',
        supportsSpectators: true,
        supportsBots: true,
        stats: { activeRooms: 0, totalMatches: 98 },
      },
      {
        id: 'snake-arena',
        slug: 'snake-arena',
        title: 'Snake Arena',
        tagline: 'Real-time 2D multiplayer survival arena',
        description:
          'Slither across a 28x20 tactical grid, collect nectar and golden orbs, outmaneuver rival snakes, and survive to claim the crown.',
        category: 'Arcade',
        minPlayers: 2,
        maxPlayers: 4,
        coverImage: '/src/assets/images/game_cover_snake_arena_1795810901576.jpg',
        published: true,
        featured: true,
        sourceType: 'builtin',
        supportsSpectators: true,
        supportsBots: true,
        stats: { activeRooms: 0, totalMatches: 215 },
      },
    ];

    for (const g of initialGames) {
      this.games.set(g.id, g);
    }
  }

  private seedInitialTournaments() {
    const now = Date.now();
    const defaultTerms =
      '1. All participants must compete fairly using a single Play Hive account without automated scripts or bots. 2. Registrations require administrator approval before bracket placement. 3. Disconnections exceeding the 30-second grace period may forfeit the active round. 4. Prize Hive Coins and XP are awarded upon official bracket completion.';
    const t1: Tournament = {
      id: 'tour_hive_open',
      title: 'Hive Autumn Snake Cup',
      gameId: 'snake-arena',
      gameTitle: 'Snake Arena',
      description: 'Open 16-player single-elimination survival bracket with Hive Coin & XP prize pool.',
      termsAndConditions: defaultTerms,
      visibility: 'global',
      status: 'REGISTRATION',
      maxParticipants: 16,
      playersPerMatch: 2,
      totalRounds: 4,
      currentRound: 0,
      prizeCoins: 1500,
      prizeXp: 1000,
      entryType: 'free',
      startsAt: now + 1000 * 60 * 60 * 24,
      participants: [],
      matches: [],
      championId: null,
    };
    const t2: Tournament = {
      id: 'tour_ludo_masters',
      title: 'Royal Ludo Masters (4-Player Pods)',
      gameId: 'ludo',
      gameTitle: 'Ludo',
      description: 'Competitive 4-player tabletop Ludo championship where 1 winner advances from every match.',
      termsAndConditions: defaultTerms,
      visibility: 'global',
      status: 'REGISTRATION',
      maxParticipants: 64,
      playersPerMatch: 4,
      totalRounds: 3,
      currentRound: 0,
      prizeCoins: 2500,
      prizeXp: 1500,
      entryType: 'free',
      startsAt: now + 1000 * 60 * 60 * 48,
      participants: [],
      matches: [],
      championId: null,
    };
    this.tournaments.set(t1.id, t1);
    this.tournaments.set(t2.id, t2);
  }

  private seedInitialCms() {
    const now = Date.now();
    const homePage: CmsPage = {
      id: 'page_home',
      slug: 'home',
      title: 'Platform Highlights',
      metaTitle: 'Play Hive — Cross-Platform Multiplayer Arcade',
      metaDescription: 'Play Tic Tac Toe, Ludo, and Snake Arena with friends across Web, Android, and Desktop.',
      published: true,
      updatedAt: now,
      sections: [
        {
          id: 'sec_hero_promo',
          type: 'announcement',
          heading: 'Season 1 Cross-Platform Open Cup',
          subheading: 'Live Across Browser, Android & Desktop',
          body: 'Create a private room code in seconds, invite friends, or queue into Quick Match across Tic Tac Toe, Ludo, and Snake Arena.',
          ctaLabel: 'Browse Tournaments',
          ctaTarget: 'tournaments',
          order: 1,
          visible: true,
        },
        {
          id: 'sec_fair_play',
          type: 'features',
          heading: 'Server-Authoritative Rooms & Anti-Cheat',
          subheading: 'Unified Room Lifecycle',
          body: 'Every game runs through Play Hive’s unified room manager with 30-second reconnection grace periods, automatic host migration, live spectator seats, and server-side rule validation.',
          order: 2,
          visible: true,
        },
      ],
    };

    const rulesPage: CmsPage = {
      id: 'page_rules',
      slug: 'fair-play',
      title: 'Fair Play & Platform Guide',
      metaTitle: 'Fair Play & Rules — Play Hive',
      metaDescription: 'Community guidelines, anti-cheat rules, and cross-platform controls for Play Hive.',
      published: true,
      updatedAt: now,
      sections: [
        {
          id: 'sec_rules_1',
          type: 'faq',
          heading: 'How Reconnection & Host Migration Work',
          subheading: 'Seamless Recovery',
          body: 'If your mobile or desktop connection drops mid-match, your seat stays reserved for 30 seconds. If the room host leaves, ownership automatically transfers to the next connected player.',
          order: 1,
          visible: true,
        },
      ],
    };

    this.cmsPages.set(homePage.id, homePage);
    this.cmsPages.set(rulesPage.id, rulesPage);
  }

  private seedInitialCommunityData() {
    const now = Date.now();
    this.chatMessages.push({
      id: 'msg_welcome',
      channel: 'global',
      senderId: 'system',
      senderName: 'Play Hive Host',
      senderRole: 'admin',
      text: 'Welcome to Play Hive! Pick a game, create a public or private room, or challenge friends.',
      timestamp: now - 60000,
    });
  }

  hasEnvAdminPasscode(): boolean {
    return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
  }

  getEnvAdminId(): string {
    return (process.env.ADMIN_ID || 'admin').trim().toLowerCase();
  }

  isAdminClaimed(): boolean {
    return this.hasEnvAdminPasscode() || this.adminClaimHash !== null || this.adminAccount !== null;
  }

  findCredentialsByIdentifier(identifier: string): StoredCredentials | null {
    const norm = identifier.trim().toLowerCase();
    if (!norm) return null;
    const byEmail = this.credentials.get(norm);
    if (byEmail) return byEmail;
    for (const c of this.credentials.values()) {
      if (c.username.toLowerCase() === norm || c.userId.toLowerCase() === norm) {
        return c;
      }
    }
    return null;
  }

  createToken(userId: string): string {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    this.sessions.set(token, {
      token,
      userId,
      createdAt: now,
      expiresAt: now + 1000 * 60 * 60 * 24 * 7,
    });
    this.scheduleSave();
    return token;
  }

  getUserByToken(token: string | undefined | null): UserProfile | null {
    if (!token) return null;
    const sess = this.sessions.get(token);
    if (!sess) return null;
    if (Date.now() > sess.expiresAt) {
      this.sessions.delete(token);
      this.scheduleSave();
      return null;
    }
    return this.users.get(sess.userId) || null;
  }

  invalidateUserSessions(userId: string) {
    for (const [token, sess] of this.sessions.entries()) {
      if (sess.userId === userId) {
        this.sessions.delete(token);
      }
    }
    this.scheduleSave();
  }

  getEffectiveGoogleAuth(): {
    enabled: boolean;
    clientId: string;
    clientSecret: string;
    allowSignup: boolean;
    configured: boolean;
    envOverride: boolean;
  } {
    const envClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
    const envClientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
    const clientId = this.googleAuthConfig.clientId || envClientId;
    const clientSecret = this.googleAuthConfig.clientSecret || envClientSecret;
    const configured = Boolean(clientId && clientSecret);
    return {
      enabled: this.googleAuthConfig.enabled,
      clientId,
      clientSecret,
      allowSignup: this.googleAuthConfig.allowSignup,
      configured,
      envOverride: Boolean(envClientId && envClientSecret),
    };
  }

  getGoogleAuthAdminView() {
    const eff = this.getEffectiveGoogleAuth();
    const sec = eff.clientSecret;
    const masked =
      sec.length > 8
        ? `${sec.slice(0, 4)}••••••${sec.slice(-4)}`
        : sec.length > 0
        ? '••••••••'
        : '';
    return {
      enabled: eff.enabled,
      clientId: eff.clientId,
      hasClientSecret: Boolean(sec),
      maskedClientSecret: masked,
      allowSignup: eff.allowSignup,
      envOverride: eff.envOverride,
    };
  }

  hasWalletPassword(ownerId: string): boolean {
    return this.walletCredentials.has(ownerId);
  }

  setWalletPassword(ownerId: string, newPassword: string) {
    this.walletCredentials.set(ownerId, hashPassword(newPassword));
    const w = this.usdtWallets.get(ownerId);
    if (w) {
      w.hasWalletPassword = true;
      w.updatedAt = Date.now();
    }
  }

  verifyWalletPassword(ownerId: string, candidate: string): boolean {
    const cred = this.walletCredentials.get(ownerId);
    if (!cred || !candidate) return false;
    return verifyPassword(candidate, cred.hash, cred.salt);
  }

  getAdminTreasuryWallet(): UsdtWallet {
    const chain = this.paymentSettings.activeChain;
    const meta = getChainMeta(chain);
    let w = this.usdtWallets.get(ADMIN_TREASURY_ID);
    if (!w) {
      const chainAddresses = { ...this.paymentSettings.chainAddresses };
      w = {
        ownerId: ADMIN_TREASURY_ID,
        ownerUsername: 'Play Hive Admin Treasury',
        currency: 'USDT',
        activeChain: chain,
        networkLabel: meta.networkLabel,
        address: chainAddresses[chain],
        chainAddresses,
        balanceUsdt: 1000,
        totalReceivedUsdt: 1000,
        totalSentUsdt: 0,
        hasWalletPassword: this.hasWalletPassword(ADMIN_TREASURY_ID),
        updatedAt: Date.now(),
      };
      this.usdtWallets.set(ADMIN_TREASURY_ID, w);
    } else {
      w.chainAddresses = { ...w.chainAddresses, ...this.paymentSettings.chainAddresses };
      w.activeChain = chain;
      w.networkLabel = meta.networkLabel;
      w.address = w.chainAddresses[chain];
      w.hasWalletPassword = this.hasWalletPassword(ADMIN_TREASURY_ID);
    }
    return w;
  }

  getOrCreateUsdtWallet(userId: string): UsdtWallet {
    if (userId === ADMIN_TREASURY_ID) {
      return this.getAdminTreasuryWallet();
    }
    const user = this.users.get(userId);
    if (user?.role === 'admin') {
      return this.getAdminTreasuryWallet();
    }
    const chain = this.paymentSettings.activeChain;
    const meta = getChainMeta(chain);
    let w = this.usdtWallets.get(userId);
    if (!w) {
      const chainAddresses = buildAllChainAddresses(userId);
      w = {
        ownerId: userId,
        ownerUsername: user?.username || userId,
        currency: 'USDT',
        activeChain: chain,
        networkLabel: meta.networkLabel,
        address: chainAddresses[chain],
        chainAddresses,
        balanceUsdt: 0,
        totalReceivedUsdt: 0,
        totalSentUsdt: 0,
        hasWalletPassword: this.hasWalletPassword(userId),
        updatedAt: Date.now(),
      };
      this.usdtWallets.set(userId, w);
    } else {
      if (user) w.ownerUsername = user.username;
      w.activeChain = chain;
      w.networkLabel = meta.networkLabel;
      w.address = w.chainAddresses[chain];
      w.hasWalletPassword = this.hasWalletPassword(userId);
    }
    return w;
  }

  applyChainToAllWallets(chain: UsdtChainId) {
    this.paymentSettings.activeChain = chain;
    const meta = getChainMeta(chain);
    const treasuryAddr =
      this.paymentSettings.chainAddresses[chain] || generateUsdtAddress(ADMIN_TREASURY_ID, chain);
    this.paymentSettings.chainAddresses[chain] = treasuryAddr;
    this.paymentSettings.wallets = [
      {
        currency: 'USDT',
        network: meta.networkLabel,
        address: treasuryAddr,
        enabled: true,
      },
    ];
    for (const w of this.usdtWallets.values()) {
      w.activeChain = chain;
      w.networkLabel = meta.networkLabel;
      if (w.ownerId === ADMIN_TREASURY_ID) {
        w.chainAddresses = { ...this.paymentSettings.chainAddresses };
      }
      w.address = w.chainAddresses[chain];
      w.updatedAt = Date.now();
    }
  }

  findUsdtWalletByIdentifier(identifier: string): UsdtWallet | null {
    const norm = identifier.trim().toLowerCase();
    if (!norm) return null;
    if (norm === 'admin' || norm === 'admin_treasury' || norm === 'treasury') {
      return this.getAdminTreasuryWallet();
    }
    const treasury = this.getAdminTreasuryWallet();
    if (
      treasury.address.toLowerCase() === norm ||
      Object.values(treasury.chainAddresses).some((addr) => addr.toLowerCase() === norm)
    ) {
      return treasury;
    }
    // Ensure all registered non-admin users have wallets materialized so address/username lookup works anytime
    for (const u of this.users.values()) {
      if (u.role === 'admin' || u.status !== 'active') continue;
      const w = this.getOrCreateUsdtWallet(u.id);
      if (
        u.id.toLowerCase() === norm ||
        u.username.toLowerCase() === norm ||
        (u.email && u.email.toLowerCase() === norm) ||
        w.address.toLowerCase() === norm ||
        Object.values(w.chainAddresses).some((addr) => addr.toLowerCase() === norm)
      ) {
        return w;
      }
    }
    return null;
  }

  getPublicPaymentConfig(): PublicPaymentConfig {
    const activeChain = this.paymentSettings.activeChain;
    const meta = getChainMeta(activeChain);
    const activeAddr =
      this.paymentSettings.chainAddresses[activeChain] ||
      generateUsdtAddress(ADMIN_TREASURY_ID, activeChain);
    const usdtOnlyWallet = {
      currency: 'USDT' as const,
      network: meta.networkLabel,
      address: activeAddr,
      enabled: true,
    };
    return {
      showPaymentMethods: this.paymentSettings.showPaymentMethods,
      showCryptoWallet: this.paymentSettings.showCryptoWallet !== false,
      entryFeeMatchesEnabled: this.paymentSettings.entryFeeMatchesEnabled !== false,
      cryptoEnabled: this.paymentSettings.showPaymentMethods && this.paymentSettings.cryptoEnabled,
      standardEnabled: this.paymentSettings.showPaymentMethods && this.paymentSettings.standardEnabled,
      autoValidateWalletPurchase: this.paymentSettings.autoValidateWalletPurchase,
      privateMatchFeePct: this.paymentSettings.privateMatchFeePct,
      matchWinnerPct:
        this.paymentSettings.matchWinnerPct ??
        Math.max(0, Math.min(100, roundUsdt(100 - (this.paymentSettings.privateMatchFeePct ?? 10)))),
      adminTeamMatchWinnerPct: this.paymentSettings.adminTeamMatchWinnerPct ?? 90,
      tournamentWinnerPct: this.paymentSettings.tournamentWinnerPct ?? 90,
      tournamentAdminTeamWinnerPct: this.paymentSettings.tournamentAdminTeamWinnerPct ?? 90,
      activeChain,
      activeChainName: meta.name,
      activeChainAddress: activeAddr,
      supportedChains: USDT_SUPPORTED_CHAINS,
      cryptoInstructions: this.paymentSettings.cryptoInstructions,
      wallets:
        this.paymentSettings.showPaymentMethods && this.paymentSettings.cryptoEnabled
          ? [usdtOnlyWallet]
          : [],
      walletPromo: this.paymentSettings.walletPromo
        ? { ...this.paymentSettings.walletPromo }
        : { ...DEFAULT_WALLET_PROMO },
      plans: PAYMENT_PLANS,
    };
  }

  computeWinningPrizeUsdt(poolUsdt: number, feePct: number): number {
    const clampedFee = Math.max(0, Math.min(50, Number(feePct) || 0));
    return roundUsdt(poolUsdt * (1 - clampedFee / 100));
  }

  computeWinnerShareAmount(poolUsdt: number, winnerSharePct: number): number {
    const clampedPct = Math.max(0, Math.min(100, Number(winnerSharePct) || 0));
    return roundUsdt(poolUsdt * (clampedPct / 100));
  }

  chargeMatchEntryFee(
    room: GameRoom,
    userId: string
  ): { ok: boolean; error?: string; transfer?: UsdtTransferRecord } {
    const feeUsdt = roundUsdt(Number(room.entryFeeUsdt || 0));
    if (feeUsdt <= 0) return { ok: true };

    if (!Array.isArray(room.paidEntryUserIds)) room.paidEntryUserIds = [];
    if (room.paidEntryUserIds.includes(userId)) {
      return { ok: true };
    }

    const user = this.users.get(userId);
    if (!user || user.status !== 'active') {
      return { ok: false, error: 'Active player account required' };
    }
    if (user.isGuest || (user.subscription !== 'premium' && user.role !== 'admin')) {
      return { ok: false, error: 'Hive Pro membership is required to enter paid private matches.' };
    }

    const playerWallet = this.getOrCreateUsdtWallet(userId);
    const adminWallet = this.getAdminTreasuryWallet();
    if (playerWallet.ownerId !== adminWallet.ownerId && playerWallet.balanceUsdt < feeUsdt) {
      return {
        ok: false,
        error: `Insufficient USDT balance. Entry requires ${feeUsdt.toFixed(2)} USDT (Available: ${playerWallet.balanceUsdt.toFixed(2)} USDT).`,
      };
    }

    const activeChain = this.paymentSettings.activeChain;
    const meta = getChainMeta(activeChain);
    const now = Date.now();

    if (playerWallet.ownerId !== adminWallet.ownerId) {
      playerWallet.balanceUsdt = roundUsdt(playerWallet.balanceUsdt - feeUsdt);
      playerWallet.totalSentUsdt = roundUsdt(playerWallet.totalSentUsdt + feeUsdt);
      playerWallet.updatedAt = now;

      adminWallet.balanceUsdt = roundUsdt(adminWallet.balanceUsdt + feeUsdt);
      adminWallet.totalReceivedUsdt = roundUsdt(adminWallet.totalReceivedUsdt + feeUsdt);
      adminWallet.updatedAt = now;
    }

    const transfer: UsdtTransferRecord = {
      id: `utx_${crypto.randomBytes(6).toString('hex')}`,
      type: 'match_entry',
      chain: activeChain,
      networkLabel: meta.networkLabel,
      currency: 'USDT',
      amountUsdt: feeUsdt,
      fromOwnerId: playerWallet.ownerId,
      fromUsername: playerWallet.ownerUsername,
      fromAddress: playerWallet.address,
      toOwnerId: adminWallet.ownerId,
      toUsername: adminWallet.ownerUsername,
      toAddress: adminWallet.address,
      txHash: `usdt_entry_${room.code.toLowerCase()}_${crypto.randomBytes(8).toString('hex')}`,
      note: `Escrow entry fee for ${room.gameTitle} Private Room ${room.code}`,
      status: 'completed',
      createdAt: now,
      reviewedBy: 'match_escrow',
      reviewedAt: now,
    };
    this.usdtTransfers.unshift(transfer);
    if (this.usdtTransfers.length > 500) this.usdtTransfers.length = 500;

    room.paidEntryUserIds.push(userId);
    room.escrowPoolUsdt = roundUsdt((room.escrowPoolUsdt || 0) + feeUsdt);
    const pct = room.platformFeePct ?? this.paymentSettings.privateMatchFeePct;
    room.winningPrizeUsdt = this.computeWinningPrizeUsdt(room.escrowPoolUsdt, pct);

    return { ok: true, transfer };
  }

  refundSingleMatchEntry(
    room: GameRoom,
    userId: string,
    reason = 'Left paid private room before match started'
  ): { refunded: boolean; amountUsdt: number; transfer?: UsdtTransferRecord } {
    const feeUsdt = roundUsdt(Number(room.entryFeeUsdt || 0));
    if (feeUsdt <= 0 || room.escrowSettled || !room.paidEntryUserIds?.includes(userId)) {
      return { refunded: false, amountUsdt: 0 };
    }

    room.paidEntryUserIds = room.paidEntryUserIds.filter((id) => id !== userId);
    room.escrowPoolUsdt = Math.max(0, roundUsdt((room.escrowPoolUsdt || 0) - feeUsdt));
    const pct = room.platformFeePct ?? this.paymentSettings.privateMatchFeePct;
    room.winningPrizeUsdt = this.computeWinningPrizeUsdt(room.escrowPoolUsdt, pct);

    const playerWallet = this.getOrCreateUsdtWallet(userId);
    const adminWallet = this.getAdminTreasuryWallet();
    const activeChain = this.paymentSettings.activeChain;
    const meta = getChainMeta(activeChain);
    const now = Date.now();

    if (playerWallet.ownerId !== adminWallet.ownerId) {
      adminWallet.balanceUsdt = Math.max(0, roundUsdt(adminWallet.balanceUsdt - feeUsdt));
      adminWallet.totalSentUsdt = roundUsdt(adminWallet.totalSentUsdt + feeUsdt);
      adminWallet.updatedAt = now;

      playerWallet.balanceUsdt = roundUsdt(playerWallet.balanceUsdt + feeUsdt);
      playerWallet.totalReceivedUsdt = roundUsdt(playerWallet.totalReceivedUsdt + feeUsdt);
      playerWallet.updatedAt = now;
    }

    const transfer: UsdtTransferRecord = {
      id: `utx_${crypto.randomBytes(6).toString('hex')}`,
      type: 'match_refund',
      chain: activeChain,
      networkLabel: meta.networkLabel,
      currency: 'USDT',
      amountUsdt: feeUsdt,
      fromOwnerId: adminWallet.ownerId,
      fromUsername: adminWallet.ownerUsername,
      fromAddress: adminWallet.address,
      toOwnerId: playerWallet.ownerId,
      toUsername: playerWallet.ownerUsername,
      toAddress: playerWallet.address,
      txHash: `usdt_refund_${room.code.toLowerCase()}_${crypto.randomBytes(8).toString('hex')}`,
      note: `${reason} (Room ${room.code})`,
      status: 'completed',
      createdAt: now,
      reviewedBy: 'match_escrow',
      reviewedAt: now,
    };
    this.usdtTransfers.unshift(transfer);
    if (this.usdtTransfers.length > 500) this.usdtTransfers.length = 500;

    return { refunded: true, amountUsdt: feeUsdt, transfer };
  }

  refundAllMatchEntries(
    room: GameRoom,
    reason = 'Paid private room cancelled before match start'
  ): { userId: string; amountUsdt: number; transfer: UsdtTransferRecord }[] {
    if (!room.entryFeeUsdt || room.entryFeeUsdt <= 0 || room.escrowSettled) return [];
    const uids = [...(room.paidEntryUserIds || [])];
    const results: { userId: string; amountUsdt: number; transfer: UsdtTransferRecord }[] = [];
    for (const uid of uids) {
      const r = this.refundSingleMatchEntry(room, uid, reason);
      if (r.refunded && r.transfer) {
        results.push({ userId: uid, amountUsdt: r.amountUsdt, transfer: r.transfer });
      }
    }
    room.escrowSettled = true;
    return results;
  }

  settlePaidMatchPayout(
    room: GameRoom,
    winnerIds: string[]
  ): {
    settled: boolean;
    totalPoolUsdt: number;
    winningPrizeUsdt: number;
    platformFeeUsdt: number;
    payouts: { userId: string; amountUsdt: number; transfer: UsdtTransferRecord }[];
    refunds: { userId: string; amountUsdt: number; transfer: UsdtTransferRecord }[];
  } {
    const feeUsdt = roundUsdt(Number(room.entryFeeUsdt || 0));
    if (feeUsdt <= 0 || room.escrowSettled) {
      return {
        settled: false,
        totalPoolUsdt: 0,
        winningPrizeUsdt: 0,
        platformFeeUsdt: 0,
        payouts: [],
        refunds: [],
      };
    }

    const paidIds = [...(room.paidEntryUserIds || [])];
    const totalPoolUsdt = roundUsdt(room.escrowPoolUsdt || paidIds.length * feeUsdt);
    if (totalPoolUsdt <= 0 || paidIds.length === 0) {
      room.escrowSettled = true;
      return {
        settled: true,
        totalPoolUsdt: 0,
        winningPrizeUsdt: 0,
        platformFeeUsdt: 0,
        payouts: [],
        refunds: [],
      };
    }

    // Single player / draw -> refund entry fees cleanly
    const humanWinners = winnerIds.filter((wid) => !wid.startsWith('bot_') && this.users.has(wid));
    if (humanWinners.length === 0 || paidIds.length <= 1) {
      const refunds = this.refundAllMatchEntries(
        room,
        paidIds.length <= 1
          ? 'Single-player escrow refunded'
          : 'Draw match — entry fee refunded'
      );
      return {
        settled: true,
        totalPoolUsdt,
        winningPrizeUsdt: 0,
        platformFeeUsdt: 0,
        payouts: [],
        refunds,
      };
    }

    room.escrowSettled = true;
    const feePct = room.platformFeePct ?? this.paymentSettings.privateMatchFeePct;
    const defaultRegularPct = Math.max(0, Math.min(100, roundUsdt(100 - feePct)));
    const regularWinnerPct =
      typeof this.paymentSettings.matchWinnerPct === 'number'
        ? Math.max(0, Math.min(100, this.paymentSettings.matchWinnerPct))
        : defaultRegularPct;
    const adminTeamWinnerPct =
      typeof this.paymentSettings.adminTeamMatchWinnerPct === 'number'
        ? Math.max(0, Math.min(100, this.paymentSettings.adminTeamMatchWinnerPct))
        : regularWinnerPct;

    const anyAdminTeamWinner = humanWinners.some((wid) => this.isAdminTeamMember(wid));
    const effectiveWinnerPct = anyAdminTeamWinner ? adminTeamWinnerPct : regularWinnerPct;
    const winningPrizeUsdt = this.computeWinnerShareAmount(totalPoolUsdt, effectiveWinnerPct);
    const platformFeeUsdt = Math.max(0, roundUsdt(totalPoolUsdt - winningPrizeUsdt));
    room.winningPrizeUsdt = winningPrizeUsdt;

    const adminWallet = this.getAdminTreasuryWallet();
    const activeChain = this.paymentSettings.activeChain;
    const meta = getChainMeta(activeChain);
    const now = Date.now();
    const payouts: { userId: string; amountUsdt: number; transfer: UsdtTransferRecord }[] = [];

    const perWinnerBase = Math.floor((winningPrizeUsdt * 100) / humanWinners.length) / 100;
    let remainder = roundUsdt(winningPrizeUsdt - perWinnerBase * humanWinners.length);

    for (const wid of humanWinners) {
      const share = roundUsdt(perWinnerBase + (remainder > 0 ? remainder : 0));
      remainder = 0;
      if (share <= 0) continue;

      const winnerWallet = this.getOrCreateUsdtWallet(wid);
      if (winnerWallet.ownerId !== adminWallet.ownerId) {
        adminWallet.balanceUsdt = Math.max(0, roundUsdt(adminWallet.balanceUsdt - share));
        adminWallet.totalSentUsdt = roundUsdt(adminWallet.totalSentUsdt + share);
        adminWallet.updatedAt = now;

        winnerWallet.balanceUsdt = roundUsdt(winnerWallet.balanceUsdt + share);
        winnerWallet.totalReceivedUsdt = roundUsdt(winnerWallet.totalReceivedUsdt + share);
        winnerWallet.updatedAt = now;
      }

      const isAdmMember = this.isAdminTeamMember(wid);
      const transfer: UsdtTransferRecord = {
        id: `utx_${crypto.randomBytes(6).toString('hex')}`,
        type: 'match_prize',
        chain: activeChain,
        networkLabel: meta.networkLabel,
        currency: 'USDT',
        amountUsdt: share,
        fromOwnerId: adminWallet.ownerId,
        fromUsername: adminWallet.ownerUsername,
        fromAddress: adminWallet.address,
        toOwnerId: winnerWallet.ownerId,
        toUsername: winnerWallet.ownerUsername,
        toAddress: winnerWallet.address,
        txHash: `usdt_prize_${room.code.toLowerCase()}_${crypto.randomBytes(8).toString('hex')}`,
        note: `Winner payout (${effectiveWinnerPct}%${isAdmMember ? ' Admin Team split' : ''}) for ${room.gameTitle} Private Room ${room.code}`,
        status: 'completed',
        createdAt: now,
        reviewedBy: 'match_escrow',
        reviewedAt: now,
      };
      this.usdtTransfers.unshift(transfer);
      if (this.usdtTransfers.length > 500) this.usdtTransfers.length = 500;
      payouts.push({ userId: wid, amountUsdt: share, transfer });
    }

    return {
      settled: true,
      totalPoolUsdt,
      winningPrizeUsdt,
      platformFeeUsdt,
      payouts,
      refunds: [],
    };
  }

  chargeTournamentEntryFee(
    tournament: Tournament,
    userId: string
  ): { ok: boolean; error?: string; transfer?: UsdtTransferRecord } {
    const feeUsdt = roundUsdt(Number(tournament.entryFeeUsdt || 0));
    if (feeUsdt <= 0) return { ok: true };

    if (!Array.isArray(tournament.paidEntryUserIds)) tournament.paidEntryUserIds = [];
    if (tournament.paidEntryUserIds.includes(userId)) {
      return { ok: true };
    }

    const user = this.users.get(userId);
    if (!user || user.status !== 'active') {
      return { ok: false, error: 'Active player account required' };
    }
    if (user.isGuest) {
      return { ok: false, error: 'Sign in with a registered account to pay USDT tournament entry fees.' };
    }

    const playerWallet = this.getOrCreateUsdtWallet(userId);
    const adminWallet = this.getAdminTreasuryWallet();
    if (playerWallet.ownerId !== adminWallet.ownerId && playerWallet.balanceUsdt < feeUsdt) {
      return {
        ok: false,
        error: `Insufficient USDT balance. Tournament entry requires ${feeUsdt.toFixed(2)} USDT (Available: ${playerWallet.balanceUsdt.toFixed(2)} USDT).`,
      };
    }

    const activeChain = this.paymentSettings.activeChain;
    const meta = getChainMeta(activeChain);
    const now = Date.now();

    if (playerWallet.ownerId !== adminWallet.ownerId) {
      playerWallet.balanceUsdt = roundUsdt(playerWallet.balanceUsdt - feeUsdt);
      playerWallet.totalSentUsdt = roundUsdt(playerWallet.totalSentUsdt + feeUsdt);
      playerWallet.updatedAt = now;

      adminWallet.balanceUsdt = roundUsdt(adminWallet.balanceUsdt + feeUsdt);
      adminWallet.totalReceivedUsdt = roundUsdt(adminWallet.totalReceivedUsdt + feeUsdt);
      adminWallet.updatedAt = now;
    }

    const transfer: UsdtTransferRecord = {
      id: `utx_${crypto.randomBytes(6).toString('hex')}`,
      type: 'match_entry',
      chain: activeChain,
      networkLabel: meta.networkLabel,
      currency: 'USDT',
      amountUsdt: feeUsdt,
      fromOwnerId: playerWallet.ownerId,
      fromUsername: playerWallet.ownerUsername,
      fromAddress: playerWallet.address,
      toOwnerId: adminWallet.ownerId,
      toUsername: adminWallet.ownerUsername,
      toAddress: adminWallet.address,
      txHash: `usdt_tour_entry_${tournament.id}_${crypto.randomBytes(8).toString('hex')}`,
      note: `Tournament Entry Escrow: ${tournament.title}`,
      status: 'completed',
      createdAt: now,
      reviewedBy: 'tournament_escrow',
      reviewedAt: now,
    };
    this.usdtTransfers.unshift(transfer);
    if (this.usdtTransfers.length > 500) this.usdtTransfers.length = 500;

    tournament.paidEntryUserIds.push(userId);
    tournament.escrowPoolUsdt = roundUsdt((tournament.escrowPoolUsdt || 0) + feeUsdt);
    return { ok: true, transfer };
  }

  refundTournamentEntryFee(
    tournament: Tournament,
    userId: string,
    reason = 'Tournament entry refunded'
  ): { refunded: boolean; amountUsdt: number; transfer?: UsdtTransferRecord } {
    const feeUsdt = roundUsdt(Number(tournament.entryFeeUsdt || 0));
    if (feeUsdt <= 0 || tournament.escrowSettled || !tournament.paidEntryUserIds?.includes(userId)) {
      return { refunded: false, amountUsdt: 0 };
    }

    tournament.paidEntryUserIds = tournament.paidEntryUserIds.filter((id) => id !== userId);
    tournament.escrowPoolUsdt = Math.max(0, roundUsdt((tournament.escrowPoolUsdt || 0) - feeUsdt));

    const playerWallet = this.getOrCreateUsdtWallet(userId);
    const adminWallet = this.getAdminTreasuryWallet();
    const activeChain = this.paymentSettings.activeChain;
    const meta = getChainMeta(activeChain);
    const now = Date.now();

    if (playerWallet.ownerId !== adminWallet.ownerId) {
      adminWallet.balanceUsdt = Math.max(0, roundUsdt(adminWallet.balanceUsdt - feeUsdt));
      adminWallet.totalSentUsdt = roundUsdt(adminWallet.totalSentUsdt + feeUsdt);
      adminWallet.updatedAt = now;

      playerWallet.balanceUsdt = roundUsdt(playerWallet.balanceUsdt + feeUsdt);
      playerWallet.totalReceivedUsdt = roundUsdt(playerWallet.totalReceivedUsdt + feeUsdt);
      playerWallet.updatedAt = now;
    }

    const transfer: UsdtTransferRecord = {
      id: `utx_${crypto.randomBytes(6).toString('hex')}`,
      type: 'match_refund',
      chain: activeChain,
      networkLabel: meta.networkLabel,
      currency: 'USDT',
      amountUsdt: feeUsdt,
      fromOwnerId: adminWallet.ownerId,
      fromUsername: adminWallet.ownerUsername,
      fromAddress: adminWallet.address,
      toOwnerId: playerWallet.ownerId,
      toUsername: playerWallet.ownerUsername,
      toAddress: playerWallet.address,
      txHash: `usdt_tour_refund_${tournament.id}_${crypto.randomBytes(8).toString('hex')}`,
      note: `${reason} (${tournament.title})`,
      status: 'completed',
      createdAt: now,
      reviewedBy: 'tournament_escrow',
      reviewedAt: now,
    };
    this.usdtTransfers.unshift(transfer);
    if (this.usdtTransfers.length > 500) this.usdtTransfers.length = 500;

    return { refunded: true, amountUsdt: feeUsdt, transfer };
  }

  refundAllTournamentEntries(
    tournament: Tournament,
    reason = 'Tournament cancelled before completion'
  ): { userId: string; amountUsdt: number; transfer: UsdtTransferRecord }[] {
    if (!tournament.entryFeeUsdt || tournament.entryFeeUsdt <= 0 || tournament.escrowSettled) return [];
    const uids = [...(tournament.paidEntryUserIds || [])];
    const results: { userId: string; amountUsdt: number; transfer: UsdtTransferRecord }[] = [];
    for (const uid of uids) {
      const r = this.refundTournamentEntryFee(tournament, uid, reason);
      if (r.refunded && r.transfer) {
        results.push({ userId: uid, amountUsdt: r.amountUsdt, transfer: r.transfer });
      }
    }
    tournament.escrowSettled = true;
    return results;
  }

  settleTournamentPrizePool(
    tournament: Tournament,
    championUserId: string
  ): {
    settled: boolean;
    championUserId: string;
    totalPoolUsdt: number;
    prizeUsdt: number;
    platformFeeUsdt: number;
    winnerSharePct: number;
    transfer?: UsdtTransferRecord;
  } {
    const feeUsdt = roundUsdt(Number(tournament.entryFeeUsdt || 0));
    const totalPoolUsdt = roundUsdt(
      tournament.escrowPoolUsdt || (tournament.paidEntryUserIds?.length || 0) * feeUsdt
    );
    if (feeUsdt <= 0 || totalPoolUsdt <= 0 || tournament.escrowSettled) {
      return {
        settled: false,
        championUserId,
        totalPoolUsdt: 0,
        prizeUsdt: 0,
        platformFeeUsdt: 0,
        winnerSharePct: 0,
      };
    }

    tournament.escrowSettled = true;
    const isAdminTeamChamp = this.isAdminTeamMember(championUserId);
    const winnerSharePct = isAdminTeamChamp
      ? Math.max(0, Math.min(100, this.paymentSettings.tournamentAdminTeamWinnerPct ?? 90))
      : Math.max(0, Math.min(100, this.paymentSettings.tournamentWinnerPct ?? 90));
    const prizeUsdt = this.computeWinnerShareAmount(totalPoolUsdt, winnerSharePct);
    const platformFeeUsdt = Math.max(0, roundUsdt(totalPoolUsdt - prizeUsdt));

    if (prizeUsdt <= 0) {
      return {
        settled: true,
        championUserId,
        totalPoolUsdt,
        prizeUsdt: 0,
        platformFeeUsdt,
        winnerSharePct,
      };
    }

    const adminWallet = this.getAdminTreasuryWallet();
    const champWallet = this.getOrCreateUsdtWallet(championUserId);
    const activeChain = this.paymentSettings.activeChain;
    const meta = getChainMeta(activeChain);
    const now = Date.now();

    if (champWallet.ownerId !== adminWallet.ownerId) {
      adminWallet.balanceUsdt = Math.max(0, roundUsdt(adminWallet.balanceUsdt - prizeUsdt));
      adminWallet.totalSentUsdt = roundUsdt(adminWallet.totalSentUsdt + prizeUsdt);
      adminWallet.updatedAt = now;

      champWallet.balanceUsdt = roundUsdt(champWallet.balanceUsdt + prizeUsdt);
      champWallet.totalReceivedUsdt = roundUsdt(champWallet.totalReceivedUsdt + prizeUsdt);
      champWallet.updatedAt = now;
    }

    const transfer: UsdtTransferRecord = {
      id: `utx_${crypto.randomBytes(6).toString('hex')}`,
      type: 'match_prize',
      chain: activeChain,
      networkLabel: meta.networkLabel,
      currency: 'USDT',
      amountUsdt: prizeUsdt,
      fromOwnerId: adminWallet.ownerId,
      fromUsername: adminWallet.ownerUsername,
      fromAddress: adminWallet.address,
      toOwnerId: champWallet.ownerId,
      toUsername: champWallet.ownerUsername,
      toAddress: champWallet.address,
      txHash: `usdt_tour_prize_${tournament.id}_${crypto.randomBytes(8).toString('hex')}`,
      note: `Tournament Champion Payout (${winnerSharePct}%${isAdminTeamChamp ? ' Admin Team split' : ''}) for ${tournament.title}`,
      status: 'completed',
      createdAt: now,
      reviewedBy: 'tournament_escrow',
      reviewedAt: now,
    };
    this.usdtTransfers.unshift(transfer);
    if (this.usdtTransfers.length > 500) this.usdtTransfers.length = 500;

    return {
      settled: true,
      championUserId,
      totalPoolUsdt,
      prizeUsdt,
      platformFeeUsdt,
      winnerSharePct,
      transfer,
    };
  }

  computeTotalTournamentRounds(participantCount: number, playersPerMatch: number): number {
    const podSize = Math.max(2, playersPerMatch || 2);
    let n = Math.max(2, participantCount);
    let rounds = 0;
    while (n > 1) {
      n = Math.ceil(n / podSize);
      rounds += 1;
    }
    return Math.max(1, rounds);
  }

  getTournamentPodPlayers(match: TournamentMatch): string[] {
    if (Array.isArray(match.playerIds) && match.playerIds.length > 0) {
      return match.playerIds;
    }
    const ids: string[] = [];
    if (match.playerAId) ids.push(match.playerAId);
    if (match.playerBId) ids.push(match.playerBId);
    return ids;
  }

  buildTournamentPods(playerIds: string[], round: number, playersPerMatch: number): TournamentMatch[] {
    const podSize = Math.max(2, playersPerMatch || 2);
    const pods: TournamentMatch[] = [];
    const stamp = Date.now();
    // Spread Admin Team members across distinct pods so two Admin Team members are not placed in the same pod
    const orderedIds = [...playerIds];
    const adminIndices: number[] = [];
    orderedIds.forEach((uid, idx) => {
      if (this.isAdminTeamMember(uid)) adminIndices.push(idx);
    });
    if (adminIndices.length >= 2) {
      const nonAdmin = orderedIds.filter((uid) => !this.isAdminTeamMember(uid));
      const adminOnly = orderedIds.filter((uid) => this.isAdminTeamMember(uid));
      const podCount = Math.max(1, Math.ceil(orderedIds.length / podSize));
      const buckets: string[][] = Array.from({ length: podCount }, () => []);
      adminOnly.forEach((uid, i) => {
        buckets[i % podCount].push(uid);
      });
      let cursor = 0;
      for (const uid of nonAdmin) {
        while (buckets[cursor].length >= podSize) {
          cursor = (cursor + 1) % podCount;
        }
        buckets[cursor].push(uid);
        cursor = (cursor + 1) % podCount;
      }
      orderedIds.splice(0, orderedIds.length, ...buckets.flat());
    }

    for (let i = 0; i < orderedIds.length; i += podSize) {
      const chunk = orderedIds.slice(i, i + podSize);
      const podIndex = Math.floor(i / podSize) + 1;
      const isBye = chunk.length === 1;
      pods.push({
        id: `tm_${stamp}_r${round}_${podIndex}`,
        round,
        podIndex,
        playerIds: chunk,
        playerAId: chunk[0] || null,
        playerBId: chunk[1] || null,
        winnerId: isBye ? chunk[0] : null,
        status: isBye ? 'completed' : 'active',
      });
    }
    return pods;
  }

  startTournamentBracket(
    tournamentId: string
  ): { ok: boolean; error?: string; tournament?: Tournament } {
    const t = this.tournaments.get(tournamentId);
    if (!t) return { ok: false, error: 'Tournament not found' };
    const approvedPlayers = t.participants.filter((p) => p.approvalStatus === 'approved');
    if (approvedPlayers.length < 2) {
      return { ok: false, error: 'Need at least 2 approved participants to generate bracket' };
    }
    const podSize = t.playersPerMatch || (t.gameId === 'ludo' ? 4 : 2);
    t.playersPerMatch = podSize;
    t.totalRounds = this.computeTotalTournamentRounds(approvedPlayers.length, podSize);
    t.currentRound = 1;
    t.status = 'IN_PROGRESS';
    t.championId = null;
    for (const p of approvedPlayers) {
      p.eliminated = false;
    }
    t.matches = this.buildTournamentPods(
      approvedPlayers.map((p) => p.userId),
      1,
      podSize
    );
    return { ok: true, tournament: t };
  }

  getTournamentRoundSummary(t: Tournament): TournamentRoundSummary[] {
    const byRound = new Map<number, TournamentRoundSummary>();
    for (const m of t.matches) {
      let s = byRound.get(m.round);
      if (!s) {
        s = { round: m.round, totalPods: 0, completedPods: 0, activePods: 0, pendingPods: 0 };
        byRound.set(m.round, s);
      }
      s.totalPods += 1;
      if (m.status === 'completed') s.completedPods += 1;
      else if (m.status === 'active') s.activePods += 1;
      else s.pendingPods += 1;
    }
    return Array.from(byRound.values()).sort((a, b) => a.round - b.round);
  }

  serializeTournamentForUser(t: Tournament, userId?: string): Tournament {
    const podSize = t.playersPerMatch || (t.gameId === 'ludo' ? 4 : 2);
    const totalRounds =
      t.totalRounds ||
      this.computeTotalTournamentRounds(Math.max(t.maxParticipants, t.participants.length), podSize);
    const roundSummary = this.getTournamentRoundSummary(t);
    const currentRound =
      t.currentRound ||
      (roundSummary.length > 0 ? roundSummary[roundSummary.length - 1].round : 0);

    let approvedCount = 0;
    let pendingCount = 0;
    let myParticipant: TournamentParticipant | undefined;
    for (const p of t.participants) {
      if (p.approvalStatus === 'approved') approvedCount += 1;
      else if (p.approvalStatus === 'pending') pendingCount += 1;
      if (userId && p.userId === userId) myParticipant = p;
    }

    const isLarge = t.participants.length > 128 || t.matches.length > 128;
    if (!isLarge) {
      return {
        ...t,
        playersPerMatch: podSize,
        totalRounds,
        currentRound,
        participantCount: t.participants.length,
        approvedCount,
        pendingCount,
        roundSummary,
      };
    }

    // Large 1k-100k brackets: send compact representative slice + caller's own entry/pods + latest round pods
    const neededUserIds = new Set<string>();
    if (userId) neededUserIds.add(userId);
    if (t.championId) neededUserIds.add(t.championId);

    const latestRoundMatches: TournamentMatch[] = [];
    const myMatches: TournamentMatch[] = [];
    for (let i = t.matches.length - 1; i >= 0; i--) {
      const m = t.matches[i];
      const pids = this.getTournamentPodPlayers(m);
      if (userId && pids.includes(userId) && myMatches.length < 16) {
        myMatches.push(m);
        pids.forEach((id) => neededUserIds.add(id));
      }
      if (m.round === currentRound && latestRoundMatches.length < 24) {
        latestRoundMatches.push(m);
        pids.forEach((id) => neededUserIds.add(id));
      }
    }

    const matchMap = new Map<string, TournamentMatch>();
    for (const m of [...myMatches, ...latestRoundMatches]) {
      matchMap.set(m.id, m);
    }

    const previewParticipants: TournamentParticipant[] = [];
    const seenParticipant = new Set<string>();
    for (const p of t.participants) {
      if (neededUserIds.has(p.userId) || previewParticipants.length < 24) {
        if (!seenParticipant.has(p.userId)) {
          seenParticipant.add(p.userId);
          previewParticipants.push(p);
        }
      }
      if (previewParticipants.length >= 160 && (!myParticipant || seenParticipant.has(myParticipant.userId))) {
        break;
      }
    }
    if (myParticipant && !seenParticipant.has(myParticipant.userId)) {
      previewParticipants.push(myParticipant);
    }

    return {
      ...t,
      playersPerMatch: podSize,
      totalRounds,
      currentRound,
      participantCount: t.participants.length,
      approvedCount,
      pendingCount,
      roundSummary,
      participants: previewParticipants,
      matches: Array.from(matchMap.values()),
    };
  }

  queryTournamentPods(
    tournamentId: string,
    options: { round?: number; page?: number; limit?: number; search?: string; userId?: string }
  ): {
    ok: boolean;
    error?: string;
    round: number;
    page: number;
    limit: number;
    totalPods: number;
    totalPages: number;
    pods: TournamentMatch[];
    myPod: TournamentMatch | null;
    roundSummary: TournamentRoundSummary[];
    participantDirectory: Record<string, Pick<TournamentParticipant, 'userId' | 'username' | 'avatarId' | 'seed' | 'eliminated'>>;
  } {
    const t = this.tournaments.get(tournamentId);
    if (!t) {
      return {
        ok: false,
        error: 'Tournament not found',
        round: 1,
        page: 1,
        limit: 24,
        totalPods: 0,
        totalPages: 1,
        pods: [],
        myPod: null,
        roundSummary: [],
        participantDirectory: {},
      };
    }
    const roundSummary = this.getTournamentRoundSummary(t);
    const defaultRound =
      t.currentRound || (roundSummary.length > 0 ? roundSummary[roundSummary.length - 1].round : 1);
    const round = Math.max(1, Number(options.round || defaultRound || 1));
    const page = Math.max(1, Number(options.page || 1));
    const limit = Math.max(4, Math.min(60, Number(options.limit || 24)));
    const q = (options.search || '').trim().toLowerCase();

    const participantById = new Map<string, TournamentParticipant>();
    for (const p of t.participants) {
      participantById.set(p.userId, p);
    }

    const roundMatches = t.matches.filter((m) => m.round === round);
    let myPod: TournamentMatch | null = null;
    if (options.userId) {
      myPod =
        roundMatches.find((m) => this.getTournamentPodPlayers(m).includes(options.userId!)) ||
        t.matches.findLast?.((m) => this.getTournamentPodPlayers(m).includes(options.userId!)) ||
        null;
    }

    const filtered = q
      ? roundMatches.filter((m) => {
          if (String(m.podIndex || '').includes(q) || m.id.toLowerCase().includes(q)) return true;
          return this.getTournamentPodPlayers(m).some((uid) => {
            const p = participantById.get(uid);
            return p ? p.username.toLowerCase().includes(q) || p.userId.toLowerCase().includes(q) : false;
          });
        })
      : roundMatches;

    const totalPods = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalPods / limit));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * limit;
    const pods = filtered.slice(start, start + limit);

    const participantDirectory: Record<
      string,
      Pick<TournamentParticipant, 'userId' | 'username' | 'avatarId' | 'seed' | 'eliminated'>
    > = {};
    const collect = (m: TournamentMatch) => {
      for (const uid of this.getTournamentPodPlayers(m)) {
        if (!participantDirectory[uid]) {
          const p = participantById.get(uid);
          if (p) {
            participantDirectory[uid] = {
              userId: p.userId,
              username: p.username,
              avatarId: p.avatarId,
              seed: p.seed,
              eliminated: p.eliminated,
            };
          }
        }
      }
    };
    pods.forEach(collect);
    if (myPod) collect(myPod);

    return {
      ok: true,
      round,
      page: safePage,
      limit,
      totalPods,
      totalPages,
      pods,
      myPod,
      roundSummary,
      participantDirectory,
    };
  }

  resolveTournamentBracketMatch(
    tournamentId: string,
    matchId: string,
    winnerId: string
  ): {
    ok: boolean;
    error?: string;
    tournament?: Tournament;
    champion?: UserProfile | null;
    usdtSettlement?: ReturnType<PlatformStore['settleTournamentPrizePool']>;
  } {
    const t = this.tournaments.get(tournamentId);
    if (!t) return { ok: false, error: 'Tournament not found' };
    const match = t.matches.find((m) => m.id === matchId);
    if (!match) return { ok: false, error: 'Match not found' };

    const podPlayerIds = this.getTournamentPodPlayers(match);
    if (!podPlayerIds.includes(winnerId)) {
      return { ok: false, error: 'Invalid match or winner' };
    }
    if (match.status === 'completed' && match.winnerId === winnerId) {
      return { ok: true, tournament: t, champion: null };
    }

    match.winnerId = winnerId;
    match.status = 'completed';

    const loserSet = new Set(podPlayerIds.filter((id) => id !== winnerId));
    if (loserSet.size > 0) {
      for (const p of t.participants) {
        if (loserSet.has(p.userId)) p.eliminated = true;
      }
    }

    let champion: UserProfile | null = null;
    let usdtSettlement: ReturnType<PlatformStore['settleTournamentPrizePool']> | undefined;
    const currentRound = match.round;
    const roundMatches = t.matches.filter((m) => m.round === currentRound);
    if (roundMatches.every((m) => m.status === 'completed')) {
      const winners = roundMatches.map((m) => m.winnerId!).filter(Boolean);
      if (winners.length === 1) {
        t.status = 'COMPLETED';
        t.championId = winners[0];
        t.activeRoomId = undefined;
        t.currentRound = currentRound;
        const champ = this.users.get(winners[0]);
        if (champ) {
          champ.coins += t.prizeCoins;
          champ.xp += t.prizeXp;
          champ.level = Math.max(1, Math.floor(champ.xp / 250) + 1);
          champion = champ;
        }
        usdtSettlement = this.settleTournamentPrizePool(t, winners[0]);
      } else if (winners.length > 1) {
        const podSize = t.playersPerMatch || (t.gameId === 'ludo' ? 4 : 2);
        const nextRound = currentRound + 1;
        t.currentRound = nextRound;
        const nextPods = this.buildTournamentPods(winners, nextRound, podSize);
        t.matches.push(...nextPods);
      }
    }

    return { ok: true, tournament: t, champion, usdtSettlement };
  }

  batchAdvanceTournamentRound(
    tournamentId: string
  ): {
    ok: boolean;
    error?: string;
    resolvedPods: number;
    nextRoundPods: number;
    tournament?: Tournament;
    champion?: UserProfile | null;
    usdtSettlement?: ReturnType<PlatformStore['settleTournamentPrizePool']>;
  } {
    const t = this.tournaments.get(tournamentId);
    if (!t) {
      return { ok: false, error: 'Tournament not found', resolvedPods: 0, nextRoundPods: 0 };
    }
    if (t.status !== 'IN_PROGRESS') {
      return { ok: false, error: 'Tournament must be IN_PROGRESS', resolvedPods: 0, nextRoundPods: 0 };
    }

    const roundSummary = this.getTournamentRoundSummary(t);
    const activeRound =
      roundSummary.find((r) => r.activePods > 0 || r.pendingPods > 0)?.round ||
      t.currentRound ||
      1;

    const participantById = new Map<string, TournamentParticipant>();
    for (const p of t.participants) {
      participantById.set(p.userId, p);
    }

    let resolvedPods = 0;
    const winners: string[] = [];
    for (const m of t.matches) {
      if (m.round !== activeRound) continue;
      if (m.status === 'completed' && m.winnerId) {
        winners.push(m.winnerId);
        continue;
      }
      const podPlayers = this.getTournamentPodPlayers(m);
      if (podPlayers.length === 0) continue;

      // Prefer an active online/highest-seed player in the pod for deterministic fair tiebreak
      let winnerId = podPlayers[0];
      let bestScore = -Infinity;
      for (const uid of podPlayers) {
        const u = this.users.get(uid);
        const p = participantById.get(uid);
        const onlineBonus = u && u.onlineStatus !== 'offline' ? 100000 : 0;
        const seedBonus = p ? 100000 - p.seed : 0;
        const score = onlineBonus + seedBonus;
        if (score > bestScore) {
          bestScore = score;
          winnerId = uid;
        }
      }
      m.winnerId = winnerId;
      m.status = 'completed';
      resolvedPods += 1;
      winners.push(winnerId);

      for (const uid of podPlayers) {
        if (uid !== winnerId) {
          const loser = participantById.get(uid);
          if (loser) loser.eliminated = true;
        }
      }
    }

    let champion: UserProfile | null = null;
    let usdtSettlement: ReturnType<PlatformStore['settleTournamentPrizePool']> | undefined;
    let nextRoundPods = 0;
    if (winners.length === 1) {
      t.status = 'COMPLETED';
      t.championId = winners[0];
      t.activeRoomId = undefined;
      t.currentRound = activeRound;
      const champ = this.users.get(winners[0]);
      if (champ) {
        champ.coins += t.prizeCoins;
        champ.xp += t.prizeXp;
        champ.level = Math.max(1, Math.floor(champ.xp / 250) + 1);
        champion = champ;
      }
      usdtSettlement = this.settleTournamentPrizePool(t, winners[0]);
    } else if (winners.length > 1) {
      const podSize = t.playersPerMatch || (t.gameId === 'ludo' ? 4 : 2);
      const nextRound = activeRound + 1;
      t.currentRound = nextRound;
      const pods = this.buildTournamentPods(winners, nextRound, podSize);
      nextRoundPods = pods.length;
      t.matches.push(...pods);
    }

    return {
      ok: true,
      resolvedPods,
      nextRoundPods,
      tournament: t,
      champion,
      usdtSettlement,
    };
  }

  normalizePhone(raw?: string): string {
    if (!raw) return '';
    return raw.trim().replace(/[\s\-().]/g, '').toLowerCase();
  }

  private phoneDigits(raw?: string): string {
    return (raw || '').replace(/\D/g, '');
  }

  matchesAdminTeamMember(
    user: Pick<UserProfile, 'id' | 'username' | 'email' | 'phone'>,
    member: AdminTeamMember
  ): boolean {
    if (member.userId) {
      const target = member.userId.trim().toLowerCase();
      if (
        target &&
        (user.id.toLowerCase() === target || user.username.toLowerCase() === target)
      ) {
        return true;
      }
    }
    if (member.email && user.email) {
      if (member.email.trim().toLowerCase() === user.email.trim().toLowerCase()) {
        return true;
      }
    }
    if (member.phone && user.phone) {
      const mp = this.normalizePhone(member.phone);
      const up = this.normalizePhone(user.phone);
      if (mp && up) {
        if (mp === up) return true;
        const md = this.phoneDigits(mp);
        const ud = this.phoneDigits(up);
        if (md.length >= 7 && md === ud) return true;
        if (Math.min(md.length, ud.length) >= 10 && (md.endsWith(ud) || ud.endsWith(md))) {
          return true;
        }
      }
    }
    return false;
  }

  findMatchingUserForAdminTeamMember(member: AdminTeamMember): UserProfile | undefined {
    for (const u of this.users.values()) {
      if (this.matchesAdminTeamMember(u, member)) {
        return u;
      }
    }
    return undefined;
  }

  getAdminTeamWithMatches(): AdminTeamMemberView[] {
    return Array.from(this.adminTeam.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((member) => {
        const u = this.findMatchingUserForAdminTeamMember(member);
        return {
          ...member,
          matchedUser: u
            ? {
                id: u.id,
                username: u.username,
                email: u.email,
                phone: u.phone,
                avatarId: u.avatarId,
                status: u.status,
              }
            : null,
        };
      });
  }

  isAdminTeamMember(userOrId: string | UserProfile | null | undefined): boolean {
    if (!userOrId) return false;
    const user = typeof userOrId === 'string' ? this.users.get(userOrId) : userOrId;
    if (!user) {
      const targetId = typeof userOrId === 'string' ? userOrId.trim().toLowerCase() : '';
      if (!targetId) return false;
      for (const member of this.adminTeam.values()) {
        if (member.userId && member.userId.trim().toLowerCase() === targetId) {
          return true;
        }
      }
      return false;
    }
    for (const member of this.adminTeam.values()) {
      if (this.matchesAdminTeamMember(user, member)) {
        return true;
      }
    }
    return false;
  }

  getAdminTeamParticipantConflict(participantUserIds: string[], candidateUserId: string): boolean {
    if (!this.isAdminTeamMember(candidateUserId)) return false;
    return participantUserIds.some(
      (uid) => uid && uid !== candidateUserId && !uid.startsWith('bot_') && this.isAdminTeamMember(uid)
    );
  }

  isUserNeverLoseProtected(userOrId: string | UserProfile | null | undefined): boolean {
    if (!userOrId) return false;
    const user = typeof userOrId === 'string' ? this.users.get(userOrId) : userOrId;
    if (!user) {
      const targetId = typeof userOrId === 'string' ? userOrId.trim().toLowerCase() : '';
      if (!targetId) return false;
      for (const member of this.adminTeam.values()) {
        if (member.neverLose && member.userId && member.userId.trim().toLowerCase() === targetId) {
          return true;
        }
      }
      return false;
    }
    for (const member of this.adminTeam.values()) {
      if (member.neverLose && this.matchesAdminTeamMember(user, member)) {
        return true;
      }
    }
    return false;
  }

  getProtectedUserIdsForParticipants(
    participants: { userId: string; isBot?: boolean }[]
  ): Set<string> {
    const protectedSet = new Set<string>();
    for (const p of participants) {
      if (p.isBot) continue;
      if (this.isUserNeverLoseProtected(p.userId)) {
        protectedSet.add(p.userId);
      }
    }
    return protectedSet;
  }

  serializeUserWithProtection(user: UserProfile): UserProfile {
    return {
      ...user,
      neverLoseProtected: this.isUserNeverLoseProtected(user),
    };
  }

  awardMatchOutcome(userId: string, won: boolean, draw: boolean, xpGain: number, coinGain: number) {
    const user = this.users.get(userId);
    if (!user) return;
    const isProtected = this.isUserNeverLoseProtected(user);
    const effectiveWon = isProtected ? true : won;
    const effectiveDraw = isProtected ? false : draw;

    user.stats.matchesPlayed += 1;
    if (effectiveWon) {
      user.stats.wins += 1;
      user.stats.winStreak += 1;
      user.stats.bestStreak = Math.max(user.stats.bestStreak, user.stats.winStreak);
    } else if (effectiveDraw) {
      user.stats.draws += 1;
    } else {
      user.stats.losses += 1;
      user.stats.winStreak = 0;
    }

    user.xp += xpGain;
    user.coins += coinGain;
    user.level = Math.max(1, Math.floor(user.xp / 250) + 1);

    if (!user.achievements.includes('first_match')) {
      user.achievements.push('first_match');
      user.xp += ACHIEVEMENT_DEFS.first_match.xpReward;
    }
    if (effectiveWon && !user.achievements.includes('first_win')) {
      user.achievements.push('first_win');
      user.xp += ACHIEVEMENT_DEFS.first_win.xpReward;
    }
    if (user.stats.winStreak >= 3 && !user.achievements.includes('streak_3')) {
      user.achievements.push('streak_3');
      user.xp += ACHIEVEMENT_DEFS.streak_3.xpReward;
    }
    this.refreshRetention(user);
  }

  refreshRetention(user: UserProfile) {
    const today = new Date().toISOString().slice(0, 10);
    if (!Array.isArray(user.activeDates)) user.activeDates = [today];
    if (!user.activeDates.includes(today)) user.activeDates.push(today);
    user.sessionCount = user.sessionCount || 1;
    user.totalPlayTimeSec = user.totalPlayTimeSec || 0;
    user.lastActiveAt = Date.now();
    user.isRetained =
      user.activeDates.length >= 2 || user.sessionCount >= 2 || user.stats.matchesPlayed >= 2;
  }

  recordUserSession(user: UserProfile, country?: string) {
    const today = new Date().toISOString().slice(0, 10);
    if (!Array.isArray(user.activeDates)) user.activeDates = [];
    if (!user.activeDates.includes(today)) user.activeDates.push(today);
    user.sessionCount = (user.sessionCount || 0) + 1;
    if (country && (!user.country || user.country === 'Unknown' || user.country === 'Global')) {
      user.country = country;
    } else if (!user.country) {
      user.country = 'Global';
    }
    user.totalPlayTimeSec = user.totalPlayTimeSec || 0;
    user.lastActiveAt = Date.now();
    user.isRetained =
      user.activeDates.length >= 2 || user.sessionCount >= 2 || user.stats.matchesPlayed >= 2;
  }

  addUserPlayTime(userId: string, seconds: number) {
    const user = this.users.get(userId);
    if (!user || !Number.isFinite(seconds) || seconds <= 0) return;
    user.totalPlayTimeSec = (user.totalPlayTimeSec || 0) + Math.round(seconds);
    user.lastActiveAt = Date.now();
    this.refreshRetention(user);
  }

  createNotification(params: {
    audience: NotificationAudience;
    recipientUserId: string;
    category: NotificationCategory;
    priority?: AnnouncementPriority;
    title: string;
    message: string;
    createdByName?: string;
    targetView?: AppNotification['targetView'];
    meta?: Record<string, unknown>;
  }): AppNotification {
    const notif: AppNotification = {
      id: `ntf_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      audience: params.audience,
      recipientUserId: params.recipientUserId,
      category: params.category,
      priority: params.priority || 'info',
      title: params.title,
      message: params.message,
      readBy: [],
      createdAt: Date.now(),
      createdByName: params.createdByName,
      targetView: params.targetView,
      meta: params.meta,
    };
    this.notifications.unshift(notif);
    if (this.notifications.length > 500) this.notifications.length = 500;
    return notif;
  }

  private canAccessNotification(n: AppNotification, user: UserProfile): boolean {
    if (n.audience === 'admin') {
      return user.role === 'admin';
    }
    return n.recipientUserId === user.id || n.recipientUserId === 'all';
  }

  getNotificationsForUser(user: UserProfile): {
    userNotifications: UserNotificationItem[];
    adminNotifications: UserNotificationItem[];
    userUnreadCount: number;
    adminUnreadCount: number;
  } {
    const userNotifications: UserNotificationItem[] = this.notifications
      .filter((n) => n.audience === 'user' && (n.recipientUserId === user.id || n.recipientUserId === 'all'))
      .slice(0, 80)
      .map((n) => ({ ...n, isRead: n.readBy.includes(user.id) }));

    const adminNotifications: UserNotificationItem[] =
      user.role === 'admin'
        ? this.notifications
            .filter((n) => n.audience === 'admin')
            .slice(0, 80)
            .map((n) => ({ ...n, isRead: n.readBy.includes(user.id) }))
        : [];

    return {
      userNotifications,
      adminNotifications,
      userUnreadCount: userNotifications.filter((n) => !n.isRead).length,
      adminUnreadCount: adminNotifications.filter((n) => !n.isRead).length,
    };
  }

  markNotificationRead(notifId: string, user: UserProfile): boolean {
    const n = this.notifications.find((x) => x.id === notifId);
    if (!n || !this.canAccessNotification(n, user)) return false;
    if (!n.readBy.includes(user.id)) n.readBy.push(user.id);
    return true;
  }

  markAllNotificationsRead(user: UserProfile, audience?: NotificationAudience) {
    for (const n of this.notifications) {
      if (audience && n.audience !== audience) continue;
      if (this.canAccessNotification(n, user) && !n.readBy.includes(user.id)) {
        n.readBy.push(user.id);
      }
    }
  }

  deleteNotificationForUser(notifId: string, user: UserProfile): boolean {
    const idx = this.notifications.findIndex((x) => x.id === notifId);
    if (idx === -1) return false;
    const n = this.notifications[idx];
    if (n.audience === 'admin' && user.role === 'admin') {
      this.notifications.splice(idx, 1);
      return true;
    }
    if (n.audience === 'user' && n.recipientUserId === user.id) {
      this.notifications.splice(idx, 1);
      return true;
    }
    return false;
  }

  getOrCreateFamilyGroupId(userId: string): string {
    const user = this.users.get(userId);
    if (user?.familyGroupId) return user.familyGroupId;
    const existing = this.familyMembers.find(
      (m) =>
        m.status !== 'pending' &&
        (m.ownerUserId === userId || m.memberUserId === userId)
    );
    const gid = existing?.familyGroupId || `fam_${userId}`;
    if (user) user.familyGroupId = gid;
    return gid;
  }

  getFamilyMembersForUser(userId: string): {
    familyGroupId: string;
    members: FamilyMember[];
    pendingInvites: FamilyMember[];
  } {
    const familyGroupId = this.getOrCreateFamilyGroupId(userId);
    const seenPeerIds = new Set<string>();
    const members: FamilyMember[] = [];

    for (const m of this.familyMembers) {
      const isPending = m.status === 'pending';
      if (isPending) {
        // Outgoing pending invitation sent by this user
        if (m.ownerUserId === userId) {
          const linked = m.memberUserId ? this.users.get(m.memberUserId) : undefined;
          members.push({
            ...m,
            status: 'pending',
            name: linked ? linked.username : m.name,
            avatarId: linked ? linked.avatarId : m.avatarId,
            isRegistered: Boolean(linked || m.isRegistered),
            onlineStatus: linked?.onlineStatus,
          });
        }
        continue;
      }

      if (m.familyGroupId !== familyGroupId) continue;

      if (m.memberUserId === userId && m.ownerUserId !== userId) {
        const owner = this.users.get(m.ownerUserId);
        if (owner && !seenPeerIds.has(owner.id)) {
          seenPeerIds.add(owner.id);
          members.push({
            ...m,
            status: 'accepted',
            memberUserId: owner.id,
            name: owner.username,
            avatarId: owner.avatarId,
            contactOrHandle: owner.email || owner.id,
            isRegistered: true,
            onlineStatus: owner.onlineStatus,
          });
        }
        continue;
      }

      if (m.memberUserId) {
        if (seenPeerIds.has(m.memberUserId)) continue;
        seenPeerIds.add(m.memberUserId);
        const linked = this.users.get(m.memberUserId);
        if (linked) {
          members.push({
            ...m,
            status: 'accepted',
            name: linked.username,
            avatarId: linked.avatarId,
            isRegistered: true,
            onlineStatus: linked.onlineStatus,
          });
          continue;
        }
      }

      members.push({ ...m, status: 'accepted' });
    }

    const pendingInvites = this.familyMembers
      .filter((m) => m.status === 'pending' && m.memberUserId === userId)
      .map((m) => {
        const inviter = this.users.get(m.ownerUserId);
        return {
          ...m,
          status: 'pending' as const,
          name: inviter ? inviter.username : m.name,
          avatarId: inviter ? inviter.avatarId : m.avatarId,
          contactOrHandle: inviter?.email || inviter?.id || m.contactOrHandle,
          isRegistered: true,
          onlineStatus: inviter?.onlineStatus,
        };
      });

    return { familyGroupId, members, pendingInvites };
  }

  areUsersFamilyConnected(userAId: string, userBId: string): boolean {
    if (!userAId || !userBId) return false;
    if (userAId === userBId) return true;
    const direct = this.familyMembers.some(
      (m) =>
        m.status !== 'pending' &&
        ((m.ownerUserId === userAId && m.memberUserId === userBId) ||
          (m.ownerUserId === userBId && m.memberUserId === userAId))
    );
    if (direct) return true;
    const gidA = this.users.get(userAId)?.familyGroupId;
    const gidB = this.users.get(userBId)?.familyGroupId;
    if (gidA && gidB && gidA === gidB) return true;
    return false;
  }

  isUserFamilyMemberOfRoom(
    room: Pick<GameRoom, 'hostId' | 'participants'>,
    userId: string
  ): boolean {
    if (!userId) return false;
    if (this.areUsersFamilyConnected(room.hostId, userId)) return true;
    return room.participants.some(
      (p) => !p.isBot && this.areUsersFamilyConnected(p.userId, userId)
    );
  }
}

export const store = new PlatformStore();

export function canUserSeeRoom(
  r: Pick<
    GameRoom,
    'isPublic' | 'entryFeeUsdt' | 'participants' | 'approvedUserIds' | 'hostId' | 'lifecycle' | 'maxPlayers' | 'tournamentId'
  >,
  user: UserProfile | null,
  privateCode?: string
): boolean {
  const isPaid = Boolean(r.entryFeeUsdt && r.entryFeeUsdt > 0);
  if (isPaid) {
    // STRICT: visitors, guests, and free members NEVER see paid private rooms
    if (!user || user.isGuest || (user.subscription !== 'premium' && user.role !== 'admin')) {
      return false;
    }
    if (user.role === 'admin') return true;
    if (r.hostId === user.id || r.participants.some((p) => p.userId === user.id)) return true;
    if (r.approvedUserIds?.includes(user.id)) return true;
    // Open Pro Paid Table: visible to active Hive Pro members while seats are open before match start
    const isOpenForPro =
      (r.lifecycle === 'WAITING_FOR_PLAYERS' ||
        r.lifecycle === 'PLAYERS_JOINING' ||
        r.lifecycle === 'READY_CHECK') &&
      r.participants.length < r.maxPlayers;
    return isOpenForPro;
  }
  if (r.isPublic) return true;
  if (user?.role === 'admin') return true;
  if (user && (r.hostId === user.id || r.participants.some((p) => p.userId === user.id))) return true;
  if (user && !user.isGuest && store.isUserFamilyMemberOfRoom(r, user.id)) return true;
  if (r.tournamentId && privateCode) {
    const t = store.tournaments.get(r.tournamentId);
    if (t?.privateCode && t.privateCode === privateCode) return true;
  }
  return false;
}

export function sanitizeRoomForViewer(
  r: GameRoom,
  user: UserProfile | null,
  viewerCount?: number
): GameRoom {
  const isHostOrAdmin = Boolean(user && (user.role === 'admin' || r.hostId === user.id));
  const filteredRequests = isHostOrAdmin
    ? r.joinRequests || []
    : user
    ? (r.joinRequests || []).filter((req) => req.userId === user.id)
    : [];
  const filteredApproved = isHostOrAdmin
    ? r.approvedUserIds || []
    : user && r.approvedUserIds?.includes(user.id)
    ? [user.id]
    : [];
  return {
    ...r,
    viewerCount: typeof viewerCount === 'number' ? viewerCount : r.viewerCount,
    joinRequests: filteredRequests,
    approvedUserIds: filteredApproved,
    gameState: undefined,
  };
}
