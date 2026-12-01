import express from 'express';
import http from 'http';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import 'dotenv/config';
import type {
  AdminAnnouncement,
  AdminTeamMember,
  AnnouncementPriority,
  CmsPage,
  CryptoCurrency,
  FamilyMember,
  FamilyRelationship,
  GameDefinition,
  LudoPlayMode,
  LudoTimeMode,
  NotificationAudience,
  PaymentPlanId,
  PaymentTransaction,
  PlatformType,
  ProPlayerSummary,
  RoomJoinRequest,
  SocialPlayerView,
  Tournament,
  UsdtChainId,
  UsdtTransferRecord,
  UsdtWallet,
  UserProfile,
} from './src/types/platform.ts';
import { computePlayerRanking } from './src/utils/ranking.ts';
import {
  ACHIEVEMENT_DEFS,
  ADMIN_TREASURY_ID,
  canUserSeeRoom,
  COSMETIC_CATALOG,
  CRYPTO_USD_RATES,
  DEFAULT_WALLET_PROMO,
  getChainMeta,
  hashPassword,
  PAYMENT_PLANS,
  roundUsdt,
  sanitizeRoomForViewer,
  sanitizeWalletPromoUrl,
  store,
  USDT_SUPPORTED_CHAINS,
  verifyPassword,
} from './server/store.ts';
import {
  attachWebSocketServer,
  broadcastRoomsSnapshot,
  broadcastToAdmins,
  broadcastToAll,
  broadcastToPlayers,
  broadcastToRoom,
  broadcastToUser,
  broadcastTournamentsSnapshot,
  closeRoomOnServer,
  createRoomOnServer,
  finalizeRoomMatch,
  getEffectivePlayTimeSec,
  getLiveActiveStats,
  getRoomViewerCount,
} from './server/ws.ts';
import {
  createLudoState,
  createSnakeArenaState,
  createTicTacToeState,
} from './server/games/engines.ts';
import {
  buildExplorerTxUrl,
  verifyUsdtTransactionOnChain,
} from './server/blockchainVerifier.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// Auto-schedule state persistence (local JSON + Supabase PostgreSQL) on successful mutating API calls
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    res.on('finish', () => {
      if (res.statusCode < 400) {
        store.scheduleSave();
      }
    });
  }
  next();
});

// Baseline HTTP security headers (iframe-compatible)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  if (IS_PROD) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Sliding-window rate limiter for auth, password reset, and payment endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function createRateLimiter(maxRequests: number, windowMs: number, bucketPrefix: string) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
    const key = `${bucketPrefix}:${ip}`;
    const now = Date.now();
    const existing = rateBuckets.get(key);
    if (!existing || now > existing.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      if (rateBuckets.size > 5000) {
        for (const [k, v] of rateBuckets.entries()) {
          if (now > v.resetAt) rateBuckets.delete(k);
        }
      }
      next();
      return;
    }
    if (existing.count >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    existing.count += 1;
    next();
  };
}

const authRateLimit = createRateLimiter(30, 60_000, 'auth');
const paymentRateLimit = createRateLimiter(20, 60_000, 'pay');
app.use(
  [
    '/api/auth/login',
    '/api/auth/register',
    '/api/auth/forgot-password',
    '/api/auth/reset-password',
    '/api/auth/claim-admin',
    '/api/admin/claim',
  ],
  authRateLimit
);

function constantTimeCompare(aStr: string, bStr: string): boolean {
  const a = Buffer.from(aStr, 'utf8');
  const b = Buffer.from(bStr, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const SESSION_COOKIE_NAME = 'playhive_session';

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function setSessionCookie(res: express.Response, token: string) {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_PROD,
    path: '/',
    maxAge: 1000 * 60 * 60 * 24 * 7,
  });
}

function clearSessionCookie(res: express.Response) {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_PROD,
    path: '/',
  });
}

// Attach bearer token or HttpOnly session cookie user
function getAuthUser(req: express.Request): UserProfile | null {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    const byHeader = store.getUserByToken(token);
    if (byHeader) return byHeader;
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  return cookieToken ? store.getUserByToken(cookieToken) : null;
}

function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  const user = getAuthUser(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (user.status !== 'active') {
    res.status(403).json({ error: `Account is ${user.status}` });
    return;
  }
  (req as express.Request & { authUser: UserProfile }).authUser = user;
  next();
}

function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  const user = getAuthUser(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (user.status !== 'active') {
    res.status(403).json({ error: `Account is ${user.status}` });
    return;
  }
  if (user.role !== 'admin') {
    res.status(403).json({ error: 'Admin privileges required' });
    return;
  }
  (req as express.Request & { authUser: UserProfile }).authUser = user;
  next();
}

const regionNames =
  typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames(['en'], { type: 'region' })
    : null;

function countryNameFromCode(code: string): string | null {
  const clean = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(clean) || clean === 'XX' || clean === 'ZZ') return null;
  try {
    return regionNames?.of(clean) || clean;
  } catch {
    return clean;
  }
}

function resolveUserCountry(req: express.Request, explicitCountry?: unknown): string {
  if (typeof explicitCountry === 'string') {
    const trimmed = explicitCountry.trim().slice(0, 60);
    if (trimmed) {
      if (/^[A-Za-z]{2}$/.test(trimmed)) {
        return countryNameFromCode(trimmed) || trimmed;
      }
      return trimmed;
    }
  }
  const geoHeaders = [
    req.headers['x-appengine-country'],
    req.headers['cf-ipcountry'],
    req.headers['x-vercel-ip-country'],
    req.headers['x-country-code'],
  ];
  for (const h of geoHeaders) {
    if (typeof h === 'string' && h.trim()) {
      const resolved = countryNameFromCode(h);
      if (resolved) return resolved;
    }
  }
  const acceptLang = String(req.headers['accept-language'] || '');
  const match = acceptLang.match(/[a-z]{2,3}-([A-Za-z]{2})\b/);
  if (match?.[1]) {
    const resolved = countryNameFromCode(match[1]);
    if (resolved) return resolved;
  }
  return 'Global';
}

function pushUserNotification(params: {
  recipientUserId: string;
  category: 'announcement' | 'invite' | 'friend' | 'tournament' | 'match' | 'moderation' | 'system';
  priority?: AnnouncementPriority;
  title: string;
  message: string;
  createdByName?: string;
  targetView?: 'arcade' | 'rooms' | 'tournaments' | 'social' | 'profile' | 'admin';
  meta?: Record<string, unknown>;
}) {
  const notif = store.createNotification({
    audience: 'user',
    ...params,
  });
  if (params.recipientUserId === 'all') {
    broadcastToPlayers('notification:new', { ...notif, isRead: false });
  } else {
    broadcastToUser(params.recipientUserId, 'notification:new', { ...notif, isRead: false });
  }
  return notif;
}

function pushAdminNotification(params: {
  category: 'announcement' | 'invite' | 'friend' | 'tournament' | 'match' | 'moderation' | 'system';
  priority?: AnnouncementPriority;
  title: string;
  message: string;
  createdByName?: string;
  targetView?: 'arcade' | 'rooms' | 'tournaments' | 'social' | 'profile' | 'admin';
  meta?: Record<string, unknown>;
}) {
  const notif = store.createNotification({
    audience: 'admin',
    recipientUserId: 'admin',
    ...params,
  });
  broadcastToAdmins('notification:new', { ...notif, isRead: false });
  return notif;
}

// ==========================================
// 1. IDENTITY & AUTHENTICATION
// ==========================================

app.post('/api/auth/register', (req, res) => {
  if (!store.seoSettings.allowRegistration) {
    res.status(403).json({ error: 'Registration is currently disabled by administrator' });
    return;
  }
  const username = String(req.body?.username || '').trim().slice(0, 24);
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 32) : '';
  const password = String(req.body?.password || '');
  const platform = (['web', 'android', 'desktop'].includes(req.body?.platform)
    ? req.body.platform
    : 'web') as PlatformType;

  if (!username || username.length < 2) {
    res.status(400).json({ error: 'Username must be at least 2 characters' });
    return;
  }
  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'Valid email is required' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters' });
    return;
  }
  if (store.credentials.has(email) || store.findCredentialsByIdentifier(username)) {
    res.status(409).json({ error: 'User ID or email is already registered' });
    return;
  }
  if (phone) {
    const normPhone = store.normalizePhone(phone);
    const phoneInUse = Array.from(store.users.values()).some(
      (u) => u.phone && store.normalizePhone(u.phone) === normPhone
    );
    if (phoneInUse) {
      res.status(409).json({ error: 'Phone number is already registered to another account' });
      return;
    }
  }

  const userId = `usr_${crypto.randomBytes(6).toString('hex')}`;
  const { hash, salt } = hashPassword(password);
  store.credentials.set(email, { userId, username, email, passwordHash: hash, salt });

  const today = new Date().toISOString().slice(0, 10);
  const country = resolveUserCountry(req, req.body?.country);
  const user: UserProfile = {
    id: userId,
    username,
    email,
    ...(phone ? { phone } : {}),
    authProvider: 'local',
    isGuest: false,
    role: 'player',
    status: 'active',
    avatarId: 'bee_ace',
    bio: 'Ready to play across the Hive.',
    platform,
    xp: 50,
    level: 1,
    coins: 200,
    subscription: 'free',
    cosmeticsOwned: ['frame_honeycomb'],
    equippedFrame: 'frame_honeycomb',
    stats: { matchesPlayed: 0, wins: 0, losses: 0, draws: 0, winStreak: 0, bestStreak: 0 },
    achievements: [],
    lastDailyClaimAt: null,
    createdAt: Date.now(),
    onlineStatus: 'online',
    country,
    totalPlayTimeSec: 0,
    lastActiveAt: Date.now(),
    sessionCount: 1,
    activeDates: [today],
    isRetained: false,
  };
  store.users.set(userId, user);
  pushAdminNotification({
    category: 'system',
    priority: 'info',
    title: 'New Player Registered',
    message: `${user.username} (${country}) created a Play Hive account.`,
    targetView: 'admin',
  });
  pushUserNotification({
    recipientUserId: user.id,
    category: 'system',
    priority: 'info',
    title: 'Welcome to Play Hive!',
    message: 'Your player account is ready. Join a room, add friends, or climb the ranks!',
    targetView: 'arcade',
  });
  const token = store.createToken(userId);
  store.saveNow();
  setSessionCookie(res, token);
  res.json({ token, user: store.serializeUserWithProtection(user) });
});

app.post('/api/auth/login', (req, res) => {
  const identifier = String(req.body?.identifier || req.body?.email || '').trim();
  const password = String(req.body?.password || '');
  const normId = identifier.toLowerCase();

  if (!normId || !password) {
    res.status(400).json({ error: 'User ID / email and password are required' });
    return;
  }

  // 1. Check env-configured admin credentials (ADMIN_ID + ADMIN_PASSCODE)
  if (store.hasEnvAdminPasscode() && normId === store.getEnvAdminId()) {
    const expected = process.env.ADMIN_PASSCODE!.trim();
    const a = Buffer.from(password);
    const b = Buffer.from(expected);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      const envAdminId = store.getEnvAdminId();
      let adminUser = store.users.get('admin_root');
      if (!adminUser) {
        adminUser = {
          id: 'admin_root',
          username: envAdminId.includes('@') ? 'PlayHiveAdmin' : envAdminId,
          ...(envAdminId.includes('@') ? { email: envAdminId } : {}),
          isGuest: false,
          role: 'admin',
          status: 'active',
          avatarId: 'bee_queen',
          bio: 'Play Hive Administrator',
          platform: 'web',
          xp: 1000,
          level: 5,
          coins: 5000,
          subscription: 'premium',
          cosmeticsOwned: ['frame_honeycomb', 'frame_royal_hive'],
          equippedFrame: 'frame_royal_hive',
          stats: { matchesPlayed: 0, wins: 0, losses: 0, draws: 0, winStreak: 0, bestStreak: 0 },
          achievements: [],
          lastDailyClaimAt: null,
          createdAt: Date.now(),
          onlineStatus: 'online',
        };
        store.users.set(adminUser.id, adminUser);
      } else if (envAdminId.includes('@') && !adminUser.email) {
        adminUser.email = envAdminId;
      }
      adminUser.onlineStatus = 'online';
      store.recordUserSession(adminUser, resolveUserCountry(req, req.body?.country));
      const token = store.createToken(adminUser.id);
      store.saveNow();
      setSessionCookie(res, token);
      res.json({ token, user: store.serializeUserWithProtection(adminUser) });
      return;
    }
  }

  // 2. Check claimed first-run admin account
  if (store.adminAccount) {
    const adminUser = store.users.get(store.adminAccount.userId);
    const matchesAdmin =
      normId === store.adminAccount.adminId.toLowerCase() ||
      normId === store.adminAccount.userId.toLowerCase() ||
      (adminUser?.email && normId === adminUser.email.toLowerCase()) ||
      (adminUser?.username && normId === adminUser.username.toLowerCase());
    if (matchesAdmin) {
      if (!verifyPassword(password, store.adminAccount.passwordHash, store.adminAccount.salt)) {
        res.status(401).json({ error: 'Invalid credentials' });
        return;
      }
      if (adminUser) {
        adminUser.onlineStatus = 'online';
        store.recordUserSession(adminUser, resolveUserCountry(req, req.body?.country));
        const token = store.createToken(adminUser.id);
        store.saveNow();
        setSessionCookie(res, token);
        res.json({ token, user: store.serializeUserWithProtection(adminUser) });
        return;
      }
    }
  } else if (store.adminClaimHash && normId === 'admin') {
    // Support signing in as 'admin' using the claimed admin passcode when promoted in-app
    if (verifyPassword(password, store.adminClaimHash.hash, store.adminClaimHash.salt)) {
      const promotedAdmin = Array.from(store.users.values()).find(
        (u) => u.role === 'admin' && u.status === 'active'
      );
      if (promotedAdmin) {
        promotedAdmin.onlineStatus = 'online';
        store.recordUserSession(promotedAdmin, resolveUserCountry(req, req.body?.country));
        const token = store.createToken(promotedAdmin.id);
        store.saveNow();
        setSessionCookie(res, token);
        res.json({ token, user: store.serializeUserWithProtection(promotedAdmin) });
        return;
      }
    }
  }

  // 3. Standard player / user credentials lookup (by User ID, username, or email)
  const creds = store.findCredentialsByIdentifier(identifier);
  if (!creds) {
    res.status(401).json({ error: 'Invalid User ID or password' });
    return;
  }
  if (!creds.passwordHash || !creds.salt) {
    res.status(401).json({
      error: 'This account uses Google Sign-In. Use Continue with Google or Forgot Password to set a password.',
    });
    return;
  }
  if (!verifyPassword(password, creds.passwordHash, creds.salt)) {
    res.status(401).json({ error: 'Invalid User ID or password' });
    return;
  }
  const user = store.users.get(creds.userId);
  if (!user) {
    res.status(404).json({ error: 'User profile not found' });
    return;
  }
  if (user.status !== 'active') {
    res.status(403).json({ error: `Account is ${user.status}` });
    return;
  }
  user.onlineStatus = 'online';
  store.recordUserSession(user, resolveUserCountry(req, req.body?.country));
  const token = store.createToken(user.id);
  store.saveNow();
  setSessionCookie(res, token);
  res.json({ token, user: store.serializeUserWithProtection(user) });
});

app.post('/api/auth/claim-admin', (req, res) => {
  if (store.isAdminClaimed()) {
    res.status(409).json({ error: 'Admin account is already claimed. Sign in with your Admin ID and password.' });
    return;
  }
  const adminId = String(req.body?.adminId || '').trim().slice(0, 80);
  const password = String(req.body?.password || '');
  if (adminId.length < 2) {
    res.status(400).json({ error: 'Admin User ID must be at least 2 characters' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters' });
    return;
  }
  if (store.findCredentialsByIdentifier(adminId)) {
    res.status(409).json({ error: 'That User ID or email is already in use. Choose another Admin ID.' });
    return;
  }

  const userId = 'admin_claimed';
  const { hash, salt } = hashPassword(password);
  store.adminAccount = { userId, adminId, passwordHash: hash, salt };
  store.adminClaimHash = { hash, salt };

  const adminEmail = adminId.includes('@') ? adminId.toLowerCase() : undefined;
  const credKey = adminEmail || `${adminId.toLowerCase()}@admin.playhive`;
  store.credentials.set(credKey, {
    userId,
    username: adminId,
    email: adminEmail || credKey,
    passwordHash: hash,
    salt,
  });

  const adminUser: UserProfile = {
    id: userId,
    username: adminId,
    ...(adminEmail ? { email: adminEmail } : {}),
    authProvider: 'local',
    isGuest: false,
    role: 'admin',
    status: 'active',
    avatarId: 'bee_queen',
    bio: 'Play Hive Administrator',
    platform: 'web',
    xp: 500,
    level: 3,
    coins: 2500,
    subscription: 'premium',
    cosmeticsOwned: ['frame_honeycomb', 'frame_royal_hive'],
    equippedFrame: 'frame_royal_hive',
    stats: { matchesPlayed: 0, wins: 0, losses: 0, draws: 0, winStreak: 0, bestStreak: 0 },
    achievements: [],
    lastDailyClaimAt: null,
    createdAt: Date.now(),
    onlineStatus: 'online',
    country: resolveUserCountry(req, req.body?.country),
    totalPlayTimeSec: 0,
    lastActiveAt: Date.now(),
    sessionCount: 1,
    activeDates: [new Date().toISOString().slice(0, 10)],
    isRetained: false,
  };
  store.users.set(userId, adminUser);
  const token = store.createToken(userId);
  store.saveNow();
  setSessionCookie(res, token);
  res.json({ token, user: store.serializeUserWithProtection(adminUser) });
});

app.post('/api/auth/guest', (req, res) => {
  if (!store.seoSettings.allowGuestPlay) {
    res.status(403).json({ error: 'Guest play is disabled by administrator' });
    return;
  }
  const customName = String(req.body?.username || '').trim().slice(0, 18);
  const platform = (['web', 'android', 'desktop'].includes(req.body?.platform)
    ? req.body.platform
    : 'web') as PlatformType;
  const tag = Math.floor(1000 + Math.random() * 9000);
  const username = customName || `BeeGuest_${tag}`;
  const userId = `gst_${crypto.randomBytes(6).toString('hex')}`;

  const user: UserProfile = {
    id: userId,
    username,
    isGuest: true,
    role: 'player',
    status: 'active',
    avatarId: 'bee_rookie',
    bio: 'Quick-play guest challenger.',
    platform,
    xp: 0,
    level: 1,
    coins: 100,
    subscription: 'free',
    cosmeticsOwned: ['frame_honeycomb'],
    equippedFrame: 'frame_honeycomb',
    stats: { matchesPlayed: 0, wins: 0, losses: 0, draws: 0, winStreak: 0, bestStreak: 0 },
    achievements: [],
    lastDailyClaimAt: null,
    createdAt: Date.now(),
    onlineStatus: 'online',
    country: resolveUserCountry(req, req.body?.country),
    totalPlayTimeSec: 0,
    lastActiveAt: Date.now(),
    sessionCount: 1,
    activeDates: [new Date().toISOString().slice(0, 10)],
    isRetained: false,
  };
  store.users.set(userId, user);
  const token = store.createToken(userId);
  setSessionCookie(res, token);
  res.json({ token, user: store.serializeUserWithProtection(user) });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  res.json({ user: store.serializeUserWithProtection(user) });
});

app.post('/api/auth/logout', (req, res) => {
  const auth = req.headers.authorization || '';
  const cookies = parseCookies(req.headers.cookie);
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : cookies[SESSION_COOKIE_NAME];
  if (token) {
    const user = store.getUserByToken(token);
    if (user) user.onlineStatus = 'offline';
    store.sessions.delete(token);
    store.scheduleSave();
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

// Health probe (used by PWA offline/online auto-detector, never cached)
app.get('/api/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const pInfo = store.getPersistenceInfo();
  res.json({
    ok: true,
    ts: Date.now(),
    persistence: pInfo.backend,
    supabaseConfigured: pInfo.supabase.configured,
  });
});

// Forgot Password & Reset Password
app.post('/api/auth/forgot-password', (req, res) => {
  const identifier = String(req.body?.identifier || '').trim();
  if (!identifier) {
    res.status(400).json({ error: 'Enter your registered email or User ID' });
    return;
  }

  const creds = store.findCredentialsByIdentifier(identifier);
  if (!creds) {
    res.json({
      ok: true,
      message: 'If an account matches that email or User ID, a verification code has been prepared.',
    });
    return;
  }

  const code = String(crypto.randomInt(100000, 999999));
  const codeHash = crypto.createHash('sha256').update(`${code}:${creds.userId}`).digest('hex');
  const emailKey = creds.email.toLowerCase();
  store.passwordResets.set(emailKey, {
    userId: creds.userId,
    email: emailKey,
    codeHash,
    expiresAt: Date.now() + 15 * 60 * 1000,
    attempts: 0,
  });

  const payload: { ok: boolean; message: string; previewCode?: string } = {
    ok: true,
    message: `Verification code sent for ${creds.username}. Enter the 6-digit code and your new password.`,
  };
  // In preview/dev without SMTP mail server configured (or when explicitly enabled), surface preview code
  if ((process.env.ALLOW_RESET_PREVIEW === 'true' || !IS_PROD) && !process.env.SMTP_HOST) {
    payload.previewCode = code;
  }
  res.json(payload);
});

app.post('/api/auth/reset-password', (req, res) => {
  const identifier = String(req.body?.identifier || '').trim();
  const code = String(req.body?.code || '').trim();
  const newPassword = String(req.body?.newPassword || '');

  if (!identifier || !code) {
    res.status(400).json({ error: 'Email / User ID and 6-digit verification code are required' });
    return;
  }
  if (newPassword.length < 6) {
    res.status(400).json({ error: 'New password must be at least 6 characters' });
    return;
  }

  const creds = store.findCredentialsByIdentifier(identifier);
  if (!creds) {
    res.status(400).json({ error: 'Invalid or expired verification code' });
    return;
  }
  const emailKey = creds.email.toLowerCase();
  const rec = store.passwordResets.get(emailKey);
  if (!rec || Date.now() > rec.expiresAt) {
    store.passwordResets.delete(emailKey);
    res.status(400).json({ error: 'Verification code expired. Please request a new code.' });
    return;
  }
  if (rec.attempts >= 5) {
    store.passwordResets.delete(emailKey);
    res.status(429).json({ error: 'Too many invalid attempts. Please request a new code.' });
    return;
  }

  const submittedHash = crypto.createHash('sha256').update(`${code}:${creds.userId}`).digest('hex');
  const a = Buffer.from(submittedHash, 'hex');
  const b = Buffer.from(rec.codeHash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    rec.attempts += 1;
    res.status(400).json({ error: 'Invalid verification code' });
    return;
  }

  store.passwordResets.delete(emailKey);
  const { hash, salt } = hashPassword(newPassword);
  creds.passwordHash = hash;
  creds.salt = salt;
  if (store.adminAccount && store.adminAccount.userId === creds.userId) {
    store.adminAccount.passwordHash = hash;
    store.adminAccount.salt = salt;
  }

  const user = store.users.get(creds.userId);
  if (!user) {
    res.status(404).json({ error: 'User profile not found' });
    return;
  }
  if (user.status !== 'active') {
    res.status(403).json({ error: `Account is ${user.status}` });
    return;
  }

  store.invalidateUserSessions(user.id);
  user.onlineStatus = 'online';
  const token = store.createToken(user.id);
  store.saveNow();
  setSessionCookie(res, token);
  res.json({ ok: true, token, user: store.serializeUserWithProtection(user) });
});

// Google OAuth 2.0 Sign-Up & Login
function resolveAllowedOrigin(rawOrigin: string, req: express.Request): string {
  const appEnvUrl = (process.env.APP_URL || '').trim();
  const reqProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const reqHost = req.get('host') || `localhost:${PORT}`;
  const fallbackOrigin =
    appEnvUrl && /^https?:\/\//i.test(appEnvUrl) ? new URL(appEnvUrl).origin : `${reqProto}://${reqHost}`;

  const extraAllowedOrigins = new Set(
    [
      appEnvUrl,
      process.env.RENDER_EXTERNAL_URL || '',
      ...(process.env.ALLOWED_ORIGINS || '').split(','),
    ]
      .map((item) => item.trim())
      .filter((item) => /^https?:\/\//i.test(item))
      .map((item) => {
        try {
          return new URL(item).origin;
        } catch {
          return '';
        }
      })
      .filter(Boolean)
  );

  if (!rawOrigin) return fallbackOrigin;
  try {
    const parsed = new URL(rawOrigin);
    const host = parsed.hostname.toLowerCase();
    const isAllowed =
      (parsed.protocol === 'https:' && host.endsWith('.run.app')) ||
      ((parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        (host === 'localhost' || host === '127.0.0.1')) ||
      extraAllowedOrigins.has(parsed.origin) ||
      parsed.host === reqHost;
    return isAllowed ? parsed.origin : fallbackOrigin;
  } catch {
    return fallbackOrigin;
  }
}

app.get('/api/auth/google/status', (_req, res) => {
  const eff = store.getEffectiveGoogleAuth();
  res.json({
    enabled: eff.enabled,
    configured: eff.configured,
    allowSignup: eff.allowSignup,
  });
});

app.get('/api/auth/google/url', (req, res) => {
  const eff = store.getEffectiveGoogleAuth();
  if (!eff.enabled || !eff.configured) {
    res.status(400).json({
      error: 'Google Sign-In is not enabled or configured yet. Configure it in Admin Console -> Google Auth.',
    });
    return;
  }
  const origin = resolveAllowedOrigin(String(req.query.origin || ''), req);
  const redirectUri = `${origin}/api/auth/google/callback`;
  const platform = (['web', 'android', 'desktop'].includes(String(req.query.platform || ''))
    ? String(req.query.platform)
    : 'web') as PlatformType;
  const mode = req.query.mode === 'register' ? 'register' : 'login';
  const flow = req.query.flow === 'redirect' ? 'redirect' : 'popup';

  const state = crypto.randomBytes(24).toString('hex');
  store.oauthStates.set(state, {
    redirectUri,
    origin,
    platform,
    mode,
    flow,
    expiresAt: Date.now() + 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: eff.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    access_type: 'online',
    prompt: 'select_account',
  });

  res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`, redirectUri });
});

app.get(['/api/auth/google/callback', '/api/auth/google/callback/'], async (req, res) => {
  const sendPopupHtml = (
    payload: { type: 'PLAYHIVE_GOOGLE_AUTH'; ok: boolean; exchangeCode?: string; error?: string },
    targetOrigin?: string,
    flow: 'popup' | 'redirect' = 'popup'
  ) => {
    const baseRedirect = targetOrigin && targetOrigin !== '*' ? targetOrigin.replace(/\/+$/, '') : '';
    const redirectFallbackUrl = payload.ok && payload.exchangeCode
      ? `${baseRedirect}/?google_exchange=${encodeURIComponent(payload.exchangeCode)}`
      : `${baseRedirect}/?google_error=${encodeURIComponent(payload.error || 'Google sign-in was cancelled or failed.')}`;

    if (flow === 'redirect') {
      res.redirect(302, redirectFallbackUrl);
      return;
    }

    const safePayloadJson = JSON.stringify(payload).replace(/</g, '\\u003c');
    const safeTargetOrigin = JSON.stringify(targetOrigin || '*').replace(/</g, '\\u003c');
    const safeRedirectUrl = JSON.stringify(redirectFallbackUrl).replace(/</g, '\\u003c');
    const statusText = payload.ok
      ? 'Google sign-in complete. Returning to Play Hive...'
      : String(payload.error || 'Google sign-in was cancelled or failed.')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
    res.status(200).type('html').send(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>Play Hive — Google Sign-In</title></head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#071127;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
  <div style="max-width:360px;background:#0D1A38;border:1px solid rgba(255,255,255,0.12);border-radius:16px;padding:24px;">
    <h2 style="margin:0 0 8px;font-size:18px;color:#fbbf24;">Play Hive Authentication</h2>
    <p style="margin:0;font-size:14px;color:#cbd5e1;">${statusText}</p>
  </div>
  <script>
    (function () {
      var payload = ${safePayloadJson};
      var origin = ${safeTargetOrigin};
      var fallbackUrl = ${safeRedirectUrl};
      if (window.opener) {
        if (origin && origin !== '*') {
          window.opener.postMessage(payload, origin);
        } else if (!payload.ok) {
          window.opener.postMessage({ type: 'PLAYHIVE_GOOGLE_AUTH', ok: false, error: payload.error || 'Authentication failed.' }, '*');
        }
        window.close();
        setTimeout(function () {
          window.location.href = fallbackUrl;
        }, 400);
      } else {
        window.location.href = fallbackUrl;
      }
    })();
  </script>
</body>
</html>`);
  };

  const oauthError = String(req.query.error || '').trim();
  const state = String(req.query.state || '').trim();
  const code = String(req.query.code || '').trim();

  const stateRecord = state ? store.oauthStates.get(state) : undefined;
  if (state) store.oauthStates.delete(state);

  const callbackFlow = stateRecord?.flow === 'redirect' ? 'redirect' : 'popup';

  if (oauthError) {
    sendPopupHtml({ type: 'PLAYHIVE_GOOGLE_AUTH', ok: false, error: 'Google authorization was cancelled.' }, stateRecord?.origin, callbackFlow);
    return;
  }
  if (!stateRecord || Date.now() > stateRecord.expiresAt || !code) {
    sendPopupHtml({ type: 'PLAYHIVE_GOOGLE_AUTH', ok: false, error: 'Invalid or expired OAuth state.' }, stateRecord?.origin, callbackFlow);
    return;
  }

  const eff = store.getEffectiveGoogleAuth();
  if (!eff.enabled || !eff.configured) {
    sendPopupHtml({ type: 'PLAYHIVE_GOOGLE_AUTH', ok: false, error: 'Google Sign-In is disabled.' }, stateRecord.origin, callbackFlow);
    return;
  }

  try {
    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: eff.clientId,
        client_secret: eff.clientSecret,
        redirect_uri: stateRecord.redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    });
    const tokenJson = (await tokenResp.json()) as { access_token?: string; error?: string; error_description?: string };
    if (!tokenResp.ok || !tokenJson.access_token) {
      sendPopupHtml(
        {
          type: 'PLAYHIVE_GOOGLE_AUTH',
          ok: false,
          error: tokenJson.error_description || 'Could not exchange Google authorization code.',
        },
        stateRecord.origin,
        callbackFlow
      );
      return;
    }

    const userInfoResp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    const profile = (await userInfoResp.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    const email = String(profile.email || '').trim().toLowerCase();
    const googleId = String(profile.sub || '').trim();
    if (!userInfoResp.ok || !email || !googleId || profile.email_verified === false) {
      sendPopupHtml(
        { type: 'PLAYHIVE_GOOGLE_AUTH', ok: false, error: 'Verified Google email address is required.' },
        stateRecord.origin,
        callbackFlow
      );
      return;
    }

    let user: UserProfile | undefined =
      Array.from(store.users.values()).find((u) => u.googleId === googleId) || undefined;
    if (!user) {
      const existingCreds = store.credentials.get(email);
      if (existingCreds) {
        user = store.users.get(existingCreds.userId);
      }
    }

    if (user) {
      if (user.status !== 'active') {
        sendPopupHtml(
          { type: 'PLAYHIVE_GOOGLE_AUTH', ok: false, error: `Account is ${user.status}.` },
          stateRecord.origin,
          callbackFlow
        );
        return;
      }
      user.googleId = googleId;
      user.onlineStatus = 'online';
      store.recordUserSession(user, resolveUserCountry(req));
      const creds = store.credentials.get(email);
      if (creds && !creds.googleId) creds.googleId = googleId;
    } else {
      if (!store.seoSettings.allowRegistration || !eff.allowSignup) {
        sendPopupHtml(
          { type: 'PLAYHIVE_GOOGLE_AUTH', ok: false, error: 'Google account sign-up is currently disabled by administrator.' },
          stateRecord.origin,
          callbackFlow
        );
        return;
      }

      const rawBase = String(profile.name || email.split('@')[0] || 'BeePlayer')
        .replace(/[^a-zA-Z0-9_ ]/g, '')
        .trim()
        .slice(0, 18);
      let candidateName = rawBase.length >= 2 ? rawBase : `Bee_${crypto.randomBytes(2).toString('hex')}`;
      if (store.findCredentialsByIdentifier(candidateName)) {
        candidateName = `${candidateName.slice(0, 15)}_${Math.floor(100 + Math.random() * 900)}`;
      }

      const userId = `usr_${crypto.randomBytes(6).toString('hex')}`;
      store.credentials.set(email, {
        userId,
        username: candidateName,
        email,
        googleId,
      });

      const country = resolveUserCountry(req);
      user = {
        id: userId,
        username: candidateName,
        email,
        authProvider: 'google',
        googleId,
        isGuest: false,
        role: 'player',
        status: 'active',
        avatarId: 'bee_ace',
        bio: 'Signed in with Google on Play Hive.',
        platform: stateRecord.platform,
        xp: 50,
        level: 1,
        coins: 200,
        subscription: 'free',
        cosmeticsOwned: ['frame_honeycomb'],
        equippedFrame: 'frame_honeycomb',
        stats: { matchesPlayed: 0, wins: 0, losses: 0, draws: 0, winStreak: 0, bestStreak: 0 },
        achievements: [],
        lastDailyClaimAt: null,
        createdAt: Date.now(),
        onlineStatus: 'online',
        country,
        totalPlayTimeSec: 0,
        lastActiveAt: Date.now(),
        sessionCount: 1,
        activeDates: [new Date().toISOString().slice(0, 10)],
        isRetained: false,
      };
      store.users.set(userId, user);
      pushAdminNotification({
        category: 'system',
        priority: 'info',
        title: 'New Google Sign-Up',
        message: `${user.username} (${country}) signed up via Google OAuth.`,
        targetView: 'admin',
      });
    }

    const exchangeCode = crypto.randomBytes(24).toString('hex');
    store.googleExchangeCodes.set(exchangeCode, {
      userId: user.id,
      expiresAt: Date.now() + 60 * 1000,
    });
    sendPopupHtml({ type: 'PLAYHIVE_GOOGLE_AUTH', ok: true, exchangeCode }, stateRecord.origin, callbackFlow);
  } catch {
    sendPopupHtml(
      { type: 'PLAYHIVE_GOOGLE_AUTH', ok: false, error: 'Unexpected error communicating with Google OAuth.' },
      stateRecord.origin,
      callbackFlow
    );
  }
});

app.post('/api/auth/google/exchange', (req, res) => {
  const exchangeCode = String(req.body?.exchangeCode || '').trim();
  if (!exchangeCode) {
    res.status(400).json({ error: 'Exchange code required' });
    return;
  }
  const rec = store.googleExchangeCodes.get(exchangeCode);
  store.googleExchangeCodes.delete(exchangeCode);
  if (!rec || Date.now() > rec.expiresAt) {
    res.status(400).json({ error: 'Google login session expired. Please try again.' });
    return;
  }
  const user = store.users.get(rec.userId);
  if (!user || user.status !== 'active') {
    res.status(403).json({ error: 'Account unavailable' });
    return;
  }
  user.onlineStatus = 'online';
  if (req.body?.country) {
    const resolved = resolveUserCountry(req, req.body.country);
    if (!user.country || user.country === 'Global') user.country = resolved;
  }
  const token = store.createToken(user.id);
  store.saveNow();
  setSessionCookie(res, token);
  res.json({ token, user: store.serializeUserWithProtection(user) });
});

// Admin claim & verification (secure-by-default bootstrap)
app.get('/api/admin/claim-status', (req, res) => {
  const user = getAuthUser(req);
  res.json({
    claimed: store.isAdminClaimed(),
    envConfigured: store.hasEnvAdminPasscode(),
    isAdmin: user?.role === 'admin',
  });
});

app.post('/api/admin/claim', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const passcode = String(req.body?.passcode || '');
  if (passcode.length < 6) {
    res.status(400).json({ error: 'Admin passcode must be at least 6 characters' });
    return;
  }

  // If ADMIN_PASSCODE env var is configured, verify strictly against it
  if (store.hasEnvAdminPasscode()) {
    const expected = process.env.ADMIN_PASSCODE!.trim();
    const a = Buffer.from(passcode);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(403).json({ error: 'Invalid admin passcode' });
      return;
    }
    user.role = 'admin';
    store.saveNow();
    res.json({ ok: true, user: store.serializeUserWithProtection(user) });
    return;
  }

  // First-run claim when no env passcode is set
  if (!store.adminClaimHash) {
    store.adminClaimHash = hashPassword(passcode);
    user.role = 'admin';
    store.saveNow();
    res.json({ ok: true, user: store.serializeUserWithProtection(user), firstClaim: true });
    return;
  }

  // Verify against previously claimed hash
  if (!verifyPassword(passcode, store.adminClaimHash.hash, store.adminClaimHash.salt)) {
    res.status(403).json({ error: 'Invalid admin passcode' });
    return;
  }
  user.role = 'admin';
  store.saveNow();
  res.json({ ok: true, user: store.serializeUserWithProtection(user) });
});

// ==========================================
// 2. PROFILES, REWARDS & SHOP
// ==========================================

app.put('/api/profile', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const username = String(req.body?.username || user.username).trim().slice(0, 24);
  const bio = String(req.body?.bio || user.bio).trim().slice(0, 140);
  const avatarId = String(req.body?.avatarId || user.avatarId);
  const equippedFrame = String(req.body?.equippedFrame || user.equippedFrame);
  const country = typeof req.body?.country === 'string' ? req.body.country.trim().slice(0, 60) : '';
  const hasPhoneField = Object.prototype.hasOwnProperty.call(req.body || {}, 'phone');
  const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim().slice(0, 32) : '';

  if (hasPhoneField && phone) {
    const normPhone = store.normalizePhone(phone);
    const phoneTakenByOther = Array.from(store.users.values()).some(
      (u) => u.id !== user.id && u.phone && store.normalizePhone(u.phone) === normPhone
    );
    if (phoneTakenByOther) {
      res.status(409).json({ error: 'Phone number is already linked to another account' });
      return;
    }
  }

  if (username.length >= 2) user.username = username;
  user.bio = bio;
  user.avatarId = avatarId;
  if (country) user.country = resolveUserCountry(req, country);
  if (hasPhoneField) {
    user.phone = phone || undefined;
  }
  if (user.cosmeticsOwned.includes(equippedFrame)) {
    user.equippedFrame = equippedFrame;
  }
  store.saveNow();
  const serialized = store.serializeUserWithProtection(user);
  broadcastToUser(user.id, 'user:updated', serialized);
  res.json({ user: serialized });
});

app.get('/api/progression/meta', (_req, res) => {
  res.json({
    cosmetics: COSMETIC_CATALOG,
    achievements: ACHIEVEMENT_DEFS,
  });
});

app.post('/api/rewards/daily', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const now = Date.now();
  const oneDayMs = 24 * 60 * 60 * 1000;
  if (user.lastDailyClaimAt && now - user.lastDailyClaimAt < oneDayMs) {
    res.status(400).json({ error: 'Daily reward already claimed in the last 24 hours' });
    return;
  }
  user.lastDailyClaimAt = now;
  const bonus = user.subscription === 'premium' ? 150 : 75;
  user.coins += bonus;
  user.xp += 60;
  user.level = Math.max(1, Math.floor(user.xp / 250) + 1);
  res.json({ ok: true, coinsAwarded: bonus, xpAwarded: 60, user });
});

app.post('/api/shop/buy', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const itemId = String(req.body?.itemId || '');
  const item = COSMETIC_CATALOG.find((c) => c.id === itemId);
  if (!item) {
    res.status(404).json({ error: 'Cosmetic item not found' });
    return;
  }
  if (user.cosmeticsOwned.includes(item.id)) {
    user.equippedFrame = item.id;
    res.json({ ok: true, user });
    return;
  }
  if (item.premiumOnly && user.subscription !== 'premium') {
    res.status(403).json({ error: 'Hive Pro membership required for this cosmetic' });
    return;
  }
  if (user.coins < item.priceCoins) {
    res.status(400).json({ error: 'Insufficient Hive Coins' });
    return;
  }
  user.coins -= item.priceCoins;
  user.cosmeticsOwned.push(item.id);
  user.equippedFrame = item.id;
  res.json({ ok: true, user });
});

app.get('/api/payments/config', (_req, res) => {
  res.json(store.getPublicPaymentConfig());
});

app.get('/api/payments/my', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const transactions = store.transactions.filter((t) => t.userId === user.id).slice(0, 25);
  res.json({ transactions });
});

function applyPaymentBenefits(user: UserProfile, planId: PaymentPlanId) {
  const planMeta = PAYMENT_PLANS.find((p) => p.id === planId);
  if (!planMeta) return;
  if (planMeta.grantsPro) {
    user.subscription = 'premium';
  }
  user.coins += planMeta.coinsBonus;
  broadcastToUser(user.id, 'user:updated', user);
}

function emitWalletUpdate(ownerId: string) {
  const wallet = store.getOrCreateUsdtWallet(ownerId);
  const transfers = store.usdtTransfers
    .filter((t) => t.fromOwnerId === wallet.ownerId || t.toOwnerId === wallet.ownerId)
    .slice(0, 40);
  if (wallet.ownerId === ADMIN_TREASURY_ID) {
    broadcastToAdmins('wallet:updated', { wallet, transfers });
  } else {
    broadcastToUser(wallet.ownerId, 'wallet:updated', { wallet, transfers });
  }
}

function broadcastAllWalletsChainSync() {
  const treasury = store.getAdminTreasuryWallet();
  const adminTransfers = store.usdtTransfers
    .filter((t) => t.fromOwnerId === ADMIN_TREASURY_ID || t.toOwnerId === ADMIN_TREASURY_ID)
    .slice(0, 40);
  broadcastToAdmins('wallet:updated', { wallet: treasury, transfers: adminTransfers });
  for (const u of store.users.values()) {
    if (u.role === 'admin') continue;
    const w = store.getOrCreateUsdtWallet(u.id);
    const transfers = store.usdtTransfers
      .filter((t) => t.fromOwnerId === u.id || t.toOwnerId === u.id)
      .slice(0, 40);
    broadcastToUser(u.id, 'wallet:updated', { wallet: w, transfers });
  }
}

function verifyUserAccountPasswordForWalletReset(user: UserProfile, candidate: string): boolean {
  if (!candidate) return false;
  if (user.role === 'admin') {
    if (store.hasEnvAdminPasscode() && constantTimeCompare(candidate, process.env.ADMIN_PASSCODE!.trim())) {
      return true;
    }
    if (store.adminAccount && verifyPassword(candidate, store.adminAccount.passwordHash, store.adminAccount.salt)) {
      return true;
    }
  }
  const creds = store.findCredentialsByIdentifier(user.email || user.id || user.username);
  if (creds?.passwordHash && creds?.salt) {
    return verifyPassword(candidate, creds.passwordHash, creds.salt);
  }
  return false;
}

function requireWalletPassword(ownerId: string, candidate: unknown, res: express.Response): boolean {
  if (!store.hasWalletPassword(ownerId)) {
    res.status(400).json({
      error: 'Set your USDT Wallet Password first before sending or spending USDT.',
    });
    return false;
  }
  const pass = String(candidate || '');
  if (!pass || !store.verifyWalletPassword(ownerId, pass)) {
    res.status(403).json({ error: 'Invalid USDT Wallet Password.' });
    return false;
  }
  return true;
}

app.get('/api/wallet', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const wallet = store.getOrCreateUsdtWallet(user.id);
  const transfers = store.usdtTransfers
    .filter((t) => t.fromOwnerId === wallet.ownerId || t.toOwnerId === wallet.ownerId)
    .slice(0, 50);
  res.json({
    wallet,
    transfers,
    supportedChains: USDT_SUPPORTED_CHAINS,
    activeChain: store.paymentSettings.activeChain,
  });
});

app.post('/api/wallet/password', requireAuth, paymentRateLimit, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const scope = req.body?.scope === 'treasury' ? 'treasury' : 'user';
  if (scope === 'treasury' && user.role !== 'admin') {
    res.status(403).json({ error: 'Admin privileges required for Treasury Wallet Password' });
    return;
  }
  const ownerId =
    scope === 'treasury' || user.role === 'admin' ? ADMIN_TREASURY_ID : user.id;

  const newPassword = String(req.body?.newPassword || '').trim();
  const currentPassword = String(req.body?.currentPassword || '');
  if (newPassword.length < 4 || newPassword.length > 32) {
    res.status(400).json({ error: 'Wallet Password must be between 4 and 32 characters.' });
    return;
  }

  if (store.hasWalletPassword(ownerId)) {
    const validCurrent =
      store.verifyWalletPassword(ownerId, currentPassword) ||
      verifyUserAccountPasswordForWalletReset(user, currentPassword);
    if (!validCurrent) {
      res.status(403).json({
        error: 'Current Wallet Password (or account login password) is incorrect.',
      });
      return;
    }
  }

  store.setWalletPassword(ownerId, newPassword);
  const wallet = store.getOrCreateUsdtWallet(ownerId);
  emitWalletUpdate(ownerId);
  res.json({ ok: true, wallet });
});

app.post('/api/wallet/send', requireAuth, paymentRateLimit, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const senderWallet = store.getOrCreateUsdtWallet(user.id);
  if (!requireWalletPassword(senderWallet.ownerId, req.body?.walletPassword, res)) {
    return;
  }
  const recipientIdentifier = String(req.body?.recipient || '').trim();
  const rawAmount = Number(req.body?.amountUsdt);
  const amountUsdt = Number.isFinite(rawAmount) ? roundUsdt(rawAmount) : 0;
  const note = String(req.body?.note || '').trim().slice(0, 120);

  if (!recipientIdentifier) {
    res.status(400).json({ error: 'Enter recipient username, User ID, or USDT wallet address' });
    return;
  }
  if (!Number.isFinite(amountUsdt) || amountUsdt < 0.01 || amountUsdt > 1000000) {
    res.status(400).json({ error: 'Enter a valid USDT amount (minimum 0.01 USDT)' });
    return;
  }

  const recipientWallet = store.findUsdtWalletByIdentifier(recipientIdentifier);
  if (!recipientWallet) {
    res.status(404).json({ error: 'Recipient USDT wallet not found on Play Hive' });
    return;
  }
  if (recipientWallet.ownerId === senderWallet.ownerId) {
    res.status(400).json({ error: 'Cannot send USDT to your own wallet' });
    return;
  }
  if (senderWallet.balanceUsdt < amountUsdt) {
    res.status(400).json({
      error: `Insufficient USDT balance. Available: ${senderWallet.balanceUsdt.toFixed(2)} USDT`,
    });
    return;
  }

  const activeChain = store.paymentSettings.activeChain;
  const meta = getChainMeta(activeChain);
  const txHash = `usdt_${activeChain.toLowerCase()}_${crypto.randomBytes(12).toString('hex')}`;

  senderWallet.balanceUsdt = roundUsdt(senderWallet.balanceUsdt - amountUsdt);
  senderWallet.totalSentUsdt = roundUsdt(senderWallet.totalSentUsdt + amountUsdt);
  senderWallet.updatedAt = Date.now();

  recipientWallet.balanceUsdt = roundUsdt(recipientWallet.balanceUsdt + amountUsdt);
  recipientWallet.totalReceivedUsdt = roundUsdt(recipientWallet.totalReceivedUsdt + amountUsdt);
  recipientWallet.updatedAt = Date.now();

  const transfer: UsdtTransferRecord = {
    id: `utx_${crypto.randomBytes(6).toString('hex')}`,
    type: senderWallet.ownerId === ADMIN_TREASURY_ID ? 'admin_send' : 'p2p_send',
    chain: activeChain,
    networkLabel: meta.networkLabel,
    currency: 'USDT',
    amountUsdt,
    fromOwnerId: senderWallet.ownerId,
    fromUsername: senderWallet.ownerUsername,
    fromAddress: senderWallet.address,
    toOwnerId: recipientWallet.ownerId,
    toUsername: recipientWallet.ownerUsername,
    toAddress: recipientWallet.address,
    txHash,
    note: note || undefined,
    status: 'completed',
    createdAt: Date.now(),
    reviewedBy: 'auto_validator',
    reviewedAt: Date.now(),
  };
  store.usdtTransfers.unshift(transfer);
  if (store.usdtTransfers.length > 500) store.usdtTransfers.length = 500;

  emitWalletUpdate(senderWallet.ownerId);
  emitWalletUpdate(recipientWallet.ownerId);

  if (recipientWallet.ownerId === ADMIN_TREASURY_ID) {
    pushAdminNotification({
      category: 'system',
      priority: 'info',
      title: 'USDT Received in Treasury',
      message: `${senderWallet.ownerUsername} sent ${amountUsdt.toFixed(2)} USDT (${meta.networkLabel}).`,
      targetView: 'admin',
    });
  } else {
    pushUserNotification({
      recipientUserId: recipientWallet.ownerId,
      category: 'system',
      priority: 'important',
      title: `Received +${amountUsdt.toFixed(2)} USDT`,
      message: `${senderWallet.ownerUsername} sent you ${amountUsdt.toFixed(2)} USDT on ${meta.networkLabel}.`,
      targetView: 'profile',
    });
  }

  const myTransfers = store.usdtTransfers
    .filter((t) => t.fromOwnerId === senderWallet.ownerId || t.toOwnerId === senderWallet.ownerId)
    .slice(0, 50);
  res.json({ ok: true, wallet: senderWallet, transfer, transfers: myTransfers });
});

async function verifyExternalDepositOnChain(transfer: UsdtTransferRecord) {
  const adminWallet = store.getAdminTreasuryWallet();
  const treasuryAddr = adminWallet.chainAddresses?.[transfer.chain] || adminWallet.address;
  const expectedSender =
    transfer.fromAddress && !transfer.fromAddress.startsWith('External (')
      ? transfer.fromAddress
      : undefined;
  let result = await verifyUsdtTransactionOnChain({
    chain: transfer.chain,
    txHash: transfer.txHash,
    expectedRecipient: treasuryAddr,
    minAmountUsdt: transfer.amountUsdt,
    expectedSender,
  });
  if (
    result.outcome === 'mismatch' &&
    transfer.toAddress &&
    transfer.toAddress.toLowerCase() !== treasuryAddr.toLowerCase()
  ) {
    const alt = await verifyUsdtTransactionOnChain({
      chain: transfer.chain,
      txHash: transfer.txHash,
      expectedRecipient: transfer.toAddress,
      minAmountUsdt: transfer.amountUsdt,
      expectedSender,
    });
    if (alt.outcome === 'verified' || alt.outcome === 'pending') {
      result = alt;
    }
  }
  return result;
}

function applyOnChainMetadataToTransfer(
  transfer: UsdtTransferRecord,
  v: Awaited<ReturnType<typeof verifyUsdtTransactionOnChain>>
) {
  transfer.onChainVerified = v.outcome === 'verified';
  transfer.confirmations = v.confirmations;
  transfer.blockNumber = v.blockNumber;
  transfer.explorerUrl = v.explorerUrl;
  transfer.verificationMessage = v.message;
  if (v.actualSender && transfer.fromAddress.startsWith('External (')) {
    transfer.fromAddress = v.actualSender;
  }
}

function applyOnChainMetadataToTx(
  tx: PaymentTransaction,
  v: Awaited<ReturnType<typeof verifyUsdtTransactionOnChain>>
) {
  tx.onChainVerified = v.outcome === 'verified';
  tx.confirmations = v.confirmations;
  tx.blockNumber = v.blockNumber;
  tx.explorerUrl = v.explorerUrl;
  tx.verificationMessage = v.message;
  if (v.actualSender && !tx.senderAddress) {
    tx.senderAddress = v.actualSender;
  }
}

function finalizeVerifiedDeposit(transfer: UsdtTransferRecord, reviewerId: string) {
  const targetWallet = store.getOrCreateUsdtWallet(transfer.toOwnerId);
  transfer.status = 'completed';
  transfer.reviewedBy = reviewerId;
  transfer.reviewedAt = Date.now();
  targetWallet.balanceUsdt = roundUsdt(targetWallet.balanceUsdt + transfer.amountUsdt);
  targetWallet.totalReceivedUsdt = roundUsdt(targetWallet.totalReceivedUsdt + transfer.amountUsdt);
  targetWallet.updatedAt = Date.now();
  emitWalletUpdate(targetWallet.ownerId);

  pushUserNotification({
    recipientUserId: targetWallet.ownerId,
    category: 'system',
    priority: 'important',
    title: `USDT Deposit Credited (+${transfer.amountUsdt.toFixed(2)} USDT)`,
    message: `Your ${transfer.amountUsdt.toFixed(2)} USDT deposit on ${transfer.networkLabel} is verified and available in your wallet.`,
    targetView: 'profile',
  });
  return targetWallet;
}

function finalizeVerifiedCryptoTransaction(tx: PaymentTransaction, reviewerId: string) {
  tx.status = 'completed';
  tx.reviewedBy = reviewerId;
  tx.reviewedAt = Date.now();

  const adminWallet = store.getAdminTreasuryWallet();
  adminWallet.balanceUsdt = roundUsdt(adminWallet.balanceUsdt + tx.amountUsd);
  adminWallet.totalReceivedUsdt = roundUsdt(adminWallet.totalReceivedUsdt + tx.amountUsd);
  adminWallet.updatedAt = Date.now();
  emitWalletUpdate(ADMIN_TREASURY_ID);

  const u = store.users.get(tx.userId);
  const planMeta = PAYMENT_PLANS.find((p) => p.id === tx.plan);
  if (u) {
    applyPaymentBenefits(u, tx.plan);
    pushUserNotification({
      recipientUserId: u.id,
      category: 'system',
      priority: 'important',
      title: `${planMeta?.label || 'USDT Payment'} Activated!`,
      message: `On-chain USDT payment (${tx.cryptoAmount || tx.amountUsd.toFixed(2)} USDT · ${tx.cryptoNetwork || 'USDT'}) confirmed. +${planMeta?.coinsBonus || 0} Hive Coins credited.`,
      targetView: 'profile',
    });
  }
}

app.post('/api/wallet/deposit', requireAuth, paymentRateLimit, async (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  if (user.role === 'admin') {
    res.status(400).json({ error: 'Use Admin Treasury Top-Up to fund the platform treasury.' });
    return;
  }
  const wallet = store.getOrCreateUsdtWallet(user.id);
  const adminWallet = store.getAdminTreasuryWallet();
  const rawAmount = Number(req.body?.amountUsdt);
  const amountUsdt = Number.isFinite(rawAmount) ? roundUsdt(rawAmount) : 0;
  const txHash = String(req.body?.txHash || '').trim();
  const senderAddress = String(req.body?.senderAddress || '').trim().slice(0, 128);

  if (!Number.isFinite(amountUsdt) || amountUsdt < 1 || amountUsdt > 100000) {
    res.status(400).json({ error: 'Deposit amount must be between 1.00 and 100,000 USDT' });
    return;
  }
  if (!/^[A-Za-z0-9+/=_-]{16,128}$/.test(txHash)) {
    res.status(400).json({ error: 'Enter a valid external transaction hash (16-128 chars)' });
    return;
  }
  const duplicate = store.usdtTransfers.some(
    (t) => t.txHash.toLowerCase() === txHash.toLowerCase() && t.status !== 'rejected'
  );
  if (duplicate) {
    res.status(409).json({ error: 'This transaction hash has already been submitted' });
    return;
  }

  const activeChain = store.paymentSettings.activeChain;
  const meta = getChainMeta(activeChain);
  const treasuryAddress = adminWallet.chainAddresses?.[activeChain] || adminWallet.address;

  const tempTransfer: UsdtTransferRecord = {
    id: `utx_${crypto.randomBytes(6).toString('hex')}`,
    type: 'deposit_external',
    chain: activeChain,
    networkLabel: meta.networkLabel,
    currency: 'USDT',
    amountUsdt,
    fromOwnerId: 'external_chain',
    fromUsername: 'External Wallet',
    fromAddress: senderAddress || `External (${meta.id})`,
    toOwnerId: wallet.ownerId,
    toUsername: wallet.ownerUsername,
    toAddress: treasuryAddress,
    txHash,
    note: 'External USDT wallet deposit',
    status: 'pending',
    createdAt: Date.now(),
  };

  const verification = await verifyExternalDepositOnChain(tempTransfer);
  if (verification.outcome === 'failed' || verification.outcome === 'mismatch') {
    res.status(400).json({ error: verification.message, verification });
    return;
  }

  applyOnChainMetadataToTransfer(tempTransfer, verification);
  const canAutoCredit = Boolean(store.paymentSettings.autoApproveCrypto) && verification.outcome === 'verified';

  store.usdtTransfers.unshift(tempTransfer);

  if (canAutoCredit) {
    finalizeVerifiedDeposit(tempTransfer, 'onchain_auto_verifier');
    pushAdminNotification({
      category: 'system',
      priority: 'info',
      title: 'On-Chain USDT Deposit Auto-Credited',
      message: `${user.username} deposited ${amountUsdt.toFixed(2)} USDT (${meta.networkLabel}, ${verification.confirmations} confs).`,
      targetView: 'admin',
    });
  } else {
    emitWalletUpdate(wallet.ownerId);
    pushAdminNotification({
      category: 'system',
      priority: 'important',
      title:
        verification.outcome === 'verified'
          ? 'On-Chain Verified Deposit Ready to Approve'
          : 'USDT Deposit Pending Confirmation',
      message: `${user.username} submitted ${amountUsdt.toFixed(2)} USDT (${meta.networkLabel}) — ${verification.message}`,
      targetView: 'admin',
    });
  }

  store.scheduleSave();
  const myTransfers = store.usdtTransfers
    .filter((t) => t.fromOwnerId === wallet.ownerId || t.toOwnerId === wallet.ownerId)
    .slice(0, 50);
  res.json({ ok: true, wallet, transfer: tempTransfer, transfers: myTransfers, verification });
});

app.post('/api/wallet/deposits/:id/verify-onchain', requireAuth, paymentRateLimit, async (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const transfer = store.usdtTransfers.find((t) => t.id === req.params.id && t.type === 'deposit_external');
  if (!transfer) {
    res.status(404).json({ error: 'Deposit record not found' });
    return;
  }
  if (transfer.toOwnerId !== user.id && user.role !== 'admin') {
    res.status(403).json({ error: 'Not authorized to verify this deposit' });
    return;
  }

  const verification = await verifyExternalDepositOnChain(transfer);
  applyOnChainMetadataToTransfer(transfer, verification);

  if (
    transfer.status === 'pending' &&
    verification.outcome === 'verified' &&
    store.paymentSettings.autoApproveCrypto
  ) {
    finalizeVerifiedDeposit(transfer, 'onchain_auto_verifier');
  } else {
    emitWalletUpdate(transfer.toOwnerId);
  }

  store.scheduleSave();
  const wallet = store.getOrCreateUsdtWallet(transfer.toOwnerId);
  const myTransfers = store.usdtTransfers
    .filter((t) => t.fromOwnerId === wallet.ownerId || t.toOwnerId === wallet.ownerId)
    .slice(0, 50);
  res.json({ ok: true, transfer, wallet, transfers: myTransfers, verification });
});

app.post('/api/payments/crypto/auto-purchase', requireAuth, paymentRateLimit, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const cfg = store.paymentSettings;
  if (!cfg.showPaymentMethods || !cfg.cryptoEnabled) {
    res.status(403).json({ error: 'Crypto payments are currently disabled by administrator' });
    return;
  }

  const planId = String(req.body?.plan || 'premium_monthly') as PaymentPlanId;
  const planMeta = PAYMENT_PLANS.find((p) => p.id === planId);
  if (!planMeta) {
    res.status(400).json({ error: 'Invalid payment plan selected' });
    return;
  }

  const playerWallet = store.getOrCreateUsdtWallet(user.id);
  const adminWallet = store.getAdminTreasuryWallet();
  const priceUsdt = roundUsdt(planMeta.amountUsd);

  if (playerWallet.ownerId === adminWallet.ownerId) {
    res.status(400).json({ error: 'Admin treasury wallet cannot purchase player packages.' });
    return;
  }
  if (!requireWalletPassword(playerWallet.ownerId, req.body?.walletPassword, res)) {
    return;
  }
  if (playerWallet.balanceUsdt < priceUsdt) {
    res.status(400).json({
      error: `Insufficient USDT wallet balance. Required: ${priceUsdt.toFixed(2)} USDT, Available: ${playerWallet.balanceUsdt.toFixed(2)} USDT.`,
    });
    return;
  }

  const activeChain = cfg.activeChain;
  const meta = getChainMeta(activeChain);
  const txHash = `usdt_auto_${activeChain.toLowerCase()}_${crypto.randomBytes(12).toString('hex')}`;
  const now = Date.now();

  // Atomic wallet-to-admin transfer + auto-verification
  playerWallet.balanceUsdt = roundUsdt(playerWallet.balanceUsdt - priceUsdt);
  playerWallet.totalSentUsdt = roundUsdt(playerWallet.totalSentUsdt + priceUsdt);
  playerWallet.updatedAt = now;

  adminWallet.balanceUsdt = roundUsdt(adminWallet.balanceUsdt + priceUsdt);
  adminWallet.totalReceivedUsdt = roundUsdt(adminWallet.totalReceivedUsdt + priceUsdt);
  adminWallet.updatedAt = now;

  const transfer: UsdtTransferRecord = {
    id: `utx_${crypto.randomBytes(6).toString('hex')}`,
    type: 'purchase_auto',
    chain: activeChain,
    networkLabel: meta.networkLabel,
    currency: 'USDT',
    amountUsdt: priceUsdt,
    fromOwnerId: playerWallet.ownerId,
    fromUsername: playerWallet.ownerUsername,
    fromAddress: playerWallet.address,
    toOwnerId: adminWallet.ownerId,
    toUsername: adminWallet.ownerUsername,
    toAddress: adminWallet.address,
    txHash,
    note: `Auto-validated purchase: ${planMeta.label}`,
    planId: planMeta.id,
    status: 'completed',
    createdAt: now,
    reviewedBy: 'auto_validator',
    reviewedAt: now,
  };
  store.usdtTransfers.unshift(transfer);

  const tx: PaymentTransaction = {
    id: `tx_${crypto.randomBytes(6).toString('hex')}`,
    userId: user.id,
    username: user.username,
    plan: planMeta.id,
    amountUsd: planMeta.amountUsd,
    paymentMethod: 'crypto',
    cryptoCurrency: 'USDT',
    cryptoNetwork: meta.networkLabel,
    cryptoAmount: priceUsdt.toFixed(2),
    walletAddress: adminWallet.address,
    senderAddress: playerWallet.address,
    txHash,
    adminNote: 'Auto-verified Player USDT Wallet -> Admin Treasury transfer',
    reviewedBy: 'auto_validator',
    reviewedAt: now,
    status: 'completed',
    createdAt: now,
  };
  store.transactions.unshift(tx);

  applyPaymentBenefits(user, planMeta.id);
  emitWalletUpdate(playerWallet.ownerId);
  emitWalletUpdate(adminWallet.ownerId);

  pushUserNotification({
    recipientUserId: user.id,
    category: 'system',
    priority: 'important',
    title: `${planMeta.label} Activated!`,
    message: `Auto-verified ${priceUsdt.toFixed(2)} USDT transfer (${meta.networkLabel}) to Admin Treasury. +${planMeta.coinsBonus} Hive Coins credited.`,
    targetView: 'profile',
  });
  pushAdminNotification({
    category: 'system',
    priority: 'info',
    title: 'Auto-Verified USDT Purchase',
    message: `${user.username} paid ${priceUsdt.toFixed(2)} USDT (${meta.networkLabel}) for ${planMeta.label} via Platform Wallet.`,
    targetView: 'admin',
  });

  const myTransfers = store.usdtTransfers
    .filter((t) => t.fromOwnerId === playerWallet.ownerId || t.toOwnerId === playerWallet.ownerId)
    .slice(0, 50);

  res.json({
    ok: true,
    user,
    wallet: playerWallet,
    transfers: myTransfers,
    transaction: tx,
    transfer,
  });
});

app.post('/api/payments/crypto/submit', requireAuth, paymentRateLimit, async (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const cfg = store.paymentSettings;
  if (!cfg.showPaymentMethods || !cfg.cryptoEnabled) {
    res.status(403).json({ error: 'Crypto payments are currently disabled by administrator' });
    return;
  }

  const planId = String(req.body?.plan || 'premium_monthly') as PaymentPlanId;
  const planMeta = PAYMENT_PLANS.find((p) => p.id === planId);
  if (!planMeta) {
    res.status(400).json({ error: 'Invalid payment plan selected' });
    return;
  }

  const currency = String(req.body?.currency || 'USDT').toUpperCase() as CryptoCurrency;
  if (currency !== 'USDT') {
    res.status(400).json({ error: 'Only USDT is supported on Play Hive.' });
    return;
  }

  const activeChain = cfg.activeChain;
  const meta = getChainMeta(activeChain);
  const adminWallet = store.getAdminTreasuryWallet();
  const treasuryAddress = adminWallet.chainAddresses?.[activeChain] || adminWallet.address;

  const txHash = String(req.body?.txHash || '').trim();
  if (!/^[A-Za-z0-9+/=_-]{16,128}$/.test(txHash)) {
    res.status(400).json({ error: 'Enter a valid transaction hash / TxID (16-128 characters)' });
    return;
  }

  const duplicate = store.transactions.some(
    (t) => t.txHash && t.txHash.toLowerCase() === txHash.toLowerCase() && t.status !== 'rejected'
  );
  if (duplicate) {
    res.status(409).json({ error: 'This transaction hash has already been submitted' });
    return;
  }

  const senderAddress = String(req.body?.senderAddress || '').trim().slice(0, 128);
  const rate = CRYPTO_USD_RATES.USDT || 1;
  const cryptoAmount = (planMeta.amountUsd / rate).toFixed(2);
  const requiredUsdt = Number(cryptoAmount);

  const verification = await verifyUsdtTransactionOnChain({
    chain: activeChain,
    txHash,
    expectedRecipient: treasuryAddress,
    minAmountUsdt: requiredUsdt,
    expectedSender: senderAddress || undefined,
  });

  if (verification.outcome === 'failed' || verification.outcome === 'mismatch') {
    res.status(400).json({ error: verification.message, verification });
    return;
  }

  const canAutoApprove = Boolean(cfg.autoApproveCrypto) && verification.outcome === 'verified';
  const tx: PaymentTransaction = {
    id: `tx_${crypto.randomBytes(6).toString('hex')}`,
    userId: user.id,
    username: user.username,
    plan: planMeta.id,
    amountUsd: planMeta.amountUsd,
    paymentMethod: 'crypto',
    cryptoCurrency: 'USDT',
    cryptoNetwork: meta.networkLabel,
    cryptoAmount,
    walletAddress: treasuryAddress,
    senderAddress: senderAddress || undefined,
    txHash,
    status: 'pending',
    createdAt: Date.now(),
  };
  applyOnChainMetadataToTx(tx, verification);
  store.transactions.unshift(tx);

  if (canAutoApprove) {
    finalizeVerifiedCryptoTransaction(tx, 'onchain_auto_verifier');
    pushAdminNotification({
      category: 'system',
      priority: 'info',
      title: 'On-Chain USDT Payment Auto-Approved',
      message: `${user.username} paid ${cryptoAmount} USDT (${meta.networkLabel}, ${verification.confirmations} confs) for ${planMeta.label}.`,
      targetView: 'admin',
    });
  } else {
    pushUserNotification({
      recipientUserId: user.id,
      category: 'system',
      priority: 'info',
      title: verification.outcome === 'verified' ? 'USDT Verified — Pending Final Approval' : 'USDT Payment Submitted',
      message: `${verification.message} (${cryptoAmount} USDT · ${meta.networkLabel})`,
      targetView: 'profile',
    });
    pushAdminNotification({
      category: 'system',
      priority: 'important',
      title:
        verification.outcome === 'verified'
          ? 'On-Chain Verified USDT Payment Ready'
          : 'USDT Payment Pending On-Chain Confirmation',
      message: `${user.username} submitted ${cryptoAmount} USDT (${txHash.slice(0, 12)}...) for ${planMeta.label} — ${verification.message}`,
      targetView: 'admin',
    });
  }

  store.scheduleSave();
  res.json({ ok: true, user, transaction: tx, verification });
});

app.post('/api/payments/crypto/:id/verify-onchain', requireAuth, paymentRateLimit, async (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const tx = store.transactions.find((t) => t.id === req.params.id && t.paymentMethod === 'crypto');
  if (!tx) {
    res.status(404).json({ error: 'Crypto transaction not found' });
    return;
  }
  if (tx.userId !== user.id && user.role !== 'admin') {
    res.status(403).json({ error: 'Not authorized to inspect this transaction' });
    return;
  }
  if (!tx.txHash) {
    res.status(400).json({ error: 'Transaction has no TxHash to verify' });
    return;
  }
  const chainMatch = USDT_SUPPORTED_CHAINS.find(
    (c) => c.networkLabel === tx.cryptoNetwork || c.id === tx.cryptoNetwork
  );
  const chain: UsdtChainId = chainMatch?.id || store.paymentSettings.activeChain;
  const adminWallet = store.getAdminTreasuryWallet();
  const expectedRecipient =
    tx.walletAddress || adminWallet.chainAddresses?.[chain] || adminWallet.address;

  const verification = await verifyUsdtTransactionOnChain({
    chain,
    txHash: tx.txHash,
    expectedRecipient,
    minAmountUsdt: Number(tx.cryptoAmount || tx.amountUsd),
    expectedSender: tx.senderAddress,
  });
  applyOnChainMetadataToTx(tx, verification);

  if (
    tx.status === 'pending' &&
    verification.outcome === 'verified' &&
    store.paymentSettings.autoApproveCrypto
  ) {
    finalizeVerifiedCryptoTransaction(tx, 'onchain_auto_verifier');
  }

  store.scheduleSave();
  res.json({ ok: true, transaction: tx, user: store.users.get(tx.userId), verification });
});

app.post('/api/subscription/upgrade', requireAuth, paymentRateLimit, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  if (!store.paymentSettings.showPaymentMethods || !store.paymentSettings.standardEnabled) {
    res.status(403).json({
      error: store.paymentSettings.cryptoEnabled
        ? 'Standard checkout is disabled. Please complete payment with Crypto.'
        : 'Payments are currently hidden by administrator.',
    });
    return;
  }
  const planId = (String(req.body?.plan || 'premium_monthly') as PaymentPlanId);
  const planMeta = PAYMENT_PLANS.find((p) => p.id === planId) || PAYMENT_PLANS[0];

  applyPaymentBenefits(user, planMeta.id);
  const tx: PaymentTransaction = {
    id: `tx_${crypto.randomBytes(5).toString('hex')}`,
    userId: user.id,
    username: user.username,
    plan: planMeta.id,
    amountUsd: planMeta.amountUsd,
    paymentMethod: 'card',
    status: 'completed',
    createdAt: Date.now(),
  };
  store.transactions.unshift(tx);
  pushUserNotification({
    recipientUserId: user.id,
    category: 'system',
    priority: 'important',
    title: planMeta.grantsPro ? 'Hive Pro Activated!' : `${planMeta.label} Credited!`,
    message: `Welcome! +${planMeta.coinsBonus} Hive Coins added to your balance.`,
    targetView: 'profile',
  });
  pushAdminNotification({
    category: 'system',
    priority: 'info',
    title: 'New Store Checkout',
    message: `${user.username} purchased ${planMeta.label} ($${planMeta.amountUsd.toFixed(2)}).`,
    targetView: 'admin',
  });
  res.json({ ok: true, user, transaction: tx });
});

// ==========================================
// 3. GAME CATALOG, ROOMS & MATCHMAKING
// ==========================================

app.get('/api/catalog', (_req, res) => {
  const games = Array.from(store.games.values())
    .filter((g) => g.published)
    .map((g) => ({
      ...g,
      // Do not expose webhookSecret publicly
      externalConfig: g.externalConfig
        ? {
            launchUrl: g.externalConfig.launchUrl,
            allowedOrigin: g.externalConfig.allowedOrigin,
            sdkVersion: g.externalConfig.sdkVersion,
            webhookSecret: '***',
          }
        : undefined,
    }));
  res.json({ games });
});

app.get('/api/rooms', (req, res) => {
  const user = getAuthUser(req);
  const rooms = Array.from(store.rooms.values())
    .filter((r) => canUserSeeRoom(r, user))
    .map((r) => sanitizeRoomForViewer(r, user, getRoomViewerCount(r.id)));
  res.json({ rooms });
});

app.get('/api/rooms/pro-players', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  if (user.isGuest || (user.subscription !== 'premium' && user.role !== 'admin')) {
    res.status(403).json({ error: 'Hive Pro membership is required to browse Pro players.' });
    return;
  }
  const rankOrder = { online: 0, in_lobby: 1, in_match: 2, offline: 3 } as const;
  const players: ProPlayerSummary[] = Array.from(store.users.values())
    .filter(
      (u) =>
        u.id !== user.id &&
        u.status === 'active' &&
        !u.isGuest &&
        (u.subscription === 'premium' || u.role === 'admin')
    )
    .map((u) => {
      const ranking = computePlayerRanking(u);
      return {
        userId: u.id,
        username: u.username,
        avatarId: u.avatarId,
        equippedFrame: u.equippedFrame,
        onlineStatus: u.onlineStatus,
        subscription: u.subscription,
        winRate: ranking.winRate,
        level: u.level,
      };
    })
    .sort((a, b) => rankOrder[a.onlineStatus] - rankOrder[b.onlineStatus] || b.level - a.level)
    .slice(0, 60);
  res.json({ players });
});

app.get('/api/live-matches', (req, res) => {
  const privateCode = String(req.query.privateCode || '').trim().toUpperCase();
  const user = getAuthUser(req);
  const matches = Array.from(store.rooms.values())
    .filter((r) => canUserSeeRoom(r, user, privateCode))
    .sort((a, b) => {
      const aLive = a.lifecycle === 'GAME_STARTED' ? 1 : 0;
      const bLive = b.lifecycle === 'GAME_STARTED' ? 1 : 0;
      if (aLive !== bLive) return bLive - aLive;
      return getRoomViewerCount(b.id) - getRoomViewerCount(a.id);
    })
    .map((r) => sanitizeRoomForViewer(r, user, getRoomViewerCount(r.id)));
  res.json({ matches });
});

app.get('/api/rooms/:codeOrId/entry-info', (req, res) => {
  const target = String(req.params.codeOrId || '').trim();
  const user = getAuthUser(req);
  const room =
    store.rooms.get(target) ||
    Array.from(store.rooms.values()).find((r) => r.code.toUpperCase() === target.toUpperCase());
  if (!room) {
    res.status(404).json({ error: 'Room not found' });
    return;
  }
  const feeUsdt = roundUsdt(Number(room.entryFeeUsdt || 0));
  const isFamilyMember = Boolean(
    user && !user.isGuest && store.isUserFamilyMemberOfRoom(room, user.id)
  );
  const isParticipant = Boolean(
    user && room.participants.some((p) => p.userId === user.id)
  );
  const effectiveMax =
    room.gameId === 'ludo' && feeUsdt === 0 && (isFamilyMember || Boolean(user && room.approvedUserIds?.includes(user.id)))
      ? Math.max(room.maxPlayers, 4)
      : room.maxPlayers;

  if (feeUsdt > 0) {
    if (!user || user.isGuest || (user.subscription !== 'premium' && user.role !== 'admin')) {
      res.status(403).json({
        error: 'Paid private rooms are exclusive to Hive Pro members and hidden from visitors, guests, and free accounts.',
      });
      return;
    }
    const alreadyPaid = Boolean(room.paidEntryUserIds?.includes(user.id));
    const isHost = room.hostId === user.id;
    const isApproved =
      isHost || user.role === 'admin' || Boolean(room.approvedUserIds?.includes(user.id));
    const myRequest = (room.joinRequests || []).find((jr) => jr.userId === user.id);
    res.json({
      roomId: room.id,
      code: room.code,
      gameId: room.gameId,
      gameTitle: room.gameTitle,
      entryFeeUsdt: feeUsdt,
      platformFeePct: room.platformFeePct ?? store.paymentSettings.privateMatchFeePct,
      escrowPoolUsdt: room.escrowPoolUsdt || 0,
      winningPrizeUsdt: room.winningPrizeUsdt || 0,
      alreadyPaid,
      isHost,
      isParticipant,
      isFamilyMember,
      isApproved,
      joinRequestStatus: myRequest ? myRequest.status : isApproved ? 'approved' : 'none',
      isStarted: room.lifecycle === 'GAME_STARTED',
      isFull: room.participants.length >= effectiveMax,
      canRequestLateJoin:
        room.lifecycle === 'GAME_STARTED' && !isParticipant && room.participants.length < room.maxPlayers,
    });
    return;
  }
  const myRequest = user
    ? (room.joinRequests || []).find((jr) => jr.userId === user.id)
    : undefined;
  const isApproved = Boolean(
    user &&
      (room.hostId === user.id ||
        user.role === 'admin' ||
        isParticipant ||
        isFamilyMember ||
        room.approvedUserIds?.includes(user.id) ||
        room.lifecycle !== 'GAME_STARTED')
  );
  const lateCap = room.gameId === 'ludo' ? Math.max(room.maxPlayers, 4) : room.maxPlayers;
  res.json({
    roomId: room.id,
    code: room.code,
    gameId: room.gameId,
    gameTitle: room.gameTitle,
    entryFeeUsdt: 0,
    alreadyPaid: true,
    isHost: Boolean(user && room.hostId === user.id),
    isParticipant,
    isFamilyMember,
    isApproved,
    joinRequestStatus: myRequest ? myRequest.status : isApproved ? 'approved' : 'none',
    isStarted: room.lifecycle === 'GAME_STARTED',
    isFull: room.participants.length >= effectiveMax,
    canRequestLateJoin:
      room.lifecycle === 'GAME_STARTED' && !isParticipant && room.participants.length < lateCap,
  });
});

app.post('/api/rooms', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const gameId = String(req.body?.gameId || '');
  const isPublic = req.body?.isPublic !== false;
  const maxPlayers = Number(req.body?.maxPlayers || 2);
  const ludoTimeMode = req.body?.ludoTimeMode as LudoTimeMode | undefined;
  const ludoPlayMode = req.body?.ludoPlayMode as LudoPlayMode | undefined;
  const rawFee = Number(req.body?.entryFeeUsdt || 0);
  const entryFeeUsdt = Number.isFinite(rawFee) && rawFee > 0 ? roundUsdt(rawFee) : 0;

  if (entryFeeUsdt > 0) {
    if (store.paymentSettings.entryFeeMatchesEnabled === false) {
      res.status(403).json({
        error:
          'USDT entry-fee matches are currently turned off by admin. Free private matches still work normally.',
      });
      return;
    }
    if (isPublic) {
      res.status(400).json({ error: 'Paid USDT entry-fee games must be Private rooms.' });
      return;
    }
    if (user.isGuest || (user.subscription !== 'premium' && user.role !== 'admin')) {
      res.status(403).json({ error: 'Hive Pro membership is required to host paid private rooms.' });
      return;
    }
    const walletOwnerId = user.role === 'admin' ? ADMIN_TREASURY_ID : user.id;
    if (!requireWalletPassword(walletOwnerId, req.body?.walletPassword, res)) {
      return;
    }
  }

  const result = createRoomOnServer(
    user.id,
    gameId,
    isPublic,
    maxPlayers,
    ludoTimeMode,
    ludoPlayMode,
    { entryFeeUsdt }
  );
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  if (entryFeeUsdt > 0) {
    emitWalletUpdate(user.role === 'admin' ? ADMIN_TREASURY_ID : user.id);
    emitWalletUpdate(ADMIN_TREASURY_ID);
  }
  res.json({ room: result.room });
});

app.post('/api/rooms/:id/request-join', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const target = String(req.params.id || '').trim();
  const room =
    store.rooms.get(target) ||
    Array.from(store.rooms.values()).find((r) => r.code.toUpperCase() === target.toUpperCase());
  if (!room) {
    res.status(404).json({ error: 'Room not found' });
    return;
  }
  const isPaid = Boolean(room.entryFeeUsdt && room.entryFeeUsdt > 0);
  if (isPaid && (user.isGuest || (user.subscription !== 'premium' && user.role !== 'admin'))) {
    res.status(403).json({
      error: 'Only active Hive Pro members can request entry to paid private matches.',
    });
    return;
  }
  if (
    isPaid &&
    store.getAdminTeamParticipantConflict(
      [...room.participants.map((p) => p.userId), ...(room.approvedUserIds || [])],
      user.id
    )
  ) {
    res.status(403).json({
      error: 'Two Admin Team members cannot play against each other in the same entry-fee match.',
    });
    return;
  }
  if (room.lifecycle === 'GAME_COMPLETED' || room.lifecycle === 'RESULTS_AND_REWARDS') {
    res.status(400).json({ error: 'This match has already finished.' });
    return;
  }
  if (room.participants.some((p) => p.userId === user.id)) {
    res.json({ ok: true, status: 'approved', room: sanitizeRoomForViewer(room, user) });
    return;
  }
  const maxAllowed =
    room.gameId === 'ludo' && !isPaid ? Math.max(room.maxPlayers, 4) : room.maxPlayers;
  if (room.participants.length >= maxAllowed) {
    res.status(400).json({ error: 'All seats on this board are full.' });
    return;
  }
  const isFamily = !user.isGuest && store.isUserFamilyMemberOfRoom(room, user.id);
  if (!Array.isArray(room.approvedUserIds)) room.approvedUserIds = [room.hostId];
  if (room.approvedUserIds.includes(user.id) || (isFamily && !isPaid)) {
    if (!room.approvedUserIds.includes(user.id)) room.approvedUserIds.push(user.id);
    res.json({ ok: true, status: 'approved', room: sanitizeRoomForViewer(room, user) });
    return;
  }

  if (!Array.isArray(room.joinRequests)) room.joinRequests = [];
  let existingReq = room.joinRequests.find((jr) => jr.userId === user.id);
  if (existingReq && existingReq.status === 'pending') {
    res.json({ ok: true, status: 'pending', request: existingReq });
    return;
  }
  if (existingReq) {
    existingReq.status = 'pending';
    existingReq.requestedAt = Date.now();
    existingReq.respondedAt = undefined;
  } else {
    existingReq = {
      id: `req_${crypto.randomBytes(5).toString('hex')}`,
      userId: user.id,
      username: user.username,
      avatarId: user.avatarId,
      equippedFrame: user.equippedFrame,
      status: 'pending',
      requestedAt: Date.now(),
    };
    room.joinRequests.unshift(existingReq);
  }

  const isStarted = room.lifecycle === 'GAME_STARTED';
  pushUserNotification({
    recipientUserId: room.hostId,
    category: 'invite',
    priority: 'important',
    title: isStarted
      ? `Live Join Request · Room ${room.code}`
      : isPaid
      ? `Pro Join Request · Room ${room.code}`
      : `Join Request · Room ${room.code}`,
    message: isStarted
      ? `${user.username} asked to join your running ${room.gameTitle} match (${room.participants.length}/${maxAllowed} seats). Approve in Room!`
      : isPaid
      ? `${user.username} asked to join your ${(room.entryFeeUsdt || 0).toFixed(2)} USDT ${room.gameTitle} match. Approve in Room Lobby.`
      : `${user.username} asked to join ${room.gameTitle} (${room.code}).`,
    targetView: 'rooms',
    meta: { roomId: room.id, roomCode: room.code, requesterUserId: user.id },
  });
  broadcastToRoom(room.id, 'room:state', room);
  broadcastRoomsSnapshot();
  res.json({ ok: true, status: 'pending', request: existingReq });
});

app.post('/api/rooms/:id/respond-join-request', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const target = String(req.params.id || '').trim();
  const room =
    store.rooms.get(target) ||
    Array.from(store.rooms.values()).find((r) => r.code.toUpperCase() === target.toUpperCase());
  if (!room) {
    res.status(404).json({ error: 'Room not found' });
    return;
  }
  if (room.hostId !== user.id && user.role !== 'admin') {
    res.status(403).json({ error: 'Only the match host or admin can approve join requests.' });
    return;
  }
  const targetUserId = String(req.body?.targetUserId || '').trim();
  const decision: 'approved' | 'rejected' =
    req.body?.decision === 'approved' ? 'approved' : 'rejected';
  if (!Array.isArray(room.joinRequests)) room.joinRequests = [];
  const joinReq = room.joinRequests.find((jr) => jr.userId === targetUserId);
  if (!joinReq) {
    res.status(404).json({ error: 'Join request not found' });
    return;
  }
  const isPaid = Boolean(room.entryFeeUsdt && room.entryFeeUsdt > 0);
  const maxAllowed =
    room.gameId === 'ludo' && !isPaid ? Math.max(room.maxPlayers, 4) : room.maxPlayers;
  if (
    decision === 'approved' &&
    isPaid &&
    store.getAdminTeamParticipantConflict(
      [...room.participants.map((p) => p.userId), ...(room.approvedUserIds || [])],
      targetUserId
    )
  ) {
    res.status(400).json({
      error: 'Two Admin Team members cannot compete in the same entry-fee match.',
    });
    return;
  }
  if (decision === 'approved' && room.participants.length >= maxAllowed) {
    res.status(400).json({ error: 'All seats on this board are already filled.' });
    return;
  }
  joinReq.status = decision;
  joinReq.respondedAt = Date.now();
  if (!Array.isArray(room.approvedUserIds)) room.approvedUserIds = [room.hostId];
  if (decision === 'approved' && !room.approvedUserIds.includes(targetUserId)) {
    room.approvedUserIds.push(targetUserId);
  }

  pushUserNotification({
    recipientUserId: targetUserId,
    category: 'invite',
    priority: decision === 'approved' ? 'important' : 'info',
    title:
      decision === 'approved'
        ? isPaid
          ? `Approved! Room ${room.code} (${(room.entryFeeUsdt || 0).toFixed(2)} USDT)`
          : `Approved to Join Live Match · Room ${room.code}`
        : `Join Request Declined · Room ${room.code}`,
    message:
      decision === 'approved'
        ? isPaid
          ? `${user.username} approved your request for ${room.gameTitle}. Pay the ${(room.entryFeeUsdt || 0).toFixed(2)} USDT entry fee to enter!`
          : `${user.username} approved your request to join ${room.gameTitle}! Tap Join to enter your seat.`
        : `${user.username} declined your join request for ${room.gameTitle} (${room.code}).`,
    targetView: 'rooms',
    meta: { roomId: room.id, roomCode: room.code },
  });
  if (decision === 'approved') {
    broadcastToUser(targetUserId, 'room:join_approved', {
      roomId: room.id,
      roomCode: room.code,
      gameTitle: room.gameTitle,
      entryFeeUsdt: room.entryFeeUsdt || 0,
      isStarted: room.lifecycle === 'GAME_STARTED',
    });
  }
  broadcastToRoom(room.id, 'room:state', room);
  broadcastRoomsSnapshot();
  res.json({ ok: true, room, request: joinReq });
});

app.post('/api/rooms/:id/invite-pro', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const target = String(req.params.id || '').trim();
  const room =
    store.rooms.get(target) ||
    Array.from(store.rooms.values()).find((r) => r.code.toUpperCase() === target.toUpperCase());
  if (!room) {
    res.status(404).json({ error: 'Room not found' });
    return;
  }
  if (room.hostId !== user.id && user.role !== 'admin') {
    res.status(403).json({ error: 'Only the match host can invite players to this room.' });
    return;
  }
  const targetUserId = String(req.body?.targetUserId || '').trim();
  const targetUser = store.users.get(targetUserId);
  if (!targetUser || targetUser.status !== 'active') {
    res.status(404).json({ error: 'Target player not found' });
    return;
  }
  if (
    room.entryFeeUsdt &&
    room.entryFeeUsdt > 0 &&
    (targetUser.isGuest || (targetUser.subscription !== 'premium' && targetUser.role !== 'admin'))
  ) {
    res.status(403).json({ error: 'Only Hive Pro members can be invited to paid private rooms.' });
    return;
  }
  if (
    room.entryFeeUsdt &&
    room.entryFeeUsdt > 0 &&
    store.getAdminTeamParticipantConflict(
      [...room.participants.map((p) => p.userId), ...(room.approvedUserIds || [])],
      targetUser.id
    )
  ) {
    res.status(403).json({
      error: 'Two Admin Team members cannot play against each other in the same entry-fee match.',
    });
    return;
  }
  if (!Array.isArray(room.approvedUserIds)) room.approvedUserIds = [room.hostId];
  if (!room.approvedUserIds.includes(targetUser.id)) {
    room.approvedUserIds.push(targetUser.id);
  }
  if (Array.isArray(room.joinRequests)) {
    const reqEntry = room.joinRequests.find((jr) => jr.userId === targetUser.id);
    if (reqEntry) {
      reqEntry.status = 'approved';
      reqEntry.respondedAt = Date.now();
    }
  }

  const inv = {
    id: `inv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    roomId: room.id,
    roomCode: room.code,
    gameId: room.gameId,
    gameTitle: room.gameTitle,
    fromUserId: user.id,
    fromUsername: user.username,
    toUserId: targetUser.id,
    createdAt: Date.now(),
  };
  store.invitations.unshift(inv);
  broadcastToUser(targetUser.id, 'room:invited', inv);
  pushUserNotification({
    recipientUserId: targetUser.id,
    category: 'invite',
    priority: 'important',
    title:
      room.entryFeeUsdt && room.entryFeeUsdt > 0
        ? `Pro Paid Match Invite (${room.entryFeeUsdt.toFixed(2)} USDT)`
        : `Match Invite from ${user.username}`,
    message:
      room.entryFeeUsdt && room.entryFeeUsdt > 0
        ? `${user.username} asked you to join ${room.gameTitle} (${room.entryFeeUsdt.toFixed(2)} USDT entry · Code: ${room.code}).`
        : `Join ${user.username} in ${room.gameTitle} (Code: ${room.code}).`,
    targetView: 'rooms',
    meta: { roomId: room.id, roomCode: room.code },
  });
  broadcastToRoom(room.id, 'room:state', room);
  broadcastRoomsSnapshot();
  res.json({ ok: true, invitation: inv, room });
});

app.post('/api/rooms/:id/pay-entry', requireAuth, paymentRateLimit, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  if (user.isGuest || (user.subscription !== 'premium' && user.role !== 'admin')) {
    res.status(403).json({
      error: 'Hive Pro membership is required to enter paid private matches.',
    });
    return;
  }

  const target = String(req.params.id || '').trim();
  const room =
    store.rooms.get(target) ||
    Array.from(store.rooms.values()).find((r) => r.code.toUpperCase() === target.toUpperCase());
  if (!room) {
    res.status(404).json({ error: 'Room not found' });
    return;
  }
  if (!room.entryFeeUsdt || room.entryFeeUsdt <= 0) {
    res.json({ ok: true, room, wallet: store.getOrCreateUsdtWallet(user.id) });
    return;
  }
  if (room.lifecycle === 'GAME_COMPLETED' || room.lifecycle === 'RESULTS_AND_REWARDS') {
    res.status(400).json({ error: 'Match has already completed.' });
    return;
  }
  const isApproved =
    room.hostId === user.id ||
    user.role === 'admin' ||
    Boolean(room.approvedUserIds?.includes(user.id)) ||
    room.participants.some((p) => p.userId === user.id);
  if (!isApproved) {
    res.status(403).json({
      error: 'Ask the match host to approve your join request (or wait for an invite) before paying the entry fee.',
    });
    return;
  }
  if (
    store.getAdminTeamParticipantConflict(
      room.participants.map((p) => p.userId),
      user.id
    )
  ) {
    res.status(403).json({
      error: 'Two Admin Team members cannot compete in the same entry-fee match.',
    });
    return;
  }
  if (
    !room.participants.some((p) => p.userId === user.id) &&
    room.participants.length >= room.maxPlayers
  ) {
    res.status(400).json({ error: 'Room is full.' });
    return;
  }

  const walletOwnerId = user.role === 'admin' ? ADMIN_TREASURY_ID : user.id;
  if (!room.paidEntryUserIds?.includes(user.id)) {
    if (!requireWalletPassword(walletOwnerId, req.body?.walletPassword, res)) {
      return;
    }
  }

  const charged = store.chargeMatchEntryFee(room, user.id);
  if (!charged.ok) {
    res.status(400).json({ error: charged.error || 'Could not charge entry fee' });
    return;
  }

  emitWalletUpdate(walletOwnerId);
  emitWalletUpdate(ADMIN_TREASURY_ID);
  broadcastToRoom(room.id, 'room:state', room);
  broadcastRoomsSnapshot();
  res.json({
    ok: true,
    room,
    wallet: store.getOrCreateUsdtWallet(walletOwnerId),
    transfer: charged.transfer,
  });
});

app.post('/api/matchmaking', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const gameId = String(req.body?.gameId || '');
  const ludoTimeMode = req.body?.ludoTimeMode as LudoTimeMode | undefined;
  const ludoPlayMode = req.body?.ludoPlayMode as LudoPlayMode | undefined;
  const requestedMaxPlayers = Number(req.body?.maxPlayers || 0);
  const rawFee = Number(req.body?.entryFeeUsdt || 0);
  const feeUsdt = Number.isFinite(rawFee) && rawFee > 0 ? roundUsdt(rawFee) : 0;

  const game = store.games.get(gameId);
  if (!game || !game.published) {
    res.status(404).json({ error: 'Game unavailable' });
    return;
  }

  const resolvedMaxPlayers =
    gameId === 'ludo' && ludoPlayMode === 'team'
      ? 4
      : requestedMaxPlayers >= game.minPlayers && requestedMaxPlayers <= game.maxPlayers
      ? requestedMaxPlayers
      : game.maxPlayers;

  if (feeUsdt > 0) {
    if (store.paymentSettings.entryFeeMatchesEnabled === false) {
      res.status(403).json({
        error:
          'USDT entry-fee matches are currently turned off by admin. Free matchmaking tables remain active.',
      });
      return;
    }
    if (user.isGuest || (user.subscription !== 'premium' && user.role !== 'admin')) {
      res.status(403).json({
        error: 'Hive Pro membership is required for USDT stake table matchmaking.',
      });
      return;
    }
    if (feeUsdt < 0.5 || feeUsdt > 10000) {
      res.status(400).json({ error: 'Stake tier must be between 0.50 and 10,000 USDT.' });
      return;
    }
    const walletOwnerId = user.role === 'admin' ? ADMIN_TREASURY_ID : user.id;
    if (!requireWalletPassword(walletOwnerId, req.body?.walletPassword, res)) {
      return;
    }

    const openPaidRoom = Array.from(store.rooms.values()).find(
      (r) =>
        r.gameId === gameId &&
        Boolean(r.entryFeeUsdt && Math.abs(r.entryFeeUsdt - feeUsdt) < 0.001) &&
        (gameId !== 'ludo' || (r.ludoPlayMode || 'solo') === (ludoPlayMode === 'team' ? 'team' : 'solo')) &&
        (r.lifecycle === 'WAITING_FOR_PLAYERS' ||
          r.lifecycle === 'PLAYERS_JOINING' ||
          r.lifecycle === 'READY_CHECK') &&
        r.participants.length < r.maxPlayers &&
        !r.participants.some((p) => p.userId === user.id) &&
        !store.getAdminTeamParticipantConflict(
          [...r.participants.map((p) => p.userId), ...(r.approvedUserIds || [])],
          user.id
        )
    );

    if (openPaidRoom) {
      if (!Array.isArray(openPaidRoom.approvedUserIds)) openPaidRoom.approvedUserIds = [openPaidRoom.hostId];
      if (!openPaidRoom.approvedUserIds.includes(user.id)) {
        openPaidRoom.approvedUserIds.push(user.id);
      }
      const charged = store.chargeMatchEntryFee(openPaidRoom, user.id);
      if (!charged.ok) {
        res.status(400).json({ error: charged.error || 'Could not stake entry fee' });
        return;
      }
      emitWalletUpdate(walletOwnerId);
      emitWalletUpdate(ADMIN_TREASURY_ID);
      broadcastToRoom(openPaidRoom.id, 'room:state', openPaidRoom);
      broadcastRoomsSnapshot();
      res.json({
        room: openPaidRoom,
        matched: true,
        wallet: store.getOrCreateUsdtWallet(walletOwnerId),
      });
      return;
    }

    const createdPaid = createRoomOnServer(
      user.id,
      gameId,
      false,
      resolvedMaxPlayers,
      ludoTimeMode,
      ludoPlayMode,
      { entryFeeUsdt: feeUsdt }
    );
    if (!createdPaid.ok) {
      res.status(400).json({ error: createdPaid.error });
      return;
    }
    emitWalletUpdate(walletOwnerId);
    emitWalletUpdate(ADMIN_TREASURY_ID);
    res.json({
      room: createdPaid.room,
      matched: false,
      wallet: store.getOrCreateUsdtWallet(walletOwnerId),
    });
    return;
  }

  // Find open free public room for this game
  const openRoom = Array.from(store.rooms.values()).find(
    (r) =>
      r.gameId === gameId &&
      r.isPublic &&
      !(r.entryFeeUsdt && r.entryFeeUsdt > 0) &&
      (r.lifecycle === 'WAITING_FOR_PLAYERS' || r.lifecycle === 'PLAYERS_JOINING') &&
      r.participants.length < r.maxPlayers &&
      !r.participants.some((p) => p.userId === user.id)
  );

  if (openRoom) {
    res.json({ room: openRoom, matched: true });
    return;
  }

  const created = createRoomOnServer(
    user.id,
    gameId,
    true,
    resolvedMaxPlayers,
    ludoTimeMode,
    ludoPlayMode
  );
  if (!created.ok) {
    res.status(400).json({ error: created.error });
    return;
  }
  res.json({ room: created.room, matched: false });
});

// External Game Connector Webhook (allows other projects to submit match scores without editing this codebase)
app.post('/api/connector/score', (req, res) => {
  const roomId = String(req.body?.roomId || '');
  const secret = String(req.headers['x-playhive-secret'] || req.body?.webhookSecret || '');
  const scores = req.body?.scores as Record<string, number> | undefined;
  const winnerIds = Array.isArray(req.body?.winnerIds) ? req.body.winnerIds.map(String) : [];

  const room = store.rooms.get(roomId);
  if (!room) {
    res.status(404).json({ error: 'Room not found' });
    return;
  }
  const game = store.games.get(room.gameId);
  if (!game || game.sourceType !== 'external' || !game.externalConfig) {
    res.status(400).json({ error: 'Not an external connected game room' });
    return;
  }
  if (!secret || !constantTimeCompare(secret, game.externalConfig.webhookSecret)) {
    res.status(403).json({ error: 'Invalid external game webhook secret' });
    return;
  }

  // Anti-cheat sanity check on submitted external scores
  if (scores) {
    for (const [uid, val] of Object.entries(scores)) {
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 1000000) {
        res.status(400).json({ error: `Score out of valid bounds for ${uid}` });
        return;
      }
    }
  }

  finalizeRoomMatch(room, winnerIds, scores);
  res.json({ ok: true, room });
});

// ==========================================
// 4. SOCIAL, FRIENDS, LEADERBOARDS & TOURNAMENTS
// ==========================================

app.get('/api/social/overview', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const myFriends = store.friends.filter(
    (f) => f.userId === user.id || f.friendId === user.id
  );

  const players: SocialPlayerView[] = Array.from(store.users.values())
    .filter((u) => u.id !== user.id && u.status === 'active')
    .map((u) => {
      const rel = myFriends.find(
        (f) =>
          (f.userId === user.id && f.friendId === u.id) ||
          (f.friendId === user.id && f.userId === u.id)
      );
      const isFriend = rel?.status === 'accepted';
      const relationStatus: SocialPlayerView['relationStatus'] = !rel
        ? 'none'
        : rel.status === 'accepted'
        ? 'accepted'
        : rel.requesterId === user.id
        ? 'pending_sent'
        : 'pending_received';

      const ranking = computePlayerRanking(u);
      const base: SocialPlayerView = {
        id: u.id,
        username: u.username,
        avatarId: u.avatarId,
        equippedFrame: u.equippedFrame,
        isFriend,
        relationStatus,
        ranking,
        winRate: ranking.winRate,
      };

      // Accepted friends see full friend details / user credentials
      if (isFriend) {
        base.credentials = {
          userId: u.id,
          username: u.username,
          email: u.email,
          platform: u.platform,
          onlineStatus: u.onlineStatus,
          bio: u.bio,
          level: u.level,
          xp: u.xp,
          subscription: u.subscription,
          matchesPlayed: u.stats.matchesPlayed,
          wins: u.stats.wins,
          bestStreak: u.stats.bestStreak,
        };
      }
      return base;
    });

  const myInvitations = store.invitations.filter((i) => i.toUserId === user.id).slice(0, 15);
  const globalChat = store.chatMessages.filter((m) => m.channel === 'global').slice(-50);

  res.json({
    players,
    friends: myFriends,
    invitations: myInvitations,
    globalChat,
  });
});

app.post('/api/social/invite-to-play', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const targetUserId = String(req.body?.targetUserId || '');
  const gameId = String(req.body?.gameId || 'ludo');
  const target = store.users.get(targetUserId);
  if (!target || target.id === user.id) {
    res.status(404).json({ error: 'Target player not found' });
    return;
  }

  let room = Array.from(store.rooms.values()).find(
    (r) =>
      r.lifecycle !== 'RESULTS_AND_REWARDS' &&
      r.participants.some((p) => p.userId === user.id)
  );
  if (!room) {
    const created = createRoomOnServer(user.id, gameId, false, gameId === 'tictactoe' ? 2 : 4, 'classic');
    if (!created.ok || !created.room) {
      res.status(400).json({ error: created.error || 'Could not create invite room' });
      return;
    }
    room = created.room;
  }

  const inv = {
    id: `inv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    roomId: room.id,
    roomCode: room.code,
    gameId: room.gameId,
    gameTitle: room.gameTitle,
    fromUserId: user.id,
    fromUsername: user.username,
    toUserId: target.id,
    createdAt: Date.now(),
  };
  store.invitations.unshift(inv);
  broadcastToUser(target.id, 'room:invited', inv);
  pushUserNotification({
    recipientUserId: target.id,
    category: 'invite',
    priority: 'important',
    title: `Game Invitation from ${user.username}`,
    message: `${user.username} invited you to ${room.gameTitle} (Room Code: ${room.code}).`,
    targetView: 'social',
  });
  res.json({ ok: true, room, invitation: inv });
});

app.get('/api/family', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const { familyGroupId, members, pendingInvites } = store.getFamilyMembersForUser(user.id);
  const channel = `family:${familyGroupId}`;
  const chatMessages = store.chatMessages.filter((m) => m.channel === channel).slice(-60);
  res.json({ familyGroupId, channel, members, pendingInvites, chatMessages });
});

app.post('/api/family/members', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const identifier = String(req.body?.identifier || '').trim();
  const customName = String(req.body?.name || '').trim().slice(0, 32);
  const validRels: FamilyRelationship[] = ['Parent', 'Spouse', 'Sibling', 'Child', 'Cousin', 'Relative'];
  const relationship = (
    validRels.includes(req.body?.relationship) ? req.body.relationship : 'Relative'
  ) as FamilyRelationship;

  if (!identifier && !customName) {
    res.status(400).json({ error: 'Enter a family member name, email, phone, or Play Hive User ID' });
    return;
  }

  const familyGroupId = store.getOrCreateFamilyGroupId(user.id);
  const norm = identifier.toLowerCase();
  const normPhone = identifier ? store.normalizePhone(identifier) : '';
  const matchedUser =
    Array.from(store.users.values()).find(
      (u) =>
        u.id !== user.id &&
        (u.id.toLowerCase() === norm ||
          u.username.toLowerCase() === norm ||
          (u.email && u.email.toLowerCase() === norm) ||
          (normPhone && u.phone && store.normalizePhone(u.phone) === normPhone))
    ) || null;

  const duplicate = store.familyMembers.find(
    (m) =>
      (m.familyGroupId === familyGroupId ||
        (matchedUser &&
          ((m.ownerUserId === user.id && m.memberUserId === matchedUser.id) ||
            (m.ownerUserId === matchedUser.id && m.memberUserId === user.id)))) &&
      ((matchedUser && (m.memberUserId === matchedUser.id || m.ownerUserId === matchedUser.id)) ||
        (identifier && m.contactOrHandle.toLowerCase() === norm))
  );
  if (duplicate) {
    res.status(409).json({
      error:
        duplicate.status === 'pending'
          ? 'A Family Zone invitation is already pending with this member'
          : 'This family member is already in your Family Zone',
    });
    return;
  }

  const isRegistered = Boolean(matchedUser);
  const member: FamilyMember = {
    id: `fam_${crypto.randomBytes(5).toString('hex')}`,
    familyGroupId,
    ownerUserId: user.id,
    memberUserId: matchedUser?.id,
    name: matchedUser ? matchedUser.username : customName || identifier,
    relationship,
    contactOrHandle: identifier || customName,
    avatarId: matchedUser?.avatarId || 'bee_ace',
    isRegistered,
    status: isRegistered ? 'pending' : 'accepted',
    onlineStatus: matchedUser?.onlineStatus,
    addedAt: Date.now(),
  };

  store.familyMembers.push(member);
  store.scheduleSave();

  if (matchedUser) {
    broadcastToUser(matchedUser.id, 'family:updated', store.getFamilyMembersForUser(matchedUser.id));
    pushUserNotification({
      recipientUserId: matchedUser.id,
      category: 'friend',
      priority: 'important',
      title: 'Family Zone Invitation',
      message: `${user.username} invited you to join their Family Zone as ${relationship}. Accept the invitation to connect.`,
      createdByName: user.username,
      targetView: 'profile',
      meta: {
        kind: 'family_invite',
        familyMemberId: member.id,
        fromUserId: user.id,
        fromUsername: user.username,
        relationship,
      },
    });
  }
  const updated = store.getFamilyMembersForUser(user.id);
  res.json({ ok: true, pendingAcceptance: isRegistered, member, ...updated });
});

app.post('/api/family/respond', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const memberId = String(req.body?.memberId || '').trim();
  const action = req.body?.action === 'accept' ? 'accept' : req.body?.action === 'decline' ? 'decline' : '';
  if (!memberId || !action) {
    res.status(400).json({ error: 'Valid invitation ID and action (accept or decline) required' });
    return;
  }

  const idx = store.familyMembers.findIndex(
    (m) => m.id === memberId && m.memberUserId === user.id && m.status === 'pending'
  );
  if (idx === -1) {
    res.status(404).json({ error: 'Family invitation not found or already handled' });
    return;
  }

  const invite = store.familyMembers[idx];
  const inviter = store.users.get(invite.ownerUserId);

  if (action === 'decline') {
    store.familyMembers.splice(idx, 1);
    store.scheduleSave();
    if (inviter) {
      broadcastToUser(inviter.id, 'family:updated', store.getFamilyMembersForUser(inviter.id));
      pushUserNotification({
        recipientUserId: inviter.id,
        category: 'friend',
        priority: 'info',
        title: 'Family Invitation Declined',
        message: `${user.username} declined your Family Zone invitation.`,
        targetView: 'profile',
      });
    }
    const updated = store.getFamilyMembersForUser(user.id);
    res.json({ ok: true, action: 'decline', ...updated });
    return;
  }

  // Accept: unify into the inviter's Family Circle so both users become connected family members
  const prevGroupId = user.familyGroupId;
  invite.status = 'accepted';
  user.familyGroupId = invite.familyGroupId;
  if (inviter && !inviter.familyGroupId) {
    inviter.familyGroupId = invite.familyGroupId;
  }

  if (prevGroupId && prevGroupId !== invite.familyGroupId) {
    for (const m of store.familyMembers) {
      if (m.familyGroupId === prevGroupId && m.status !== 'pending') {
        m.familyGroupId = invite.familyGroupId;
        if (m.memberUserId) {
          const peer = store.users.get(m.memberUserId);
          if (peer) peer.familyGroupId = invite.familyGroupId;
        }
      }
    }
  }

  store.scheduleSave();
  if (inviter) {
    broadcastToUser(inviter.id, 'family:updated', store.getFamilyMembersForUser(inviter.id));
    pushUserNotification({
      recipientUserId: inviter.id,
      category: 'friend',
      priority: 'important',
      title: 'Family Invitation Accepted',
      message: `${user.username} accepted your Family Zone invitation. You are now connected as family members!`,
      createdByName: user.username,
      targetView: 'profile',
    });
  }
  const updated = store.getFamilyMembersForUser(user.id);
  res.json({ ok: true, action: 'accept', member: invite, ...updated });
});

app.delete('/api/family/members/:id', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const familyGroupId = store.getOrCreateFamilyGroupId(user.id);
  const idx = store.familyMembers.findIndex(
    (m) =>
      m.id === req.params.id &&
      (m.familyGroupId === familyGroupId || m.ownerUserId === user.id || m.memberUserId === user.id)
  );
  if (idx === -1) {
    res.status(404).json({ error: 'Family member not found' });
    return;
  }
  const [removed] = store.familyMembers.splice(idx, 1);
  const peerId = removed.memberUserId === user.id ? removed.ownerUserId : removed.memberUserId;
  if (peerId) {
    const linked = store.users.get(peerId);
    if (linked && linked.familyGroupId === familyGroupId) {
      const stillInGroup = store.familyMembers.some(
        (m) =>
          m.status !== 'pending' &&
          m.familyGroupId === familyGroupId &&
          (m.ownerUserId === peerId || m.memberUserId === peerId)
      );
      if (!stillInGroup) {
        linked.familyGroupId = undefined;
      }
    }
    broadcastToUser(peerId, 'family:updated', store.getFamilyMembersForUser(peerId));
  }
  store.scheduleSave();
  const updated = store.getFamilyMembersForUser(user.id);
  res.json({ ok: true, ...updated });
});

app.post('/api/social/friend-request', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const targetId = String(req.body?.targetUserId || '');
  if (!targetId || targetId === user.id || !store.users.has(targetId)) {
    res.status(400).json({ error: 'Invalid target player' });
    return;
  }
  const exists = store.friends.find(
    (f) =>
      (f.userId === user.id && f.friendId === targetId) ||
      (f.userId === targetId && f.friendId === user.id)
  );
  if (exists) {
    res.status(409).json({ error: 'Friend request or connection already exists' });
    return;
  }
  const rel = {
    userId: user.id,
    friendId: targetId,
    status: 'pending' as const,
    requesterId: user.id,
    createdAt: Date.now(),
  };
  store.friends.push(rel);
  broadcastToUser(targetId, 'social:friend_request', { from: user.username });
  pushUserNotification({
    recipientUserId: targetId,
    category: 'friend',
    priority: 'info',
    title: 'New Friend Request',
    message: `${user.username} sent you a friend request on Play Hive.`,
    targetView: 'social',
  });
  res.json({ ok: true, relation: rel });
});

app.post('/api/social/friend-respond', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const requesterId = String(req.body?.requesterId || '');
  const accept = Boolean(req.body?.accept);
  const idx = store.friends.findIndex(
    (f) =>
      f.status === 'pending' &&
      ((f.userId === requesterId && f.friendId === user.id) ||
        (f.friendId === requesterId && f.userId === user.id))
  );
  if (idx === -1) {
    res.status(404).json({ error: 'Pending request not found' });
    return;
  }
  if (accept) {
    store.friends[idx].status = 'accepted';
    pushUserNotification({
      recipientUserId: requesterId,
      category: 'friend',
      priority: 'info',
      title: 'Friend Request Accepted',
      message: `${user.username} accepted your friend request!`,
      targetView: 'social',
    });
    res.json({ ok: true, relation: store.friends[idx] });
  } else {
    store.friends.splice(idx, 1);
    res.json({ ok: true });
  }
});

app.post('/api/social/report', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const targetUserId = String(req.body?.targetUserId || '');
  const reason = String(req.body?.reason || '').trim().slice(0, 180);
  const context = String(req.body?.context || 'chat').trim().slice(0, 120);
  const target = store.users.get(targetUserId);
  if (!target || !reason) {
    res.status(400).json({ error: 'Target user and reason required' });
    return;
  }
  const report = {
    id: `rep_${Date.now()}`,
    reporterId: user.id,
    reporterName: user.username,
    targetUserId: target.id,
    targetUsername: target.username,
    reason,
    context,
    status: 'open' as const,
    createdAt: Date.now(),
  };
  store.reports.unshift(report);
  pushAdminNotification({
    category: 'moderation',
    priority: 'alert',
    title: `Moderation Report: ${target.username}`,
    message: `Reported by ${user.username} — "${reason}"`,
    targetView: 'admin',
  });
  res.json({ ok: true, report });
});

app.get('/api/leaderboards', (req, res) => {
  const gameId = String(req.query.gameId || 'global');
  const users = Array.from(store.users.values()).filter((u) => u.status === 'active');

  if (gameId === 'global') {
    const entries = users
      .sort((a, b) => b.xp - a.xp || b.stats.wins - a.stats.wins)
      .slice(0, 50)
      .map((u, idx) => {
        const ranking = computePlayerRanking(u);
        return {
          rank: idx + 1,
          userId: u.id,
          username: u.username,
          avatarId: u.avatarId,
          equippedFrame: u.equippedFrame,
          xp: u.xp,
          level: u.level,
          wins: u.stats.wins,
          matchesPlayed: u.stats.matchesPlayed,
          winRate: ranking.winRate,
          ranking,
        };
      });
    res.json({ entries, matchHistory: store.matchHistory.slice(0, 20) });
    return;
  }

  // Per-game stats computed from matchHistory
  const perPlayer = new Map<string, { wins: number; matches: number; bestScore: number }>();
  for (const m of store.matchHistory) {
    if (m.gameId !== gameId || m.flaggedSuspicious) continue;
    for (const p of m.players) {
      if (p.userId.startsWith('bot_')) continue;
      const cur = perPlayer.get(p.userId) || { wins: 0, matches: 0, bestScore: 0 };
      cur.matches += 1;
      if (p.isWinner) cur.wins += 1;
      cur.bestScore = Math.max(cur.bestScore, p.score);
      perPlayer.set(p.userId, cur);
    }
  }

  const entries = Array.from(perPlayer.entries())
    .map(([uid, st]) => {
      const u = store.users.get(uid);
      const ranking = u
        ? computePlayerRanking(u)
        : computePlayerRanking({
            xp: st.bestScore,
            stats: {
              matchesPlayed: st.matches,
              wins: st.wins,
              losses: Math.max(0, st.matches - st.wins),
              draws: 0,
              winStreak: 0,
              bestStreak: st.wins,
            },
          });
      return {
        rank: 0,
        userId: uid,
        username: u?.username || 'Player',
        avatarId: u?.avatarId || 'bee_ace',
        equippedFrame: u?.equippedFrame || 'frame_honeycomb',
        xp: st.bestScore,
        level: u?.level || 1,
        wins: st.wins,
        matchesPlayed: st.matches,
        winRate: st.matches ? Math.round((st.wins / st.matches) * 100) : 0,
        ranking,
      };
    })
    .sort((a, b) => b.wins - a.wins || b.xp - a.xp)
    .map((e, i) => ({ ...e, rank: i + 1 }));

  res.json({
    entries,
    matchHistory: store.matchHistory.filter((m) => m.gameId === gameId).slice(0, 20),
  });
});

app.get('/api/tournaments', (req, res) => {
  const user = getAuthUser(req);
  const privateCode = String(req.query.privateCode || '').trim().toUpperCase();
  const tournaments = Array.from(store.tournaments.values())
    .filter((t) => {
      if (t.visibility === 'global') return true;
      if (user?.role === 'admin') return true;
      if (user && t.participants.some((p) => p.userId === user.id)) return true;
      if (privateCode && t.privateCode && t.privateCode === privateCode) return true;
      return false;
    })
    .map((t) => store.serializeTournamentForUser(t, user?.id));
  res.json({ tournaments });
});

app.get('/api/tournaments/:id/pods', (req, res) => {
  const user = getAuthUser(req);
  const privateCode = String(req.query.privateCode || '').trim().toUpperCase();
  const t = store.tournaments.get(req.params.id);
  if (!t) {
    res.status(404).json({ error: 'Tournament not found' });
    return;
  }
  const canView =
    t.visibility === 'global' ||
    user?.role === 'admin' ||
    Boolean(user && t.participants.some((p) => p.userId === user.id)) ||
    Boolean(privateCode && t.privateCode && t.privateCode === privateCode);
  if (!canView) {
    res.status(403).json({ error: 'Private tournament access denied' });
    return;
  }
  const result = store.queryTournamentPods(t.id, {
    round: req.query.round ? Number(req.query.round) : undefined,
    page: req.query.page ? Number(req.query.page) : 1,
    limit: req.query.limit ? Number(req.query.limit) : 24,
    search: typeof req.query.search === 'string' ? req.query.search : '',
    userId: user?.id,
  });
  res.json(result);
});

app.post('/api/tournaments/:id/enter-my-match', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const t = store.tournaments.get(req.params.id);
  if (!t) {
    res.status(404).json({ error: 'Tournament not found' });
    return;
  }
  if (t.status !== 'IN_PROGRESS') {
    res.status(400).json({ error: 'Tournament bracket is not active' });
    return;
  }
  const myMatch = [...t.matches]
    .reverse()
    .find((m) => m.status === 'active' && store.getTournamentPodPlayers(m).includes(user.id));
  if (!myMatch) {
    res.status(404).json({ error: 'No active pod match assigned to your account' });
    return;
  }
  if (myMatch.roomId && store.rooms.has(myMatch.roomId)) {
    const existingRoom = store.rooms.get(myMatch.roomId)!;
    res.json({ ok: true, roomId: existingRoom.id, room: existingRoom });
    return;
  }

  const podPlayers = store.getTournamentPodPlayers(myMatch).filter((uid) => store.users.has(uid));
  if (podPlayers.length < 2) {
    res.status(400).json({ error: 'Waiting for pod opponents' });
    return;
  }

  const created = createRoomOnServer(
    podPlayers[0],
    t.gameId,
    t.visibility === 'global',
    podPlayers.length,
    'classic',
    'solo'
  );
  if (!created.ok || !created.room) {
    res.status(400).json({ error: created.error || 'Could not launch pod match' });
    return;
  }
  const room = created.room;
  for (let idx = 1; idx < podPlayers.length; idx++) {
    const pUser = store.users.get(podPlayers[idx]);
    if (!pUser) continue;
    room.participants.push({
      userId: pUser.id,
      username: pUser.username,
      avatarId: pUser.avatarId,
      equippedFrame: pUser.equippedFrame,
      platform: pUser.platform,
      isHost: false,
      isReady: true,
      isBot: false,
      isSpectator: false,
      connected: true,
      disconnectedAt: null,
      seatIndex: idx,
      score: 0,
    });
  }
  room.tournamentId = t.id;
  room.tournamentMatchId = myMatch.id;
  room.tournamentVisibility = t.visibility;
  room.lifecycle = 'GAME_STARTED';
  room.startedAt = Date.now();
  const ids = room.participants.map((p) => p.userId);
  if (t.gameId === 'tictactoe') room.gameState = createTicTacToeState(ids, 3);
  else if (t.gameId === 'ludo') room.gameState = createLudoState(ids);
  else if (t.gameId === 'snake-arena') {
    room.gameState = createSnakeArenaState(
      room.participants.map((p) => ({ userId: p.userId, username: p.username }))
    );
  }
  myMatch.roomId = room.id;
  t.activeRoomId = room.id;

  for (const pid of ids) {
    if (pid !== user.id) {
      pushUserNotification({
        recipientUserId: pid,
        category: 'tournament',
        priority: 'important',
        title: `Your ${t.title} Match Is Ready!`,
        message: `Round ${myMatch.round} Pod #${myMatch.podIndex || 1} has started in Room ${room.code}. Join now!`,
        targetView: 'rooms',
        meta: { roomId: room.id, roomCode: room.code },
      });
    }
  }
  broadcastTournamentsSnapshot();
  broadcastRoomsSnapshot();
  broadcastToRoom(room.id, 'room:state', room);
  res.json({ ok: true, roomId: room.id, room });
});

app.post('/api/tournaments/:id/join', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const t = store.tournaments.get(req.params.id);
  if (!t) {
    res.status(404).json({ error: 'Tournament not found' });
    return;
  }
  if (t.status !== 'REGISTRATION') {
    res.status(400).json({ error: 'Registration is closed for this tournament' });
    return;
  }
  if (req.body?.acceptedTerms !== true) {
    res.status(400).json({ error: 'You must accept the Tournament Terms & Conditions to register' });
    return;
  }
  if (t.entryType === 'premium' && user.subscription !== 'premium') {
    res.status(403).json({ error: 'Hive Pro membership required to enter this tournament' });
    return;
  }
  const existing = t.participants.find((p) => p.userId === user.id);
  if (existing) {
    res.status(409).json({ error: `Registration status: ${existing.approvalStatus}` });
    return;
  }
  const isEntryFeeTournament = t.entryType === 'premium' || Boolean(t.entryFeeUsdt && t.entryFeeUsdt > 0);
  if (
    isEntryFeeTournament &&
    store.getAdminTeamParticipantConflict(
      t.participants.filter((p) => p.approvalStatus !== 'rejected').map((p) => p.userId),
      user.id
    )
  ) {
    res.status(403).json({
      error:
        'An Admin Team member is already registered in this entry-fee tournament. Two Admin Team members cannot play in the same entry-fee tournament.',
    });
    return;
  }
  let approvedCount = 0;
  for (const p of t.participants) {
    if (p.approvalStatus === 'approved') approvedCount += 1;
  }
  if (approvedCount >= t.maxParticipants) {
    res.status(400).json({ error: 'Tournament approved roster is full' });
    return;
  }

  let walletAfterEntry: UsdtWallet | undefined;
  if (t.entryFeeUsdt && t.entryFeeUsdt > 0) {
    const walletOwnerId = user.role === 'admin' ? ADMIN_TREASURY_ID : user.id;
    if (!requireWalletPassword(walletOwnerId, req.body?.walletPassword, res)) {
      return;
    }
    const charged = store.chargeTournamentEntryFee(t, user.id);
    if (!charged.ok) {
      res.status(400).json({ error: charged.error || 'Could not charge tournament USDT entry fee' });
      return;
    }
    emitWalletUpdate(walletOwnerId);
    emitWalletUpdate(ADMIN_TREASURY_ID);
    walletAfterEntry = store.getOrCreateUsdtWallet(walletOwnerId);
  }

  t.participants.push({
    userId: user.id,
    username: user.username,
    avatarId: user.avatarId,
    seed: t.participants.length + 1,
    eliminated: false,
    points: 0,
    approvalStatus: 'pending',
    acceptedTermsAt: Date.now(),
  });
  if (!user.achievements.includes('tournament_entry')) {
    user.achievements.push('tournament_entry');
    user.xp += ACHIEVEMENT_DEFS.tournament_entry.xpReward;
  }
  store.scheduleSave();
  broadcastTournamentsSnapshot();
  pushAdminNotification({
    category: 'tournament',
    priority: 'info',
    title: 'Tournament Registration Pending',
    message: `${user.username} applied to enter "${t.title}"${t.entryFeeUsdt && t.entryFeeUsdt > 0 ? ` (${t.entryFeeUsdt.toFixed(2)} USDT escrowed)` : ''}.`,
    targetView: 'admin',
  });
  res.json({
    ok: true,
    tournament: store.serializeTournamentForUser(t, user.id),
    user,
    wallet: walletAfterEntry,
  });
});

// ==========================================
// 4B. NOTIFICATION SYSTEM (USER & ADMIN)
// ==========================================

app.get('/api/notifications', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  res.json(store.getNotificationsForUser(user));
});

app.post('/api/notifications/:id/read', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const ok = store.markNotificationRead(req.params.id, user);
  if (!ok) {
    res.status(404).json({ error: 'Notification not found' });
    return;
  }
  res.json({ ok: true, ...store.getNotificationsForUser(user) });
});

app.post('/api/notifications/read-all', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const requestedAudience = req.body?.audience;
  let audience: NotificationAudience | undefined;
  if (requestedAudience === 'user') audience = 'user';
  else if (requestedAudience === 'admin') {
    if (user.role !== 'admin') {
      res.status(403).json({ error: 'Admin privileges required' });
      return;
    }
    audience = 'admin';
  }
  store.markAllNotificationsRead(user, audience);
  res.json({ ok: true, ...store.getNotificationsForUser(user) });
});

app.delete('/api/notifications/:id', requireAuth, (req, res) => {
  const user = (req as express.Request & { authUser: UserProfile }).authUser;
  const ok = store.deleteNotificationForUser(req.params.id, user);
  if (!ok) {
    res.status(404).json({ error: 'Notification not found or cannot be deleted' });
    return;
  }
  res.json({ ok: true, ...store.getNotificationsForUser(user) });
});

// ==========================================
// 5. CMS & SEO PUBLIC ENDPOINTS
// ==========================================

app.get('/api/cms', (_req, res) => {
  const pages = Array.from(store.cmsPages.values()).filter((p) => p.published);
  res.json({ pages, seo: store.seoSettings });
});

// ==========================================
// 6. ADMINISTRATION DASHBOARD ENDPOINTS
// ==========================================

app.get('/api/admin/overview', requireAdmin, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const liveStats = getLiveActiveStats();
  const users = Array.from(store.users.values()).map((u) => {
    store.refreshRetention(u);
    return {
      ...store.serializeUserWithProtection(u),
      totalPlayTimeSec: getEffectivePlayTimeSec(u.id),
      onlineStatus: liveStats.liveConnectedUserIds.includes(u.id)
        ? u.onlineStatus === 'offline'
          ? 'online'
          : u.onlineStatus
        : u.onlineStatus,
    };
  });
  const rooms = Array.from(store.rooms.values()).map((r) => ({ ...r, gameState: undefined }));
  const games = Array.from(store.games.values());

  const activeAccounts = users.filter((u) => u.status === 'active').length;
  const deactivatedAccounts = users.filter((u) => u.status !== 'active').length;
  const retainedUsers = users.filter((u) => u.isRetained).length;
  const retentionRatePct = users.length > 0 ? Math.round((retainedUsers / users.length) * 100) : 0;
  const totalPlayTimeSec = users.reduce((acc, u) => acc + (u.totalPlayTimeSec || 0), 0);

  res.json({
    metrics: {
      totalUsers: users.length,
      onlineUsers: users.filter((u) => u.onlineStatus !== 'offline').length,
      liveActiveUsers: liveStats.liveActiveUsers,
      liveVisitors: liveStats.liveVisitors,
      activeAccounts,
      deactivatedAccounts,
      retainedUsers,
      retentionRatePct,
      totalPlayTimeSec,
      activeRooms: rooms.length,
      activeSessions: rooms.filter((r) => r.lifecycle === 'GAME_STARTED').length,
      totalMatches: store.matchHistory.length + 455,
      premiumMembers: users.filter((u) => u.subscription === 'premium').length,
      openReports: store.reports.filter((r) => r.status === 'open').length,
      revenueUsd: store.transactions
        .filter((t) => t.status === 'completed')
        .reduce((acc, t) => acc + t.amountUsd, 0),
    },
    liveConnectedUserIds: liveStats.liveConnectedUserIds,
    users,
    adminTeam: store.getAdminTeamWithMatches(),
    rooms,
    games,
    tournaments: Array.from(store.tournaments.values()).map((t) =>
      store.serializeTournamentForUser(t, adminUser.id)
    ),
    cmsPages: Array.from(store.cmsPages.values()),
    seo: store.seoSettings,
    googleAuth: store.getGoogleAuthAdminView(),
    paymentSettings: store.paymentSettings,
    supportedChains: USDT_SUPPORTED_CHAINS,
    adminWallet: store.getAdminTreasuryWallet(),
    userWallets: Array.from(store.users.values())
      .filter((u) => u.role !== 'admin')
      .map((u) => store.getOrCreateUsdtWallet(u.id)),
    walletTransfers: store.usdtTransfers.slice(0, 80),
    announcements: store.announcements,
    adminNotifications: store.getNotificationsForUser(adminUser).adminNotifications,
    reports: store.reports,
    transactions: store.transactions,
    recentChat: store.chatMessages.slice(-40),
    matchHistory: store.matchHistory.slice(0, 30),
    persistence: store.getPersistenceInfo(),
    analytics: {
      dailyActiveUsers: [
        { day: 'Mon', dau: 320, matches: 610 },
        { day: 'Tue', dau: 385, matches: 740 },
        { day: 'Wed', dau: 412, matches: 810 },
        { day: 'Thu', dau: 468, matches: 920 },
        { day: 'Fri', dau: 540, matches: 1120 },
        { day: 'Sat', dau: 690, matches: 1490 },
        { day: 'Sun', dau: 645 + users.length, matches: 1380 + store.matchHistory.length },
      ],
      platformShare: {
        web: users.filter((u) => u.platform === 'web').length || 1,
        android: users.filter((u) => u.platform === 'android').length,
        desktop: users.filter((u) => u.platform === 'desktop').length,
      },
    },
  });
});

app.get('/api/admin/users/:id/details', requireAdmin, (req, res) => {
  const target = store.users.get(req.params.id);
  if (!target) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  const liveStats = getLiveActiveStats();
  const isLiveOnline = liveStats.liveConnectedUserIds.includes(target.id);
  const ranking = computePlayerRanking(target);
  const friendsCount = store.friends.filter(
    (f) => f.status === 'accepted' && (f.userId === target.id || f.friendId === target.id)
  ).length;
  const recentMatches = store.matchHistory
    .filter((m) => m.players.some((p) => p.userId === target.id))
    .slice(0, 12);
  const tournamentsEntered = Array.from(store.tournaments.values())
    .filter((t) => t.participants.some((p) => p.userId === target.id))
    .map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      approvalStatus: t.participants.find((p) => p.userId === target.id)?.approvalStatus,
    }));

  res.json({
    user: {
      ...target,
      totalPlayTimeSec: getEffectivePlayTimeSec(target.id),
    },
    isLiveOnline,
    ranking,
    friendsCount,
    recentMatches,
    tournamentsEntered,
  });
});

app.patch('/api/admin/users/:id', requireAdmin, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const target = store.users.get(req.params.id);
  if (!target) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  if (target.id === adminUser.id) {
    if (req.body?.status && req.body.status !== 'active') {
      res.status(400).json({ error: 'You cannot deactivate or suspend your own active admin account' });
      return;
    }
    if (req.body?.role && req.body.role !== 'admin') {
      res.status(400).json({ error: 'You cannot remove your own admin role' });
      return;
    }
  }
  const prevStatus = target.status;
  if (['active', 'deactivated', 'suspended', 'banned'].includes(req.body?.status)) {
    target.status = req.body.status;
  }
  if (['player', 'moderator', 'admin'].includes(req.body?.role)) {
    target.role = req.body.role;
  }
  if (['free', 'premium'].includes(req.body?.subscription)) {
    target.subscription = req.body.subscription;
  }
  if (target.status !== 'active') {
    target.onlineStatus = 'offline';
    broadcastToUser(target.id, 'user:updated', store.serializeUserWithProtection(target));
    store.invalidateUserSessions(target.id);
  } else {
    broadcastToUser(target.id, 'user:updated', store.serializeUserWithProtection(target));
    if (prevStatus !== 'active') {
      pushUserNotification({
        recipientUserId: target.id,
        category: 'system',
        priority: 'important',
        title: 'Account Reactivated',
        message: 'Your Play Hive account has been reactivated by an administrator.',
        targetView: 'profile',
      });
    }
  }
  store.saveNow();
  res.json({
    ok: true,
    user: { ...store.serializeUserWithProtection(target), totalPlayTimeSec: getEffectivePlayTimeSec(target.id) },
  });
});

// Admin Team Management (Add/Edit/Delete/Toggle Never-Lose protection by User ID, Email, or Phone)
function notifyMatchedTeamUsers(member: AdminTeamMember, extraUsers: UserProfile[] = []) {
  const notified = new Set<string>();
  for (const u of store.users.values()) {
    if (store.matchesAdminTeamMember(u, member)) {
      notified.add(u.id);
      broadcastToUser(u.id, 'user:updated', store.serializeUserWithProtection(u));
    }
  }
  for (const u of extraUsers) {
    if (!notified.has(u.id)) {
      notified.add(u.id);
      broadcastToUser(u.id, 'user:updated', store.serializeUserWithProtection(u));
    }
  }
}

app.get('/api/admin/team', requireAdmin, (_req, res) => {
  res.json({ members: store.getAdminTeamWithMatches() });
});

app.post('/api/admin/team', requireAdmin, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const userId = String(req.body?.userId || '').trim().slice(0, 80);
  const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 120);
  const phone = String(req.body?.phone || '').trim().slice(0, 32);
  const label = String(req.body?.label || '').trim().slice(0, 60);
  const neverLose = req.body?.neverLose !== false;

  if (!userId && !email && !phone) {
    res.status(400).json({ error: 'Provide at least one of User ID, Email, or Phone Number' });
    return;
  }

  const now = Date.now();
  const member: AdminTeamMember = {
    id: `team_${now}_${crypto.randomBytes(3).toString('hex')}`,
    ...(userId ? { userId } : {}),
    ...(email ? { email } : {}),
    ...(phone ? { phone } : {}),
    ...(label ? { label } : {}),
    neverLose,
    createdAt: now,
    updatedAt: now,
    createdById: adminUser.id,
  };
  store.adminTeam.set(member.id, member);
  store.saveNow();
  notifyMatchedTeamUsers(member);
  res.json({ ok: true, member, members: store.getAdminTeamWithMatches() });
});

app.put('/api/admin/team/:id', requireAdmin, (req, res) => {
  const existing = store.adminTeam.get(req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Admin team member not found' });
    return;
  }

  const prevMatched = Array.from(store.users.values()).filter((u) =>
    store.matchesAdminTeamMember(u, existing)
  );

  const userId =
    req.body?.userId !== undefined
      ? String(req.body.userId || '').trim().slice(0, 80)
      : existing.userId || '';
  const email =
    req.body?.email !== undefined
      ? String(req.body.email || '').trim().toLowerCase().slice(0, 120)
      : existing.email || '';
  const phone =
    req.body?.phone !== undefined
      ? String(req.body.phone || '').trim().slice(0, 32)
      : existing.phone || '';
  const label =
    req.body?.label !== undefined
      ? String(req.body.label || '').trim().slice(0, 60)
      : existing.label || '';

  if (!userId && !email && !phone) {
    res.status(400).json({ error: 'Provide at least one of User ID, Email, or Phone Number' });
    return;
  }

  const updated: AdminTeamMember = {
    ...existing,
    userId: userId || undefined,
    email: email || undefined,
    phone: phone || undefined,
    label: label || undefined,
    neverLose: typeof req.body?.neverLose === 'boolean' ? req.body.neverLose : existing.neverLose,
    updatedAt: Date.now(),
  };
  store.adminTeam.set(updated.id, updated);
  store.saveNow();
  notifyMatchedTeamUsers(updated, prevMatched);
  res.json({ ok: true, member: updated, members: store.getAdminTeamWithMatches() });
});

app.patch('/api/admin/team/:id/toggle', requireAdmin, (req, res) => {
  const member = store.adminTeam.get(req.params.id);
  if (!member) {
    res.status(404).json({ error: 'Admin team member not found' });
    return;
  }
  member.neverLose =
    typeof req.body?.neverLose === 'boolean' ? req.body.neverLose : !member.neverLose;
  member.updatedAt = Date.now();
  store.saveNow();
  notifyMatchedTeamUsers(member);
  res.json({ ok: true, member, members: store.getAdminTeamWithMatches() });
});

app.delete('/api/admin/team/:id', requireAdmin, (req, res) => {
  const existing = store.adminTeam.get(req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Admin team member not found' });
    return;
  }
  const prevMatched = Array.from(store.users.values()).filter((u) =>
    store.matchesAdminTeamMember(u, existing)
  );
  store.adminTeam.delete(existing.id);
  store.saveNow();
  for (const u of prevMatched) {
    broadcastToUser(u.id, 'user:updated', store.serializeUserWithProtection(u));
  }
  res.json({ ok: true, members: store.getAdminTeamWithMatches() });
});

// Admin Announcements (Global & Personal)
app.get('/api/admin/announcements', requireAdmin, (_req, res) => {
  res.json({ announcements: store.announcements });
});

app.post('/api/admin/announcements', requireAdmin, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const title = String(req.body?.title || '').trim().slice(0, 90);
  const message = String(req.body?.message || '').trim().slice(0, 500);
  const targetType: 'global' | 'personal' = req.body?.targetType === 'personal' ? 'personal' : 'global';
  const priority: AnnouncementPriority = ['info', 'important', 'alert'].includes(req.body?.priority)
    ? req.body.priority
    : 'important';

  if (!title || !message) {
    res.status(400).json({ error: 'Announcement title and message are required' });
    return;
  }

  let targetUserIds: string[] = [];
  let targetUsernames: string[] = [];

  if (targetType === 'personal') {
    const rawIds: string[] = Array.isArray(req.body?.targetUserIds)
      ? req.body.targetUserIds.map(String)
      : req.body?.targetUserId
      ? [String(req.body.targetUserId)]
      : [];
    const validTargets = rawIds
      .map((id) => store.users.get(id))
      .filter((u): u is UserProfile => Boolean(u));

    if (validTargets.length === 0) {
      res.status(400).json({ error: 'Select at least one player for a personal announcement' });
      return;
    }
    targetUserIds = Array.from(new Set(validTargets.map((u) => u.id)));
    targetUsernames = targetUserIds.map((id) => store.users.get(id)?.username || id);
  }

  const announcement: AdminAnnouncement = {
    id: `ann_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    title,
    message,
    targetType,
    targetUserIds,
    targetUsernames,
    priority,
    createdAt: Date.now(),
    createdById: adminUser.id,
    createdByName: adminUser.username,
  };
  store.announcements.unshift(announcement);

  if (targetType === 'global') {
    pushUserNotification({
      recipientUserId: 'all',
      category: 'announcement',
      priority,
      title,
      message,
      createdByName: adminUser.username,
      targetView: 'arcade',
    });
  } else {
    for (const uid of targetUserIds) {
      pushUserNotification({
        recipientUserId: uid,
        category: 'announcement',
        priority,
        title,
        message,
        createdByName: adminUser.username,
        targetView: 'profile',
      });
    }
  }

  pushAdminNotification({
    category: 'announcement',
    priority: 'info',
    title:
      targetType === 'global'
        ? `Global Announcement Sent: ${title}`
        : `Personal Notice Sent (${targetUsernames.join(', ')})`,
    message,
    createdByName: adminUser.username,
    targetView: 'admin',
  });

  res.json({ ok: true, announcement });
});

app.delete('/api/admin/announcements/:id', requireAdmin, (req, res) => {
  const before = store.announcements.length;
  store.announcements = store.announcements.filter((a) => a.id !== req.params.id);
  if (store.announcements.length === before) {
    res.status(404).json({ error: 'Announcement not found' });
    return;
  }
  res.json({ ok: true });
});

app.post('/api/admin/games', requireAdmin, (req, res) => {
  const title = String(req.body?.title || '').trim();
  const slug = String(req.body?.slug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-')).trim();
  const launchUrl = String(req.body?.launchUrl || '').trim();
  const allowedOrigin = String(req.body?.allowedOrigin || '').trim();
  const sourceType = req.body?.sourceType === 'external' ? 'external' : 'builtin';

  if (!title || !slug) {
    res.status(400).json({ error: 'Title and slug are required' });
    return;
  }
  if (sourceType === 'external') {
    if (!isSafeHttpUrl(launchUrl)) {
      res.status(400).json({ error: 'External launchUrl must be a valid http:// or https:// URL' });
      return;
    }
    if (allowedOrigin && !isSafeHttpUrl(allowedOrigin)) {
      res.status(400).json({ error: 'allowedOrigin must be a valid http:// or https:// origin URL' });
      return;
    }
  }

  const id = slug;
  const webhookSecret =
    String(req.body?.webhookSecret || '').trim() || `ph_sec_${crypto.randomBytes(12).toString('hex')}`;

  const game: GameDefinition = {
    id,
    slug,
    title,
    tagline: String(req.body?.tagline || 'Connected multiplayer module'),
    description: String(req.body?.description || 'External game connected via Play Hive SDK Bridge.'),
    category: (req.body?.category || 'Arcade') as GameDefinition['category'],
    minPlayers: Math.max(1, Number(req.body?.minPlayers || 2)),
    maxPlayers: Math.max(2, Math.min(8, Number(req.body?.maxPlayers || 4))),
    coverImage: String(req.body?.coverImage || '/src/assets/images/game_cover_snake_arena_1795810901576.jpg'),
    published: req.body?.published !== false,
    featured: Boolean(req.body?.featured),
    sourceType,
    supportsSpectators: req.body?.supportsSpectators !== false,
    supportsBots: Boolean(req.body?.supportsBots),
    externalConfig:
      sourceType === 'external'
        ? {
            launchUrl,
            webhookSecret,
            allowedOrigin: allowedOrigin ? new URL(allowedOrigin).origin : new URL(launchUrl).origin,
            sdkVersion: '1.0',
          }
        : undefined,
    stats: { activeRooms: 0, totalMatches: 0 },
  };

  store.games.set(game.id, game);
  broadcastToAll('catalog:updated', Array.from(store.games.values()).filter((g) => g.published));
  res.json({ ok: true, game });
});

app.patch('/api/admin/games/:id', requireAdmin, (req, res) => {
  const game = store.games.get(req.params.id);
  if (!game) {
    res.status(404).json({ error: 'Game not found' });
    return;
  }
  if (typeof req.body?.published === 'boolean') game.published = req.body.published;
  if (typeof req.body?.featured === 'boolean') game.featured = req.body.featured;
  if (typeof req.body?.title === 'string' && req.body.title.trim()) game.title = req.body.title.trim();
  if (typeof req.body?.tagline === 'string') game.tagline = req.body.tagline;
  if (typeof req.body?.description === 'string') game.description = req.body.description;
  if (typeof req.body?.maxPlayers === 'number') game.maxPlayers = Math.max(2, Math.min(8, req.body.maxPlayers));
  if (game.externalConfig && req.body?.launchUrl) {
    const nextUrl = String(req.body.launchUrl).trim();
    if (!isSafeHttpUrl(nextUrl)) {
      res.status(400).json({ error: 'External launchUrl must be a valid http:// or https:// URL' });
      return;
    }
    game.externalConfig.launchUrl = nextUrl;
  }
  broadcastToAll('catalog:updated', Array.from(store.games.values()).filter((g) => g.published));
  res.json({ ok: true, game });
});

app.delete('/api/admin/games/:id', requireAdmin, (req, res) => {
  const game = store.games.get(req.params.id);
  if (!game) {
    res.status(404).json({ error: 'Game not found' });
    return;
  }
  store.games.delete(req.params.id);
  broadcastToAll('catalog:updated', Array.from(store.games.values()).filter((g) => g.published));
  res.json({ ok: true });
});

app.post('/api/admin/rooms/:id/close', requireAdmin, (req, res) => {
  closeRoomOnServer(req.params.id, 'Closed by platform administrator');
  broadcastRoomsSnapshot();
  res.json({ ok: true });
});

// Admin Tournament CRUD & Scalable 1K-100K Bracket Runner
app.post('/api/admin/tournaments', requireAdmin, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const title = String(req.body?.title || '').trim();
  const gameId = String(req.body?.gameId || 'tictactoe');
  const game = store.games.get(gameId);
  if (!title || !game) {
    res.status(400).json({ error: 'Valid title and game required' });
    return;
  }
  const defaultTerms =
    '1. All participants must compete fairly using a single Play Hive account. 2. Admin approval is required before bracket seeding. 3. Ludo tournaments run in 4-player pods with 1 winner advancing per pod. 4. Prizes are distributed automatically upon championship completion.';
  const visibility: 'global' | 'private' = req.body?.visibility === 'private' ? 'private' : 'global';
  const privateCode =
    visibility === 'private' ? `TRN${crypto.randomBytes(3).toString('hex').toUpperCase()}` : undefined;
  const rawFee = Number(req.body?.entryFeeUsdt || 0);
  const entryFeeUsdt = Number.isFinite(rawFee) && rawFee >= 0.5 && rawFee <= 10000 ? roundUsdt(rawFee) : 0;
  const maxParticipants = Math.max(4, Math.min(100000, Number(req.body?.maxParticipants || 16)));
  const playersPerMatch = game.id === 'ludo' ? 4 : 2;
  const t: Tournament = {
    id: `tour_${crypto.randomBytes(5).toString('hex')}`,
    title,
    gameId: game.id,
    gameTitle: game.title,
    description: String(
      req.body?.description ||
        (game.id === 'ludo'
          ? 'Official Play Hive 4-Player Pod Championship (1 winner advances per match)'
          : 'Official Play Hive Championship')
    ),
    termsAndConditions: String(req.body?.termsAndConditions || '').trim() || defaultTerms,
    visibility,
    privateCode,
    status: 'REGISTRATION',
    maxParticipants,
    playersPerMatch,
    totalRounds: store.computeTotalTournamentRounds(maxParticipants, playersPerMatch),
    currentRound: 0,
    prizeCoins: Math.max(0, Number(req.body?.prizeCoins || 1000)),
    prizeXp: Math.max(0, Number(req.body?.prizeXp || 500)),
    entryType: req.body?.entryType === 'premium' ? 'premium' : 'free',
    entryFeeUsdt: entryFeeUsdt > 0 ? entryFeeUsdt : undefined,
    escrowPoolUsdt: entryFeeUsdt > 0 ? 0 : undefined,
    paidEntryUserIds: entryFeeUsdt > 0 ? [] : undefined,
    escrowSettled: entryFeeUsdt > 0 ? false : undefined,
    startsAt: Date.now() + 1000 * 60 * 60 * 24,
    participants: [],
    matches: [],
    championId: null,
  };
  store.tournaments.set(t.id, t);
  store.scheduleSave();
  broadcastTournamentsSnapshot();
  res.json({ ok: true, tournament: store.serializeTournamentForUser(t, adminUser.id) });
});

app.patch('/api/admin/tournaments/:id', requireAdmin, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const t = store.tournaments.get(req.params.id);
  if (!t) {
    res.status(404).json({ error: 'Tournament not found' });
    return;
  }
  if (req.body?.visibility === 'global' || req.body?.visibility === 'private') {
    t.visibility = req.body.visibility;
    if (t.visibility === 'private' && !t.privateCode) {
      t.privateCode = `TRN${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    }
    if (t.activeRoomId) {
      const room = store.rooms.get(t.activeRoomId);
      if (room) {
        room.tournamentVisibility = t.visibility;
        room.isPublic = t.visibility === 'global';
        broadcastToRoom(room.id, 'room:state', room);
        broadcastRoomsSnapshot();
      }
    }
  }
  broadcastTournamentsSnapshot();
  res.json({ ok: true, tournament: store.serializeTournamentForUser(t, adminUser.id) });
});

function launchTournamentPodRoom(t: Tournament, match: NonNullable<Tournament['matches'][number]>) {
  const podPlayers = store.getTournamentPodPlayers(match).filter((uid) => store.users.has(uid));
  if (podPlayers.length < 2) {
    return { ok: false as const, error: 'Pod needs at least 2 players to launch a room' };
  }
  const created = createRoomOnServer(
    podPlayers[0],
    t.gameId,
    t.visibility === 'global',
    podPlayers.length,
    'classic',
    'solo'
  );
  if (!created.ok || !created.room) {
    return { ok: false as const, error: created.error || 'Could not launch tournament room' };
  }
  const room = created.room;
  for (let idx = 1; idx < podPlayers.length; idx++) {
    const pUser = store.users.get(podPlayers[idx]);
    if (!pUser) continue;
    room.participants.push({
      userId: pUser.id,
      username: pUser.username,
      avatarId: pUser.avatarId,
      equippedFrame: pUser.equippedFrame,
      platform: pUser.platform,
      isHost: false,
      isReady: true,
      isBot: false,
      isSpectator: false,
      connected: true,
      disconnectedAt: null,
      seatIndex: idx,
      score: 0,
    });
  }
  room.tournamentId = t.id;
  room.tournamentMatchId = match.id;
  room.tournamentVisibility = t.visibility;
  room.lifecycle = 'GAME_STARTED';
  room.startedAt = Date.now();
  const ids = room.participants.map((p) => p.userId);
  if (t.gameId === 'tictactoe') room.gameState = createTicTacToeState(ids, 3);
  else if (t.gameId === 'ludo') room.gameState = createLudoState(ids);
  else if (t.gameId === 'snake-arena') {
    room.gameState = createSnakeArenaState(
      room.participants.map((p) => ({ userId: p.userId, username: p.username }))
    );
  }
  match.roomId = room.id;
  t.activeRoomId = room.id;

  for (const pid of ids) {
    pushUserNotification({
      recipientUserId: pid,
      category: 'tournament',
      priority: 'important',
      title: `Tournament Match Ready: ${t.title}`,
      message: `Round ${match.round} Pod #${match.podIndex || 1} is live in Room ${room.code}!`,
      targetView: 'tournaments',
      meta: { roomId: room.id, roomCode: room.code },
    });
  }
  return { ok: true as const, room };
}

app.post('/api/admin/tournaments/:id/launch-match', requireAdmin, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const t = store.tournaments.get(req.params.id);
  if (!t) {
    res.status(404).json({ error: 'Tournament not found' });
    return;
  }
  const matchId = String(req.body?.matchId || '');
  const match = t.matches.find((m) => m.id === matchId);
  if (!match) {
    res.status(404).json({ error: 'Bracket match not found' });
    return;
  }
  const launched = launchTournamentPodRoom(t, match);
  if (!launched.ok) {
    res.status(400).json({ error: launched.error });
    return;
  }
  broadcastTournamentsSnapshot();
  broadcastRoomsSnapshot();
  broadcastToRoom(launched.room.id, 'room:state', launched.room);
  res.json({
    ok: true,
    tournament: store.serializeTournamentForUser(t, adminUser.id),
    room: launched.room,
  });
});

app.post('/api/admin/tournaments/:id/launch-round', requireAdmin, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const t = store.tournaments.get(req.params.id);
  if (!t || t.status !== 'IN_PROGRESS') {
    res.status(404).json({ error: 'Active tournament not found' });
    return;
  }
  const limit = Math.max(1, Math.min(50, Number(req.body?.limit || 20)));
  const currentRound = t.currentRound || 1;
  let launchedCount = 0;
  for (const m of t.matches) {
    if (m.round !== currentRound || m.status !== 'active' || m.roomId) continue;
    const resLaunch = launchTournamentPodRoom(t, m);
    if (resLaunch.ok) {
      broadcastToRoom(resLaunch.room.id, 'room:state', resLaunch.room);
      launchedCount += 1;
      if (launchedCount >= limit) break;
    }
  }
  broadcastTournamentsSnapshot();
  broadcastRoomsSnapshot();
  res.json({
    ok: true,
    launchedCount,
    tournament: store.serializeTournamentForUser(t, adminUser.id),
  });
});

app.post('/api/admin/tournaments/:id/registrations', requireAdmin, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const t = store.tournaments.get(req.params.id);
  const userId = String(req.body?.userId || '');
  const decision = req.body?.decision === 'approved' ? 'approved' : 'rejected';
  if (!t) {
    res.status(404).json({ error: 'Tournament not found' });
    return;
  }
  const participant = t.participants.find((p) => p.userId === userId);
  if (!participant) {
    res.status(404).json({ error: 'Registration request not found' });
    return;
  }
  const isEntryFeeTournament = t.entryType === 'premium' || Boolean(t.entryFeeUsdt && t.entryFeeUsdt > 0);
  if (decision === 'approved') {
    if (
      isEntryFeeTournament &&
      store.getAdminTeamParticipantConflict(
        t.participants.filter((p) => p.approvalStatus === 'approved').map((p) => p.userId),
        participant.userId
      )
    ) {
      res.status(400).json({
        error: 'Two Admin Team members cannot compete in the same entry-fee tournament.',
      });
      return;
    }
    let approvedCount = 0;
    for (const p of t.participants) {
      if (p.approvalStatus === 'approved') approvedCount += 1;
    }
    if (approvedCount >= t.maxParticipants) {
      res.status(400).json({ error: 'Maximum approved participants reached' });
      return;
    }
  } else if (t.entryFeeUsdt && t.entryFeeUsdt > 0) {
    const ref = store.refundTournamentEntryFee(t, participant.userId, 'Tournament registration declined');
    if (ref.refunded) {
      emitWalletUpdate(participant.userId);
      emitWalletUpdate(ADMIN_TREASURY_ID);
    }
  }
  participant.approvalStatus = decision;
  store.scheduleSave();
  broadcastTournamentsSnapshot();
  pushUserNotification({
    recipientUserId: participant.userId,
    category: 'tournament',
    priority: decision === 'approved' ? 'important' : 'info',
    title:
      decision === 'approved'
        ? `Tournament Entry Approved: ${t.title}`
        : `Tournament Entry Update: ${t.title}`,
    message:
      decision === 'approved'
        ? `Your registration for ${t.title} has been approved!`
        : `Your registration for ${t.title} was declined by an administrator.${t.entryFeeUsdt && t.entryFeeUsdt > 0 ? ` Any paid ${t.entryFeeUsdt.toFixed(2)} USDT entry was refunded.` : ''}`,
    targetView: 'tournaments',
  });
  res.json({ ok: true, tournament: store.serializeTournamentForUser(t, adminUser.id) });
});

app.post('/api/admin/tournaments/:id/approve-all', requireAdmin, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const t = store.tournaments.get(req.params.id);
  if (!t) {
    res.status(404).json({ error: 'Tournament not found' });
    return;
  }
  const isEntryFeeTournament = t.entryType === 'premium' || Boolean(t.entryFeeUsdt && t.entryFeeUsdt > 0);
  const approvedIds = t.participants
    .filter((p) => p.approvalStatus === 'approved')
    .map((p) => p.userId);
  let approvedCount = approvedIds.length;
  let newlyApproved = 0;
  for (const p of t.participants) {
    if (approvedCount >= t.maxParticipants) break;
    if (p.approvalStatus === 'pending') {
      if (isEntryFeeTournament && store.getAdminTeamParticipantConflict(approvedIds, p.userId)) {
        continue;
      }
      p.approvalStatus = 'approved';
      approvedIds.push(p.userId);
      approvedCount += 1;
      newlyApproved += 1;
    }
  }
  store.scheduleSave();
  broadcastTournamentsSnapshot();
  res.json({
    ok: true,
    newlyApproved,
    approvedCount,
    tournament: store.serializeTournamentForUser(t, adminUser.id),
  });
});

app.post('/api/admin/tournaments/:id/start', requireAdmin, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const started = store.startTournamentBracket(req.params.id);
  if (!started.ok || !started.tournament) {
    res.status(400).json({ error: started.error || 'Could not start tournament' });
    return;
  }
  store.scheduleSave();
  broadcastTournamentsSnapshot();
  res.json({ ok: true, tournament: store.serializeTournamentForUser(started.tournament, adminUser.id) });
});

app.post('/api/admin/tournaments/:id/auto-advance-round', requireAdmin, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const advanced = store.batchAdvanceTournamentRound(req.params.id);
  if (!advanced.ok || !advanced.tournament) {
    res.status(400).json({ error: advanced.error || 'Could not advance tournament round' });
    return;
  }
  if (advanced.usdtSettlement?.settled && advanced.usdtSettlement.prizeUsdt > 0) {
    emitWalletUpdate(advanced.usdtSettlement.championUserId);
    emitWalletUpdate(ADMIN_TREASURY_ID);
  }
  if (advanced.champion) {
    broadcastToUser(advanced.champion.id, 'user:updated', store.serializeUserWithProtection(advanced.champion));
    const usdtText =
      advanced.usdtSettlement?.settled && advanced.usdtSettlement.prizeUsdt > 0
        ? ` and +${advanced.usdtSettlement.prizeUsdt.toFixed(2)} USDT`
        : '';
    pushUserNotification({
      recipientUserId: advanced.champion.id,
      category: 'tournament',
      priority: 'important',
      title: `Tournament Champion: ${advanced.tournament.title}!`,
      message: `Congratulations! +${advanced.tournament.prizeCoins} Hive Coins, +${advanced.tournament.prizeXp} XP${usdtText} awarded.`,
      targetView: 'tournaments',
    });
  }
  store.scheduleSave();
  broadcastTournamentsSnapshot();
  res.json({
    ok: true,
    resolvedPods: advanced.resolvedPods,
    nextRoundPods: advanced.nextRoundPods,
    tournament: store.serializeTournamentForUser(advanced.tournament, adminUser.id),
  });
});

app.post('/api/admin/tournaments/:id/resolve-match', requireAdmin, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const matchId = String(req.body?.matchId || '');
  const winnerId = String(req.body?.winnerId || '');
  const resolved = store.resolveTournamentBracketMatch(req.params.id, matchId, winnerId);
  if (!resolved.ok || !resolved.tournament) {
    res.status(400).json({ error: resolved.error || 'Could not resolve bracket match' });
    return;
  }
  if (resolved.usdtSettlement?.settled && resolved.usdtSettlement.prizeUsdt > 0) {
    emitWalletUpdate(resolved.usdtSettlement.championUserId);
    emitWalletUpdate(ADMIN_TREASURY_ID);
  }
  if (resolved.champion) {
    broadcastToUser(resolved.champion.id, 'user:updated', store.serializeUserWithProtection(resolved.champion));
    const usdtText =
      resolved.usdtSettlement?.settled && resolved.usdtSettlement.prizeUsdt > 0
        ? ` and +${resolved.usdtSettlement.prizeUsdt.toFixed(2)} USDT`
        : '';
    pushUserNotification({
      recipientUserId: resolved.champion.id,
      category: 'tournament',
      priority: 'important',
      title: `Tournament Champion: ${resolved.tournament.title}!`,
      message: `Congratulations! +${resolved.tournament.prizeCoins} Hive Coins, +${resolved.tournament.prizeXp} XP${usdtText} awarded.`,
      targetView: 'tournaments',
    });
  }
  store.scheduleSave();
  broadcastTournamentsSnapshot();
  res.json({ ok: true, tournament: store.serializeTournamentForUser(resolved.tournament, adminUser.id) });
});

app.delete('/api/admin/tournaments/:id', requireAdmin, (req, res) => {
  const existing = store.tournaments.get(req.params.id);
  if (existing && existing.status !== 'COMPLETED' && existing.entryFeeUsdt && existing.entryFeeUsdt > 0 && !existing.escrowSettled) {
    const refunds = store.refundAllTournamentEntries(existing, 'Tournament cancelled by administrator');
    if (refunds.length > 0) {
      emitWalletUpdate(ADMIN_TREASURY_ID);
      for (const r of refunds) {
        emitWalletUpdate(r.userId);
        pushUserNotification({
          recipientUserId: r.userId,
          category: 'tournament',
          priority: 'important',
          title: `Tournament Refunded (+${r.amountUsdt.toFixed(2)} USDT)`,
          message: `"${existing.title}" was closed by admin. Your ${r.amountUsdt.toFixed(2)} USDT entry was refunded.`,
          targetView: 'tournaments',
        });
      }
    }
  }
  store.tournaments.delete(req.params.id);
  store.scheduleSave();
  broadcastTournamentsSnapshot();
  res.json({ ok: true });
});

// Admin CMS CRUD & SEO Settings
app.post('/api/admin/cms/pages', requireAdmin, (req, res) => {
  const title = String(req.body?.title || '').trim();
  const slug = String(req.body?.slug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-')).trim();
  if (!title || !slug) {
    res.status(400).json({ error: 'Title and slug required' });
    return;
  }
  const page: CmsPage = {
    id: `page_${crypto.randomBytes(4).toString('hex')}`,
    slug,
    title,
    metaTitle: String(req.body?.metaTitle || `${title} — Play Hive`),
    metaDescription: String(req.body?.metaDescription || ''),
    published: req.body?.published !== false,
    sections: Array.isArray(req.body?.sections) ? req.body.sections : [],
    updatedAt: Date.now(),
  };
  store.cmsPages.set(page.id, page);
  broadcastToAll('cms:updated', {
    pages: Array.from(store.cmsPages.values()).filter((p) => p.published),
    seo: store.seoSettings,
  });
  res.json({ ok: true, page });
});

app.patch('/api/admin/cms/pages/:id', requireAdmin, (req, res) => {
  const page = store.cmsPages.get(req.params.id);
  if (!page) {
    res.status(404).json({ error: 'CMS page not found' });
    return;
  }
  if (typeof req.body?.title === 'string') page.title = req.body.title;
  if (typeof req.body?.slug === 'string') page.slug = req.body.slug;
  if (typeof req.body?.metaTitle === 'string') page.metaTitle = req.body.metaTitle;
  if (typeof req.body?.metaDescription === 'string') page.metaDescription = req.body.metaDescription;
  if (typeof req.body?.published === 'boolean') page.published = req.body.published;
  if (Array.isArray(req.body?.sections)) page.sections = req.body.sections;
  page.updatedAt = Date.now();
  broadcastToAll('cms:updated', {
    pages: Array.from(store.cmsPages.values()).filter((p) => p.published),
    seo: store.seoSettings,
  });
  res.json({ ok: true, page });
});

app.delete('/api/admin/cms/pages/:id', requireAdmin, (req, res) => {
  store.cmsPages.delete(req.params.id);
  broadcastToAll('cms:updated', {
    pages: Array.from(store.cmsPages.values()).filter((p) => p.published),
    seo: store.seoSettings,
  });
  res.json({ ok: true });
});

app.put('/api/admin/seo', requireAdmin, (req, res) => {
  store.seoSettings = {
    ...store.seoSettings,
    ...req.body,
  };
  broadcastToAll('cms:updated', {
    pages: Array.from(store.cmsPages.values()).filter((p) => p.published),
    seo: store.seoSettings,
  });
  res.json({ ok: true, seo: store.seoSettings });
});

app.put('/api/admin/google-auth', requireAdmin, (req, res) => {
  const enabled = Boolean(req.body?.enabled);
  const allowSignup = req.body?.allowSignup !== false;
  const clientId = String(req.body?.clientId ?? store.googleAuthConfig.clientId).trim();
  const incomingSecret = typeof req.body?.clientSecret === 'string' ? req.body.clientSecret.trim() : '';
  const clearSecret = req.body?.clearSecret === true;

  if (clearSecret) {
    store.googleAuthConfig.clientSecret = '';
  } else if (incomingSecret) {
    store.googleAuthConfig.clientSecret = incomingSecret;
  }
  store.googleAuthConfig.clientId = clientId;
  store.googleAuthConfig.allowSignup = allowSignup;

  const eff = store.getEffectiveGoogleAuth();
  if (enabled && (!eff.clientId || !eff.clientSecret)) {
    res.status(400).json({
      error: 'Provide both Google OAuth Client ID and Client Secret before enabling Google Sign-In.',
    });
    return;
  }
  store.googleAuthConfig.enabled = enabled;

  const publicStatus = {
    enabled: store.googleAuthConfig.enabled,
    configured: Boolean(eff.clientId && eff.clientSecret),
    allowSignup: store.googleAuthConfig.allowSignup,
  };
  broadcastToAll('auth:google_status', publicStatus);
  res.json({ ok: true, googleAuth: store.getGoogleAuthAdminView(), publicStatus });
});

app.patch('/api/admin/reports/:id', requireAdmin, (req, res) => {
  const rep = store.reports.find((r) => r.id === req.params.id);
  if (!rep) {
    res.status(404).json({ error: 'Report not found' });
    return;
  }
  if (['open', 'resolved', 'dismissed'].includes(req.body?.status)) {
    rep.status = req.body.status;
  }
  res.json({ ok: true, report: rep });
});

app.delete('/api/admin/chat/:id', requireAdmin, (req, res) => {
  store.chatMessages = store.chatMessages.filter((m) => m.id !== req.params.id);
  broadcastToAll('chat:deleted', { id: req.params.id });
  res.json({ ok: true });
});

app.put('/api/admin/payment-settings', requireAdmin, (req, res) => {
  const prev = store.paymentSettings;
  const showPaymentMethods =
    typeof req.body?.showPaymentMethods === 'boolean'
      ? req.body.showPaymentMethods
      : prev.showPaymentMethods;
  const showCryptoWallet =
    typeof req.body?.showCryptoWallet === 'boolean'
      ? req.body.showCryptoWallet
      : prev.showCryptoWallet !== false;
  const entryFeeMatchesEnabled =
    typeof req.body?.entryFeeMatchesEnabled === 'boolean'
      ? req.body.entryFeeMatchesEnabled
      : prev.entryFeeMatchesEnabled !== false;
  const cryptoEnabled =
    typeof req.body?.cryptoEnabled === 'boolean' ? req.body.cryptoEnabled : prev.cryptoEnabled;
  const standardEnabled =
    typeof req.body?.standardEnabled === 'boolean'
      ? req.body.standardEnabled
      : prev.standardEnabled;
  const autoApproveCrypto =
    typeof req.body?.autoApproveCrypto === 'boolean'
      ? req.body.autoApproveCrypto
      : prev.autoApproveCrypto;
  const autoValidateWalletPurchase =
    typeof req.body?.autoValidateWalletPurchase === 'boolean'
      ? req.body.autoValidateWalletPurchase
      : prev.autoValidateWalletPurchase;
  const cryptoInstructions =
    typeof req.body?.cryptoInstructions === 'string'
      ? req.body.cryptoInstructions.trim().slice(0, 400)
      : prev.cryptoInstructions;

  const validChainIds = USDT_SUPPORTED_CHAINS.map((c) => c.id);
  const requestedChain = String(req.body?.activeChain || prev.activeChain).toUpperCase() as UsdtChainId;
  const activeChain: UsdtChainId = validChainIds.includes(requestedChain)
    ? requestedChain
    : prev.activeChain;

  const nextChainAddresses: Record<UsdtChainId, string> = { ...prev.chainAddresses };
  if (req.body?.chainAddresses && typeof req.body.chainAddresses === 'object') {
    for (const cid of validChainIds) {
      const candidate = String(req.body.chainAddresses[cid] || '').trim().slice(0, 128);
      if (candidate && /^[A-Za-z0-9:_-]{8,128}$/.test(candidate)) {
        nextChainAddresses[cid] = candidate;
      }
    }
  }

  const clampPct = (val: unknown, fallback: number): number =>
    val !== undefined && val !== '' && Number.isFinite(Number(val))
      ? Math.max(0, Math.min(100, Math.round(Number(val) * 100) / 100))
      : fallback;

  const hasMatchWinnerPct =
    req.body?.matchWinnerPct !== undefined && Number.isFinite(Number(req.body?.matchWinnerPct));
  const hasPrivateFeePct =
    req.body?.privateMatchFeePct !== undefined && Number.isFinite(Number(req.body?.privateMatchFeePct));

  let matchWinnerPct = clampPct(
    req.body?.matchWinnerPct,
    prev.matchWinnerPct ?? Math.max(0, Math.min(100, roundUsdt(100 - prev.privateMatchFeePct)))
  );
  let privateMatchFeePct = clampPct(req.body?.privateMatchFeePct, prev.privateMatchFeePct);
  if (hasMatchWinnerPct && !hasPrivateFeePct) {
    privateMatchFeePct = Math.max(0, Math.min(50, roundUsdt(100 - matchWinnerPct)));
  } else if (hasPrivateFeePct && !hasMatchWinnerPct) {
    privateMatchFeePct = Math.min(50, privateMatchFeePct);
    matchWinnerPct = roundUsdt(100 - privateMatchFeePct);
  } else {
    privateMatchFeePct = Math.min(50, privateMatchFeePct);
  }

  const adminTeamMatchWinnerPct = clampPct(
    req.body?.adminTeamMatchWinnerPct,
    prev.adminTeamMatchWinnerPct ?? matchWinnerPct
  );
  const tournamentWinnerPct = clampPct(
    req.body?.tournamentWinnerPct,
    prev.tournamentWinnerPct ?? 90
  );
  const tournamentAdminTeamWinnerPct = clampPct(
    req.body?.tournamentAdminTeamWinnerPct,
    prev.tournamentAdminTeamWinnerPct ?? tournamentWinnerPct
  );

  const prevPromo = prev.walletPromo || DEFAULT_WALLET_PROMO;
  let nextWalletPromo = { ...prevPromo };
  if (req.body?.walletPromo && typeof req.body.walletPromo === 'object') {
    const rawPromo = req.body.walletPromo as Record<string, unknown>;
    const urlCheck =
      rawPromo.buttonUrl !== undefined
        ? sanitizeWalletPromoUrl(rawPromo.buttonUrl)
        : { ok: true as const, url: prevPromo.buttonUrl };
    if (!urlCheck.ok) {
      res.status(400).json({ error: urlCheck.error });
      return;
    }
    nextWalletPromo = {
      published:
        typeof rawPromo.published === 'boolean' ? rawPromo.published : prevPromo.published,
      title:
        typeof rawPromo.title === 'string'
          ? rawPromo.title.trim().slice(0, 120)
          : prevPromo.title,
      text:
        typeof rawPromo.text === 'string'
          ? rawPromo.text.trim().slice(0, 500)
          : prevPromo.text,
      buttonLabel:
        typeof rawPromo.buttonLabel === 'string'
          ? rawPromo.buttonLabel.trim().slice(0, 80)
          : prevPromo.buttonLabel,
      buttonUrl: urlCheck.url,
    };
  }

  store.paymentSettings = {
    ...prev,
    showPaymentMethods,
    showCryptoWallet,
    entryFeeMatchesEnabled,
    cryptoEnabled,
    standardEnabled,
    autoApproveCrypto,
    autoValidateWalletPurchase,
    privateMatchFeePct,
    matchWinnerPct,
    adminTeamMatchWinnerPct,
    tournamentWinnerPct,
    tournamentAdminTeamWinnerPct,
    activeChain,
    chainAddresses: nextChainAddresses,
    cryptoInstructions,
    walletPromo: nextWalletPromo,
  };
  store.applyChainToAllWallets(activeChain);
  store.saveNow();

  const publicConfig = store.getPublicPaymentConfig();
  broadcastToAll('payments:config_updated', publicConfig);
  broadcastAllWalletsChainSync();
  res.json({
    ok: true,
    paymentSettings: store.paymentSettings,
    publicConfig,
    adminWallet: store.getAdminTreasuryWallet(),
  });
});

app.post('/api/admin/wallet/topup', requireAdmin, paymentRateLimit, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  if (!requireWalletPassword(ADMIN_TREASURY_ID, req.body?.walletPassword, res)) {
    return;
  }
  const rawAmount = Number(req.body?.amountUsdt);
  const amountUsdt = Number.isFinite(rawAmount) ? roundUsdt(rawAmount) : 0;
  const note = String(req.body?.note || 'Admin Treasury Liquidity Top-Up').trim().slice(0, 120);
  if (!Number.isFinite(amountUsdt) || amountUsdt < 1 || amountUsdt > 1000000) {
    res.status(400).json({ error: 'Top-up amount must be between 1.00 and 1,000,000 USDT' });
    return;
  }

  const treasury = store.getAdminTreasuryWallet();
  const activeChain = store.paymentSettings.activeChain;
  const meta = getChainMeta(activeChain);
  treasury.balanceUsdt = roundUsdt(treasury.balanceUsdt + amountUsdt);
  treasury.totalReceivedUsdt = roundUsdt(treasury.totalReceivedUsdt + amountUsdt);
  treasury.updatedAt = Date.now();

  const transfer: UsdtTransferRecord = {
    id: `utx_${crypto.randomBytes(6).toString('hex')}`,
    type: 'treasury_topup',
    chain: activeChain,
    networkLabel: meta.networkLabel,
    currency: 'USDT',
    amountUsdt,
    fromOwnerId: adminUser.id,
    fromUsername: `${adminUser.username} (Treasury Mint)`,
    fromAddress: treasury.address,
    toOwnerId: ADMIN_TREASURY_ID,
    toUsername: treasury.ownerUsername,
    toAddress: treasury.address,
    txHash: `usdt_topup_${activeChain.toLowerCase()}_${crypto.randomBytes(10).toString('hex')}`,
    note,
    status: 'completed',
    createdAt: Date.now(),
    reviewedBy: adminUser.id,
    reviewedAt: Date.now(),
  };
  store.usdtTransfers.unshift(transfer);
  emitWalletUpdate(ADMIN_TREASURY_ID);
  res.json({ ok: true, adminWallet: treasury, transfer });
});

app.post('/api/admin/wallet/send', requireAdmin, paymentRateLimit, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  if (!requireWalletPassword(ADMIN_TREASURY_ID, req.body?.walletPassword, res)) {
    return;
  }
  const recipientIdentifier = String(req.body?.recipient || '').trim();
  const rawAmount = Number(req.body?.amountUsdt);
  const amountUsdt = Number.isFinite(rawAmount) ? roundUsdt(rawAmount) : 0;
  const note = String(req.body?.note || 'Sent from Admin USDT Treasury').trim().slice(0, 120);

  if (!recipientIdentifier) {
    res.status(400).json({ error: 'Enter recipient player username, ID, or USDT address' });
    return;
  }
  if (!Number.isFinite(amountUsdt) || amountUsdt < 0.01 || amountUsdt > 1000000) {
    res.status(400).json({ error: 'Enter a valid USDT amount (minimum 0.01 USDT)' });
    return;
  }

  const recipientWallet = store.findUsdtWalletByIdentifier(recipientIdentifier);
  if (!recipientWallet || recipientWallet.ownerId === ADMIN_TREASURY_ID) {
    res.status(404).json({ error: 'Target player USDT wallet not found' });
    return;
  }

  const treasury = store.getAdminTreasuryWallet();
  if (treasury.balanceUsdt < amountUsdt) {
    res.status(400).json({
      error: `Admin Treasury balance insufficient (${treasury.balanceUsdt.toFixed(2)} USDT). Top up Treasury first.`,
    });
    return;
  }

  const activeChain = store.paymentSettings.activeChain;
  const meta = getChainMeta(activeChain);
  treasury.balanceUsdt = roundUsdt(treasury.balanceUsdt - amountUsdt);
  treasury.totalSentUsdt = roundUsdt(treasury.totalSentUsdt + amountUsdt);
  treasury.updatedAt = Date.now();

  recipientWallet.balanceUsdt = roundUsdt(recipientWallet.balanceUsdt + amountUsdt);
  recipientWallet.totalReceivedUsdt = roundUsdt(recipientWallet.totalReceivedUsdt + amountUsdt);
  recipientWallet.updatedAt = Date.now();

  const transfer: UsdtTransferRecord = {
    id: `utx_${crypto.randomBytes(6).toString('hex')}`,
    type: 'admin_send',
    chain: activeChain,
    networkLabel: meta.networkLabel,
    currency: 'USDT',
    amountUsdt,
    fromOwnerId: ADMIN_TREASURY_ID,
    fromUsername: treasury.ownerUsername,
    fromAddress: treasury.address,
    toOwnerId: recipientWallet.ownerId,
    toUsername: recipientWallet.ownerUsername,
    toAddress: recipientWallet.address,
    txHash: `usdt_adm_${activeChain.toLowerCase()}_${crypto.randomBytes(10).toString('hex')}`,
    note,
    status: 'completed',
    createdAt: Date.now(),
    reviewedBy: adminUser.id,
    reviewedAt: Date.now(),
  };
  store.usdtTransfers.unshift(transfer);

  emitWalletUpdate(ADMIN_TREASURY_ID);
  emitWalletUpdate(recipientWallet.ownerId);

  pushUserNotification({
    recipientUserId: recipientWallet.ownerId,
    category: 'system',
    priority: 'important',
    title: `Received +${amountUsdt.toFixed(2)} USDT`,
    message: `Play Hive Admin Treasury sent ${amountUsdt.toFixed(2)} USDT (${meta.networkLabel}) to your wallet.`,
    targetView: 'profile',
  });

  res.json({ ok: true, adminWallet: treasury, recipientWallet, transfer });
});

function isValidChainAddress(chain: UsdtChainId, addr: string): boolean {
  const trimmed = addr.trim();
  switch (chain) {
    case 'TRC20':
      return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(trimmed);
    case 'ERC20':
    case 'BEP20':
    case 'POLYGON':
    case 'ARBITRUM':
      return /^0x[0-9a-fA-F]{40}$/.test(trimmed);
    case 'SOL':
      return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed);
    case 'TON':
      return /^(EQ|UQ)[A-Za-z0-9_-]{46}$/.test(trimmed);
    default:
      return trimmed.length >= 16;
  }
}

app.post('/api/admin/wallet/withdraw', requireAdmin, paymentRateLimit, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  if (!requireWalletPassword(ADMIN_TREASURY_ID, req.body?.walletPassword, res)) {
    return;
  }

  const rawChain = String(req.body?.chain || store.paymentSettings.activeChain).trim().toUpperCase() as UsdtChainId;
  const validChains: UsdtChainId[] = ['TRC20', 'ERC20', 'BEP20', 'POLYGON', 'ARBITRUM', 'SOL', 'TON'];
  if (!validChains.includes(rawChain)) {
    res.status(400).json({ error: 'Select a valid USDT network chain' });
    return;
  }

  const destinationAddress = String(req.body?.destinationAddress || '').trim();
  const destinationLabel =
    String(req.body?.destinationLabel || 'External Wallet / Exchange').trim().slice(0, 48) ||
    'External Wallet / Exchange';
  const rawAmount = Number(req.body?.amountUsdt);
  const amountUsdt = Number.isFinite(rawAmount) ? roundUsdt(rawAmount) : 0;
  const providedTxHash = String(req.body?.txHash || '').trim().slice(0, 128);
  const note = String(req.body?.note || `Treasury withdrawal to ${destinationLabel}`)
    .trim()
    .slice(0, 140);

  if (!destinationAddress || !isValidChainAddress(rawChain, destinationAddress)) {
    const meta = getChainMeta(rawChain);
    res.status(400).json({
      error: `Invalid ${meta.networkLabel} address. Format: ${meta.addressHint}`,
    });
    return;
  }
  if (!Number.isFinite(amountUsdt) || amountUsdt < 0.01 || amountUsdt > 1000000) {
    res.status(400).json({ error: 'Enter a valid withdrawal amount (minimum 0.01 USDT)' });
    return;
  }

  const treasury = store.getAdminTreasuryWallet();
  if (treasury.balanceUsdt < amountUsdt) {
    res.status(400).json({
      error: `Admin Treasury balance insufficient (${treasury.balanceUsdt.toFixed(2)} USDT available).`,
    });
    return;
  }

  const meta = getChainMeta(rawChain);
  const fromChainAddress = treasury.chainAddresses?.[rawChain] || treasury.address;
  const txHash =
    providedTxHash ||
    `wdr_${rawChain.toLowerCase()}_${crypto.randomBytes(12).toString('hex')}`;
  const hasRealTxHash = Boolean(providedTxHash && !providedTxHash.startsWith('wdr_'));

  treasury.balanceUsdt = roundUsdt(treasury.balanceUsdt - amountUsdt);
  treasury.totalSentUsdt = roundUsdt(treasury.totalSentUsdt + amountUsdt);
  treasury.updatedAt = Date.now();

  const transfer: UsdtTransferRecord = {
    id: `utx_${crypto.randomBytes(6).toString('hex')}`,
    type: 'admin_withdraw',
    chain: rawChain,
    networkLabel: meta.networkLabel,
    currency: 'USDT',
    amountUsdt,
    fromOwnerId: ADMIN_TREASURY_ID,
    fromUsername: treasury.ownerUsername,
    fromAddress: fromChainAddress,
    toOwnerId: 'external_exchange',
    toUsername: destinationLabel,
    toAddress: destinationAddress,
    txHash,
    note,
    status: 'completed',
    createdAt: Date.now(),
    reviewedBy: adminUser.id,
    reviewedAt: Date.now(),
    explorerUrl: hasRealTxHash ? buildExplorerTxUrl(rawChain, providedTxHash) : undefined,
    verificationMessage: hasRealTxHash
      ? `Admin withdrawal recorded with external ${meta.networkLabel} settlement hash.`
      : `Treasury balance debited for payout to ${destinationLabel}.`,
  };
  store.usdtTransfers.unshift(transfer);
  if (store.usdtTransfers.length > 500) store.usdtTransfers.length = 500;

  emitWalletUpdate(ADMIN_TREASURY_ID);
  pushAdminNotification({
    category: 'system',
    priority: 'important',
    title: `Admin Withdrawal -${amountUsdt.toFixed(2)} USDT`,
    message: `${adminUser.username} withdrew ${amountUsdt.toFixed(2)} USDT (${meta.networkLabel}) to ${destinationLabel} (${destinationAddress.slice(0, 10)}...${destinationAddress.slice(-6)}).`,
    targetView: 'admin',
  });
  store.scheduleSave();

  res.json({ ok: true, adminWallet: treasury, transfer });
});

app.post('/api/admin/wallet/deposits/:id/verify-onchain', requireAdmin, async (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const transfer = store.usdtTransfers.find((t) => t.id === req.params.id);
  if (!transfer || transfer.type !== 'deposit_external') {
    res.status(404).json({ error: 'Deposit record not found' });
    return;
  }

  const verification = await verifyExternalDepositOnChain(transfer);
  applyOnChainMetadataToTransfer(transfer, verification);

  if (
    transfer.status === 'pending' &&
    verification.outcome === 'verified' &&
    req.body?.autoApproveIfVerified !== false
  ) {
    const targetWallet = finalizeVerifiedDeposit(transfer, adminUser.id);
    store.scheduleSave();
    res.json({ ok: true, transfer, wallet: targetWallet, verification, credited: true });
    return;
  }

  emitWalletUpdate(transfer.toOwnerId);
  store.scheduleSave();
  res.json({ ok: true, transfer, verification, credited: false });
});

app.post('/api/admin/wallet/deposits/:id/approve', requireAdmin, async (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const transfer = store.usdtTransfers.find((t) => t.id === req.params.id);
  if (!transfer || transfer.type !== 'deposit_external') {
    res.status(404).json({ error: 'Deposit record not found' });
    return;
  }
  if (transfer.status !== 'pending') {
    res.status(400).json({ error: `Deposit is already ${transfer.status}` });
    return;
  }

  const forceApprove = req.body?.forceApprove === true;
  if (!transfer.onChainVerified && !forceApprove) {
    const verification = await verifyExternalDepositOnChain(transfer);
    applyOnChainMetadataToTransfer(transfer, verification);
    if (verification.outcome !== 'verified') {
      store.scheduleSave();
      res.status(400).json({
        error: `${verification.message} (Use Force Approve to override manually.)`,
        canForceApprove: true,
        verification,
      });
      return;
    }
  } else if (forceApprove && !transfer.onChainVerified) {
    transfer.verificationMessage = 'Manually approved by administrator override.';
  }

  const targetWallet = finalizeVerifiedDeposit(transfer, adminUser.id);
  store.scheduleSave();
  res.json({ ok: true, transfer, wallet: targetWallet });
});

app.post('/api/admin/wallet/deposits/:id/reject', requireAdmin, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const transfer = store.usdtTransfers.find((t) => t.id === req.params.id);
  if (!transfer || transfer.type !== 'deposit_external') {
    res.status(404).json({ error: 'Deposit record not found' });
    return;
  }
  if (transfer.status !== 'pending') {
    res.status(400).json({ error: `Deposit is already ${transfer.status}` });
    return;
  }

  transfer.status = 'rejected';
  transfer.reviewedBy = adminUser.id;
  transfer.reviewedAt = Date.now();
  transfer.note = String(req.body?.note || 'Deposit TxHash could not be verified on-chain.').trim().slice(0, 150);
  emitWalletUpdate(transfer.toOwnerId);

  pushUserNotification({
    recipientUserId: transfer.toOwnerId,
    category: 'system',
    priority: 'alert',
    title: 'USDT Deposit Rejected',
    message: transfer.note,
    targetView: 'profile',
  });

  res.json({ ok: true, transfer });
});

app.post('/api/admin/transactions/:id/verify-onchain', requireAdmin, async (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const tx = store.transactions.find((t) => t.id === req.params.id && t.paymentMethod === 'crypto');
  if (!tx || !tx.txHash) {
    res.status(404).json({ error: 'Crypto transaction with TxHash not found' });
    return;
  }
  const chainMatch = USDT_SUPPORTED_CHAINS.find(
    (c) => c.networkLabel === tx.cryptoNetwork || c.id === tx.cryptoNetwork
  );
  const chain: UsdtChainId = chainMatch?.id || store.paymentSettings.activeChain;
  const adminWallet = store.getAdminTreasuryWallet();
  const expectedRecipient =
    tx.walletAddress || adminWallet.chainAddresses?.[chain] || adminWallet.address;

  const verification = await verifyUsdtTransactionOnChain({
    chain,
    txHash: tx.txHash,
    expectedRecipient,
    minAmountUsdt: Number(tx.cryptoAmount || tx.amountUsd),
    expectedSender: tx.senderAddress,
  });
  applyOnChainMetadataToTx(tx, verification);

  if (
    tx.status === 'pending' &&
    verification.outcome === 'verified' &&
    req.body?.autoApproveIfVerified !== false
  ) {
    finalizeVerifiedCryptoTransaction(tx, adminUser.id);
    store.scheduleSave();
    res.json({ ok: true, transaction: tx, verification, approved: true });
    return;
  }

  store.scheduleSave();
  res.json({ ok: true, transaction: tx, verification, approved: false });
});

app.post('/api/admin/transactions/:id/approve', requireAdmin, async (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const tx = store.transactions.find((t) => t.id === req.params.id);
  if (!tx) {
    res.status(404).json({ error: 'Transaction not found' });
    return;
  }
  if (tx.status !== 'pending') {
    res.status(400).json({ error: `Transaction is already ${tx.status}` });
    return;
  }

  const forceApprove = req.body?.forceApprove === true;
  if (tx.paymentMethod === 'crypto' && tx.txHash && !tx.onChainVerified && !forceApprove) {
    const chainMatch = USDT_SUPPORTED_CHAINS.find(
      (c) => c.networkLabel === tx.cryptoNetwork || c.id === tx.cryptoNetwork
    );
    const chain: UsdtChainId = chainMatch?.id || store.paymentSettings.activeChain;
    const adminWallet = store.getAdminTreasuryWallet();
    const expectedRecipient =
      tx.walletAddress || adminWallet.chainAddresses?.[chain] || adminWallet.address;
    const verification = await verifyUsdtTransactionOnChain({
      chain,
      txHash: tx.txHash,
      expectedRecipient,
      minAmountUsdt: Number(tx.cryptoAmount || tx.amountUsd),
      expectedSender: tx.senderAddress,
    });
    applyOnChainMetadataToTx(tx, verification);
    if (verification.outcome !== 'verified') {
      store.scheduleSave();
      res.status(400).json({
        error: `${verification.message} (Use Force Approve to override manually.)`,
        canForceApprove: true,
        verification,
      });
      return;
    }
  } else if (forceApprove && !tx.onChainVerified) {
    tx.verificationMessage = 'Manually approved by administrator override.';
  }

  if (typeof req.body?.adminNote === 'string') {
    tx.adminNote = req.body.adminNote.trim().slice(0, 200);
  }
  if (tx.paymentMethod === 'crypto') {
    finalizeVerifiedCryptoTransaction(tx, adminUser.id);
  } else {
    tx.status = 'completed';
    tx.reviewedBy = adminUser.id;
    tx.reviewedAt = Date.now();
    const u = store.users.get(tx.userId);
    if (u) {
      applyPaymentBenefits(u, tx.plan);
    }
  }
  store.scheduleSave();
  res.json({ ok: true, transaction: tx });
});

app.post('/api/admin/transactions/:id/reject', requireAdmin, (req, res) => {
  const adminUser = (req as express.Request & { authUser: UserProfile }).authUser;
  const tx = store.transactions.find((t) => t.id === req.params.id);
  if (!tx) {
    res.status(404).json({ error: 'Transaction not found' });
    return;
  }
  if (tx.status !== 'pending') {
    res.status(400).json({ error: `Transaction is already ${tx.status}` });
    return;
  }
  tx.status = 'rejected';
  tx.reviewedBy = adminUser.id;
  tx.reviewedAt = Date.now();
  tx.adminNote = String(req.body?.adminNote || 'Transaction hash could not be verified on-chain.').trim().slice(0, 200);
  const u = store.users.get(tx.userId);
  if (u) {
    pushUserNotification({
      recipientUserId: u.id,
      category: 'system',
      priority: 'alert',
      title: 'Crypto Payment Rejected',
      message: tx.adminNote,
      targetView: 'profile',
    });
  }
  res.json({ ok: true, transaction: tx });
});

app.post('/api/admin/transactions/:id/refund', requireAdmin, (req, res) => {
  const tx = store.transactions.find((t) => t.id === req.params.id);
  if (!tx) {
    res.status(404).json({ error: 'Transaction not found' });
    return;
  }
  tx.status = 'refunded';
  const u = store.users.get(tx.userId);
  if (u) {
    if (tx.plan === 'premium_monthly' || tx.plan === 'premium_annual') {
      u.subscription = 'free';
    }
    broadcastToUser(u.id, 'user:updated', u);
    pushUserNotification({
      recipientUserId: u.id,
      category: 'system',
      priority: 'important',
      title: 'Payment Refunded',
      message: `Your $${tx.amountUsd.toFixed(2)} transaction (${tx.plan}) has been refunded.`,
      targetView: 'profile',
    });
  }
  res.json({ ok: true, transaction: tx });
});

app.post('/api/admin/matches/:id/flag', requireAdmin, (req, res) => {
  const m = store.matchHistory.find((x) => x.id === req.params.id);
  if (!m) {
    res.status(404).json({ error: 'Match record not found' });
    return;
  }
  m.flaggedSuspicious = !m.flaggedSuspicious;
  res.json({ ok: true, match: m });
});

// Unused helper kept clean for room updates
void broadcastToRoom;

// ==========================================
// 7. SERVER & VITE INTEGRATION
// ==========================================

async function pollPendingOnChainCrypto() {
  const pendingDeposits = store.usdtTransfers
    .filter((t) => t.type === 'deposit_external' && t.status === 'pending' && !t.onChainVerified)
    .slice(0, 5);
  const pendingTxs = store.transactions
    .filter(
      (t) =>
        t.paymentMethod === 'crypto' &&
        t.status === 'pending' &&
        Boolean(t.txHash) &&
        !t.onChainVerified
    )
    .slice(0, 5);

  let changed = false;
  for (const dep of pendingDeposits) {
    const v = await verifyExternalDepositOnChain(dep);
    applyOnChainMetadataToTransfer(dep, v);
    if (v.outcome === 'verified' && store.paymentSettings.autoApproveCrypto) {
      finalizeVerifiedDeposit(dep, 'onchain_auto_verifier');
      changed = true;
    } else if (v.outcome === 'verified' || v.confirmations > 0) {
      emitWalletUpdate(dep.toOwnerId);
      changed = true;
    }
  }

  for (const tx of pendingTxs) {
    if (!tx.txHash) continue;
    const chainMatch = USDT_SUPPORTED_CHAINS.find(
      (c) => c.networkLabel === tx.cryptoNetwork || c.id === tx.cryptoNetwork
    );
    const chain: UsdtChainId = chainMatch?.id || store.paymentSettings.activeChain;
    const adminWallet = store.getAdminTreasuryWallet();
    const expectedRecipient =
      tx.walletAddress || adminWallet.chainAddresses?.[chain] || adminWallet.address;
    const v = await verifyUsdtTransactionOnChain({
      chain,
      txHash: tx.txHash,
      expectedRecipient,
      minAmountUsdt: Number(tx.cryptoAmount || tx.amountUsd),
      expectedSender: tx.senderAddress,
    });
    applyOnChainMetadataToTx(tx, v);
    if (v.outcome === 'verified' && store.paymentSettings.autoApproveCrypto) {
      finalizeVerifiedCryptoTransaction(tx, 'onchain_auto_verifier');
      changed = true;
    } else if (v.outcome === 'verified' || v.confirmations > 0) {
      changed = true;
    }
  }

  if (changed) {
    store.scheduleSave();
  }
}

async function bootstrap() {
  await store.initPersistence();

  const httpServer = http.createServer(app);
  attachWebSocketServer(httpServer);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false, allowedHosts: true },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patched = result.code.replace(
          /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
          'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });'
        );
        res.status(200).type('application/javascript').send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Play Hive server running at http://0.0.0.0:${PORT}`);
  });

  const onChainPollTimer = setInterval(() => {
    void pollPendingOnChainCrypto().catch(() => {});
  }, 45_000);

  const handleShutdown = async () => {
    clearInterval(onChainPollTimer);
    await store.flushPersistence().catch(() => {});
    process.exit(0);
  };
  process.once('SIGINT', () => {
    void handleShutdown();
  });
  process.once('SIGTERM', () => {
    void handleShutdown();
  });
}

bootstrap();
