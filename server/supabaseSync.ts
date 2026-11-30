import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AdminAnnouncement,
  AdminTeamMember,
  AppNotification,
  ChatMessage,
  CmsPage,
  FamilyMember,
  FriendRelation,
  GameDefinition,
  MatchHistoryRecord,
  ModerationReport,
  PaymentSettings,
  PaymentTransaction,
  SiteSeoSettings,
  Tournament,
  TournamentMatch,
  TournamentParticipant,
  UsdtTransferRecord,
  UsdtWallet,
  UserProfile,
} from '../src/types/platform.ts';

export interface SyncableCredentials {
  userId: string;
  username: string;
  email: string;
  phone?: string;
  passwordHash?: string;
  salt?: string;
  googleId?: string;
}

export interface SyncableSession {
  token: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
}

export interface SyncableStoreState {
  users: Map<string, UserProfile>;
  credentials: Map<string, SyncableCredentials>;
  sessions: Map<string, SyncableSession>;
  games: Map<string, GameDefinition>;
  tournaments: Map<string, Tournament>;
  cmsPages: Map<string, CmsPage>;
  usdtWallets: Map<string, UsdtWallet>;
  walletCredentials: Map<string, { hash: string; salt: string }>;
  usdtTransfers: UsdtTransferRecord[];
  transactions: PaymentTransaction[];
  friends: FriendRelation[];
  familyMembers: FamilyMember[];
  notifications: AppNotification[];
  announcements: AdminAnnouncement[];
  adminTeam: Map<string, AdminTeamMember>;
  matchHistory: MatchHistoryRecord[];
  reports: ModerationReport[];
  chatMessages: ChatMessage[];
  adminClaimHash: { hash: string; salt: string } | null;
  adminAccount: { userId: string; adminId: string; passwordHash: string; salt: string } | null;
  googleAuthConfig: {
    enabled: boolean;
    clientId: string;
    clientSecret: string;
    allowSignup: boolean;
  };
  seoSettings: SiteSeoSettings;
  paymentSettings: PaymentSettings;
  getPublicPaymentConfig(): unknown;
  getAdminTreasuryWallet(): UsdtWallet;
}

let cachedClient: SupabaseClient | null = null;
let cachedConfigKey = '';

export function isSupabaseConfigured(): boolean {
  const url = (process.env.SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return Boolean(url && serviceKey);
}

export function getSupabaseClient(): SupabaseClient | null {
  const url = (process.env.SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceKey) return null;
  const key = `${url}::${serviceKey.slice(0, 12)}`;
  if (!cachedClient || cachedConfigKey !== key) {
    cachedClient = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedConfigKey = key;
  }
  return cachedClient;
}

function toIso(ms: number | null | undefined): string | null {
  if (!ms || !Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

function fromIso(iso: string | null | undefined, fallback = Date.now()): number {
  if (!iso) return fallback;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : fallback;
}

async function upsertInChunks(
  client: SupabaseClient,
  table: string,
  rows: Record<string, unknown>[],
  onConflict: string
) {
  if (rows.length === 0) return;
  const chunkSize = 250;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const { error } = await client.from(table).upsert(chunk, { onConflict });
    if (error) {
      throw new Error(`Supabase upsert failed on ${table}: ${error.message}`);
    }
  }
}

async function pruneMissingRows(
  client: SupabaseClient,
  table: string,
  idColumn: string,
  activeIds: string[],
  knownPreviousIds: Set<string>
) {
  const activeSet = new Set(activeIds);
  const removed: string[] = [];
  for (const prevId of knownPreviousIds) {
    if (!activeSet.has(prevId)) removed.push(prevId);
  }
  if (removed.length > 0) {
    const chunkSize = 100;
    for (let i = 0; i < removed.length; i += chunkSize) {
      const chunk = removed.slice(i, i + chunkSize);
      const { error } = await client.from(table).delete().in(idColumn, chunk);
      if (error) {
        console.warn(`Supabase delete prune warning on ${table}:`, error.message);
      }
    }
  }
  knownPreviousIds.clear();
  for (const id of activeIds) knownPreviousIds.add(id);
}

const trackedIds = {
  sessions: new Set<string>(),
  adminTeam: new Set<string>(),
  notifications: new Set<string>(),
  familyMembers: new Set<string>(),
  chatMessages: new Set<string>(),
  cmsPages: new Set<string>(),
  games: new Set<string>(),
  tournaments: new Set<string>(),
};

let lastSyncError: string | null = null;
let lastSyncAt: number | null = null;
let lastHydratedFromSupabase = false;

export function getSupabaseSyncDiagnostics() {
  return {
    configured: isSupabaseConfigured(),
    hydrated: lastHydratedFromSupabase,
    lastSyncAt,
    lastSyncError,
  };
}

export async function loadStateFromSupabase(
  store: SyncableStoreState
): Promise<{ loaded: boolean; seededInitial: boolean }> {
  const client = getSupabaseClient();
  if (!client) return { loaded: false, seededInitial: false };

  const [
    profilesRes,
    credsRes,
    sessionsRes,
    gamesRes,
    tournamentsRes,
    tPartsRes,
    tMatchesRes,
    walletsRes,
    walletCredsRes,
    transfersRes,
    txsRes,
    friendsRes,
    familyRes,
    notifsRes,
    annRes,
    teamRes,
    historyRes,
    reportsRes,
    chatRes,
    cmsRes,
    settingsRes,
    secretsRes,
  ] = await Promise.all([
    client.from('profiles').select('*'),
    client.from('user_credentials').select('*'),
    client.from('server_sessions').select('*'),
    client.from('games').select('*'),
    client.from('tournaments').select('*'),
    client.from('tournament_participants').select('*'),
    client.from('tournament_matches').select('*'),
    client.from('usdt_wallets').select('*'),
    client.from('wallet_credentials').select('*'),
    client.from('usdt_transfers').select('*').order('created_at', { ascending: false }).limit(500),
    client.from('payment_transactions').select('*').order('created_at', { ascending: false }).limit(500),
    client.from('friends').select('*'),
    client.from('family_members').select('*'),
    client.from('notifications').select('*').order('created_at', { ascending: false }).limit(500),
    client.from('admin_announcements').select('*').order('created_at', { ascending: false }).limit(200),
    client.from('admin_team_members').select('*'),
    client.from('match_history').select('*').order('completed_at', { ascending: false }).limit(500),
    client.from('moderation_reports').select('*').order('created_at', { ascending: false }).limit(500),
    client.from('chat_messages').select('*').order('created_at', { ascending: true }).limit(400),
    client.from('cms_pages').select('*'),
    client.from('site_settings').select('*').eq('id', 1).maybeSingle(),
    client.from('admin_secrets').select('*'),
  ]);

  const errors = [
    profilesRes.error,
    credsRes.error,
    sessionsRes.error,
    gamesRes.error,
    tournamentsRes.error,
    walletsRes.error,
    settingsRes.error,
  ].filter(Boolean);
  if (errors.length > 0) {
    throw new Error(`Supabase hydration failed: ${errors.map((e) => e!.message).join('; ')}`);
  }

  const hasExistingData =
    (profilesRes.data?.length || 0) > 0 ||
    (gamesRes.data?.length || 0) > 0 ||
    (secretsRes.data?.length || 0) > 0;

  if (!hasExistingData) {
    // Fresh Supabase database: push seeded defaults into Supabase immediately
    await persistStateToSupabase(store);
    lastHydratedFromSupabase = true;
    return { loaded: true, seededInitial: true };
  }

  // Hydrate Users
  if (profilesRes.data && profilesRes.data.length > 0) {
    store.users.clear();
    for (const row of profilesRes.data) {
      const u: UserProfile = {
        id: row.id,
        username: row.username,
        email: row.email || undefined,
        phone: row.phone || undefined,
        authProvider: row.auth_provider === 'google' ? 'google' : 'local',
        googleId: row.google_id || undefined,
        isGuest: Boolean(row.is_guest),
        role: row.role || 'player',
        status: row.status || 'active',
        avatarId: row.avatar_id || 'bee_ace',
        bio: row.bio || '',
        country: row.country || 'Global',
        platform: row.platform || 'web',
        xp: Number(row.xp || 0),
        level: Number(row.level || 1),
        coins: Number(row.coins || 0),
        subscription: row.subscription || 'free',
        cosmeticsOwned: Array.isArray(row.cosmetics_owned) ? row.cosmetics_owned : ['frame_honeycomb'],
        equippedFrame: row.equipped_frame || 'frame_honeycomb',
        stats: row.stats || {
          matchesPlayed: 0,
          wins: 0,
          losses: 0,
          draws: 0,
          winStreak: 0,
          bestStreak: 0,
        },
        achievements: Array.isArray(row.achievements) ? row.achievements : [],
        lastDailyClaimAt: row.last_daily_claim_at ? fromIso(row.last_daily_claim_at) : null,
        createdAt: fromIso(row.created_at),
        onlineStatus: row.online_status || 'offline',
        totalPlayTimeSec: Number(row.total_play_time_sec || 0),
        lastActiveAt: fromIso(row.last_active_at),
        sessionCount: Number(row.session_count || 1),
        activeDates: Array.isArray(row.active_dates) ? row.active_dates : [],
        isRetained: Boolean(row.is_retained),
        familyGroupId: row.family_group_id || undefined,
      };
      store.users.set(u.id, u);
    }
  }

  // Hydrate Credentials
  if (credsRes.data) {
    store.credentials.clear();
    for (const row of credsRes.data) {
      store.credentials.set(String(row.email).toLowerCase(), {
        userId: row.user_id,
        username: row.username,
        email: row.email,
        phone: row.phone || undefined,
        passwordHash: row.password_hash || undefined,
        salt: row.password_salt || undefined,
        googleId: row.google_id || undefined,
      });
    }
  }

  // Hydrate Active Sessions
  if (sessionsRes.data) {
    const now = Date.now();
    store.sessions.clear();
    trackedIds.sessions.clear();
    for (const row of sessionsRes.data) {
      const expiresAt = fromIso(row.expires_at, 0);
      if (expiresAt > now) {
        store.sessions.set(row.token, {
          token: row.token,
          userId: row.user_id,
          createdAt: fromIso(row.created_at),
          expiresAt,
        });
        trackedIds.sessions.add(row.token);
      }
    }
  }

  // Hydrate Games
  if (gamesRes.data && gamesRes.data.length > 0) {
    store.games.clear();
    trackedIds.games.clear();
    for (const row of gamesRes.data) {
      const g: GameDefinition = {
        id: row.id,
        slug: row.slug,
        title: row.title,
        tagline: row.tagline || '',
        description: row.description || '',
        category: row.category || 'Arcade',
        minPlayers: Number(row.min_players || 2),
        maxPlayers: Number(row.max_players || 4),
        coverImage: row.cover_image || '',
        published: Boolean(row.published),
        featured: Boolean(row.featured),
        sourceType: row.source_type || 'builtin',
        supportsSpectators: Boolean(row.supports_spectators),
        supportsBots: Boolean(row.supports_bots),
        externalConfig: row.external_config || undefined,
        stats: row.stats || { activeRooms: 0, totalMatches: 0 },
      };
      store.games.set(g.id, g);
      trackedIds.games.add(g.id);
    }
  }

  // Hydrate Tournaments + Participants + Matches
  if (tournamentsRes.data && tournamentsRes.data.length > 0) {
    const partsByT = new Map<string, TournamentParticipant[]>();
    for (const pr of tPartsRes.data || []) {
      const list = partsByT.get(pr.tournament_id) || [];
      list.push({
        userId: pr.user_id,
        username: pr.username,
        avatarId: pr.avatar_id || 'bee_ace',
        seed: Number(pr.seed || 1),
        eliminated: Boolean(pr.eliminated),
        points: Number(pr.points || 0),
        approvalStatus: pr.approval_status || 'pending',
        acceptedTermsAt: fromIso(pr.accepted_terms_at),
      });
      partsByT.set(pr.tournament_id, list);
    }

    const matchesByT = new Map<string, TournamentMatch[]>();
    for (const mr of tMatchesRes.data || []) {
      const list = matchesByT.get(mr.tournament_id) || [];
      list.push({
        id: mr.id,
        round: Number(mr.round || 1),
        podIndex: Number(mr.pod_index || 1),
        playerIds: Array.isArray(mr.player_ids) ? mr.player_ids : [],
        playerAId: mr.player_a_id || null,
        playerBId: mr.player_b_id || null,
        winnerId: mr.winner_id || null,
        status: mr.status || 'pending',
        roomId: mr.room_id || undefined,
      });
      matchesByT.set(mr.tournament_id, list);
    }

    store.tournaments.clear();
    trackedIds.tournaments.clear();
    for (const row of tournamentsRes.data) {
      const tableMatches = matchesByT.get(row.id) || [];
      const jsonMatches = Array.isArray(row.matches) ? (row.matches as TournamentMatch[]) : [];
      const t: Tournament = {
        id: row.id,
        title: row.title,
        gameId: row.game_id,
        gameTitle: row.game_title || '',
        description: row.description || '',
        termsAndConditions: row.terms_and_conditions || '',
        visibility: row.visibility || 'global',
        privateCode: row.private_code || undefined,
        activeRoomId: row.active_room_id || undefined,
        status: row.status || 'REGISTRATION',
        maxParticipants: Number(row.max_participants || 64),
        playersPerMatch: Number(row.players_per_match || 4),
        totalRounds: Number(row.total_rounds || 1),
        currentRound: Number(row.current_round || 0),
        prizeCoins: Number(row.prize_coins || 0),
        prizeXp: Number(row.prize_xp || 0),
        entryType: row.entry_type || 'free',
        startsAt: fromIso(row.starts_at),
        participants: partsByT.get(row.id) || [],
        matches: jsonMatches.length >= tableMatches.length ? jsonMatches : tableMatches,
        championId: row.champion_id || null,
      };
      store.tournaments.set(t.id, t);
      trackedIds.tournaments.add(t.id);
    }
  }

  // Hydrate USDT Wallets & Wallet Credentials
  if (walletsRes.data && walletsRes.data.length > 0) {
    store.usdtWallets.clear();
    for (const row of walletsRes.data) {
      const activeChain = row.active_chain || 'TRC20';
      const w: UsdtWallet = {
        ownerId: row.owner_id,
        ownerUsername: row.owner_username,
        currency: 'USDT',
        activeChain,
        networkLabel: row.active_chain,
        address: row.address,
        chainAddresses: row.chain_addresses || {},
        balanceUsdt: Number(row.balance_usdt || 0),
        totalReceivedUsdt: Number(row.total_received_usdt || 0),
        totalSentUsdt: Number(row.total_sent_usdt || 0),
        hasWalletPassword: Boolean(row.has_wallet_password),
        updatedAt: fromIso(row.updated_at),
      };
      store.usdtWallets.set(w.ownerId, w);
    }
  }

  if (walletCredsRes.data) {
    store.walletCredentials.clear();
    for (const row of walletCredsRes.data) {
      store.walletCredentials.set(row.owner_id, {
        hash: row.password_hash,
        salt: row.password_salt,
      });
    }
  }

  if (transfersRes.data) {
    store.usdtTransfers = transfersRes.data.map((row) => ({
      id: row.id,
      type: row.transfer_type,
      chain: row.chain,
      networkLabel: row.network_label,
      currency: 'USDT',
      amountUsdt: Number(row.amount_usdt || 0),
      fromOwnerId: row.from_owner_id,
      fromUsername: row.from_username,
      fromAddress: row.from_address,
      toOwnerId: row.to_owner_id,
      toUsername: row.to_username,
      toAddress: row.to_address,
      txHash: row.tx_hash,
      note: row.note || undefined,
      planId: row.plan_id || undefined,
      status: row.status,
      createdAt: fromIso(row.created_at),
      reviewedBy: row.reviewed_by || undefined,
      reviewedAt: row.reviewed_at ? fromIso(row.reviewed_at) : undefined,
      onChainVerified: Boolean(row.on_chain_verified),
      confirmations: typeof row.confirmations === 'number' ? row.confirmations : undefined,
      blockNumber: typeof row.block_number === 'number' ? row.block_number : undefined,
      explorerUrl: row.explorer_url || undefined,
      verificationMessage: row.verification_message || undefined,
    }));
  }

  if (txsRes.data) {
    store.transactions = txsRes.data.map((row) => ({
      id: row.id,
      userId: row.user_id,
      username: row.username,
      plan: row.plan,
      amountUsd: Number(row.amount_usd || 0),
      paymentMethod: row.payment_method,
      cryptoCurrency: row.crypto_currency || undefined,
      cryptoNetwork: row.crypto_network || undefined,
      cryptoAmount: row.crypto_amount || undefined,
      walletAddress: row.wallet_address || undefined,
      senderAddress: row.sender_address || undefined,
      txHash: row.tx_hash || undefined,
      adminNote: row.admin_note || undefined,
      reviewedBy: row.reviewed_by || undefined,
      reviewedAt: row.reviewed_at ? fromIso(row.reviewed_at) : undefined,
      status: row.status,
      createdAt: fromIso(row.created_at),
      onChainVerified: Boolean(row.on_chain_verified),
      confirmations: typeof row.confirmations === 'number' ? row.confirmations : undefined,
      blockNumber: typeof row.block_number === 'number' ? row.block_number : undefined,
      explorerUrl: row.explorer_url || undefined,
      verificationMessage: row.verification_message || undefined,
    }));
  }

  if (friendsRes.data) {
    store.friends = friendsRes.data.map((row) => ({
      userId: row.user_id,
      friendId: row.friend_id,
      requesterId: row.requester_id,
      status: row.status,
      createdAt: fromIso(row.created_at),
    }));
  }

  if (familyRes.data) {
    trackedIds.familyMembers.clear();
    store.familyMembers = familyRes.data.map((row) => {
      trackedIds.familyMembers.add(row.id);
      return {
        id: row.id,
        familyGroupId: row.family_group_id,
        ownerUserId: row.owner_user_id,
        memberUserId: row.member_user_id || undefined,
        name: row.name,
        relationship: row.relationship,
        contactOrHandle: row.contact_or_handle || '',
        avatarId: row.avatar_id || 'bee_ace',
        isRegistered: Boolean(row.is_registered),
        status: row.status === 'pending' ? 'pending' : 'accepted',
        addedAt: fromIso(row.added_at),
      };
    });
  }

  if (notifsRes.data) {
    trackedIds.notifications.clear();
    store.notifications = notifsRes.data.map((row) => {
      trackedIds.notifications.add(row.id);
      return {
        id: row.id,
        audience: row.audience,
        recipientUserId: row.recipient_user_id,
        category: row.category,
        priority: row.priority || 'info',
        title: row.title,
        message: row.message,
        readBy: Array.isArray(row.read_by) ? row.read_by : [],
        createdAt: fromIso(row.created_at),
        createdByName: row.created_by_name || undefined,
        targetView: row.target_view || undefined,
        meta: row.meta || undefined,
      };
    });
  }

  if (annRes.data) {
    store.announcements = annRes.data.map((row) => ({
      id: row.id,
      title: row.title,
      message: row.message,
      targetType: row.target_type,
      targetUserIds: Array.isArray(row.target_user_ids) ? row.target_user_ids : [],
      targetUsernames: Array.isArray(row.target_usernames) ? row.target_usernames : [],
      priority: row.priority || 'important',
      createdAt: fromIso(row.created_at),
      createdById: row.created_by_id,
      createdByName: row.created_by_name,
    }));
  }

  if (teamRes.data) {
    store.adminTeam.clear();
    trackedIds.adminTeam.clear();
    for (const row of teamRes.data) {
      const m: AdminTeamMember = {
        id: row.id,
        userId: row.user_id || undefined,
        email: row.email || undefined,
        phone: row.phone || undefined,
        label: row.label || undefined,
        neverLose: Boolean(row.never_lose),
        createdById: row.created_by || undefined,
        createdAt: fromIso(row.created_at),
        updatedAt: fromIso(row.updated_at),
      };
      store.adminTeam.set(m.id, m);
      trackedIds.adminTeam.add(m.id);
    }
  }

  if (historyRes.data) {
    store.matchHistory = historyRes.data.map((row) => ({
      id: row.id,
      roomId: row.room_id || 'archived',
      gameId: row.game_id,
      gameTitle: row.game_title,
      players: Array.isArray(row.players) ? row.players : [],
      durationSec: Number(row.duration_sec || 0),
      completedAt: fromIso(row.completed_at),
      flaggedSuspicious: Boolean(row.flagged_suspicious),
    }));
  }

  if (reportsRes.data) {
    store.reports = reportsRes.data.map((row) => ({
      id: row.id,
      reporterId: row.reporter_id,
      reporterName: row.reporter_name,
      targetUserId: row.target_user_id,
      targetUsername: row.target_username,
      reason: row.reason,
      context: row.context || '',
      status: row.status || 'open',
      createdAt: fromIso(row.created_at),
    }));
  }

  if (chatRes.data && chatRes.data.length > 0) {
    trackedIds.chatMessages.clear();
    store.chatMessages = chatRes.data.map((row) => {
      trackedIds.chatMessages.add(row.id);
      return {
        id: row.id,
        channel: row.channel,
        senderId: row.sender_id,
        senderName: row.sender_name,
        senderRole: row.sender_role,
        text: row.text,
        timestamp: fromIso(row.created_at),
        flagged: Boolean(row.flagged),
      };
    });
  }

  if (cmsRes.data && cmsRes.data.length > 0) {
    store.cmsPages.clear();
    trackedIds.cmsPages.clear();
    for (const row of cmsRes.data) {
      const p: CmsPage = {
        id: row.id,
        slug: row.slug,
        title: row.title,
        metaTitle: row.meta_title,
        metaDescription: row.meta_description || '',
        published: Boolean(row.published),
        sections: Array.isArray(row.sections) ? row.sections : [],
        updatedAt: fromIso(row.updated_at),
      };
      store.cmsPages.set(p.id, p);
      trackedIds.cmsPages.add(p.id);
    }
  }

  if (settingsRes.data?.seo_config && Object.keys(settingsRes.data.seo_config).length > 0) {
    store.seoSettings = {
      ...store.seoSettings,
      ...(settingsRes.data.seo_config as Partial<SiteSeoSettings>),
    };
  }

  if (secretsRes.data) {
    for (const sec of secretsRes.data) {
      if (sec.key === 'admin_auth' && sec.value && typeof sec.value === 'object') {
        const v = sec.value as {
          adminClaimHash?: { hash: string; salt: string } | null;
          adminAccount?: { userId: string; adminId: string; passwordHash: string; salt: string } | null;
        };
        if (v.adminClaimHash) store.adminClaimHash = v.adminClaimHash;
        if (v.adminAccount) store.adminAccount = v.adminAccount;
      } else if (sec.key === 'google_auth' && sec.value && typeof sec.value === 'object') {
        store.googleAuthConfig = {
          ...store.googleAuthConfig,
          ...(sec.value as Partial<typeof store.googleAuthConfig>),
        };
      } else if (sec.key === 'payment_settings' && sec.value && typeof sec.value === 'object') {
        store.paymentSettings = {
          ...store.paymentSettings,
          ...(sec.value as Partial<PaymentSettings>),
        };
      }
    }
  }

  store.getAdminTreasuryWallet();
  lastHydratedFromSupabase = true;
  lastSyncAt = Date.now();
  lastSyncError = null;
  return { loaded: true, seededInitial: false };
}

let activeSyncPromise: Promise<void> | null = null;
let queuedSyncAgain = false;

export async function persistStateToSupabase(store: SyncableStoreState): Promise<void> {
  if (!isSupabaseConfigured()) return;
  if (activeSyncPromise) {
    queuedSyncAgain = true;
    await activeSyncPromise;
    return;
  }

  const runSync = async () => {
    const client = getSupabaseClient();
    if (!client) return;

    const userIds = new Set(store.users.keys());
    const gameIds = new Set(store.games.keys());
    const now = Date.now();

    // 1. Profiles
    const profileRows = Array.from(store.users.values()).map((u) => ({
      id: u.id,
      username: u.username,
      email: u.email || null,
      phone: u.phone?.trim() ? u.phone.trim() : null,
      auth_provider: u.authProvider || (u.isGuest ? 'guest' : 'local'),
      google_id: u.googleId || null,
      is_guest: Boolean(u.isGuest),
      role: u.role,
      status: u.status,
      avatar_id: u.avatarId,
      bio: u.bio || '',
      country: u.country || 'Global',
      platform: u.platform || 'web',
      xp: Math.max(0, Math.round(u.xp || 0)),
      level: Math.max(1, Math.round(u.level || 1)),
      coins: Math.max(0, Math.round(u.coins || 0)),
      subscription: u.subscription,
      cosmetics_owned: u.cosmeticsOwned || ['frame_honeycomb'],
      equipped_frame: u.equippedFrame || 'frame_honeycomb',
      stats: u.stats,
      achievements: u.achievements || [],
      last_daily_claim_at: toIso(u.lastDailyClaimAt),
      online_status: u.onlineStatus || 'offline',
      total_play_time_sec: Math.max(0, Math.round(u.totalPlayTimeSec || 0)),
      last_active_at: toIso(u.lastActiveAt || u.createdAt) || new Date().toISOString(),
      session_count: Math.max(1, Math.round(u.sessionCount || 1)),
      active_dates: u.activeDates || [],
      is_retained: Boolean(u.isRetained),
      family_group_id: u.familyGroupId || null,
      created_at: toIso(u.createdAt) || new Date().toISOString(),
    }));
    await upsertInChunks(client, 'profiles', profileRows, 'id');

    // 2. User credentials & active sessions
    const credRows = Array.from(store.credentials.values())
      .filter((c) => userIds.has(c.userId))
      .map((c) => ({
        user_id: c.userId,
        username: c.username,
        email: c.email,
        phone: c.phone || store.users.get(c.userId)?.phone || null,
        password_hash: c.passwordHash || null,
        password_salt: c.salt || null,
        google_id: c.googleId || null,
      }));
    await upsertInChunks(client, 'user_credentials', credRows, 'user_id');

    const sessionRows = Array.from(store.sessions.values())
      .filter((s) => s.expiresAt > now && userIds.has(s.userId))
      .map((s) => ({
        token: s.token,
        user_id: s.userId,
        created_at: toIso(s.createdAt) || new Date().toISOString(),
        expires_at: toIso(s.expiresAt) || new Date(now + 86400000).toISOString(),
      }));
    await upsertInChunks(client, 'server_sessions', sessionRows, 'token');
    await pruneMissingRows(
      client,
      'server_sessions',
      'token',
      sessionRows.map((r) => r.token),
      trackedIds.sessions
    );

    // 3. Games
    const gameRows = Array.from(store.games.values()).map((g) => ({
      id: g.id,
      slug: g.slug,
      title: g.title,
      tagline: g.tagline || '',
      description: g.description || '',
      category: g.category || 'Arcade',
      min_players: g.minPlayers,
      max_players: g.maxPlayers,
      cover_image: g.coverImage || '',
      published: Boolean(g.published),
      featured: Boolean(g.featured),
      source_type: g.sourceType || 'builtin',
      supports_spectators: Boolean(g.supportsSpectators),
      supports_bots: Boolean(g.supportsBots),
      external_config: g.externalConfig || null,
      stats: g.stats || { activeRooms: 0, totalMatches: 0 },
    }));
    await upsertInChunks(client, 'games', gameRows, 'id');
    await pruneMissingRows(
      client,
      'games',
      'id',
      gameRows.map((r) => r.id),
      trackedIds.games
    );

    // 4. Tournaments, Participants & Matches
    const tournamentRows = Array.from(store.tournaments.values())
      .filter((t) => gameIds.has(t.gameId))
      .map((t) => ({
        id: t.id,
        title: t.title,
        game_id: t.gameId,
        game_title: t.gameTitle || '',
        description: t.description || '',
        terms_and_conditions: t.termsAndConditions || '',
        visibility: t.visibility || 'global',
        private_code: t.privateCode || null,
        active_room_id: t.activeRoomId || null,
        status: t.status,
        max_participants: Math.max(2, t.maxParticipants || 64),
        players_per_match: Math.max(2, t.playersPerMatch || 4),
        total_rounds: Math.max(1, t.totalRounds || 1),
        current_round: Math.max(0, t.currentRound || 0),
        prize_coins: Math.max(0, t.prizeCoins || 0),
        prize_xp: Math.max(0, t.prizeXp || 0),
        entry_type: t.entryType || 'free',
        starts_at: toIso(t.startsAt) || new Date().toISOString(),
        matches: t.matches.length <= 2000 ? t.matches : [],
        champion_id: t.championId && userIds.has(t.championId) ? t.championId : null,
      }));
    await upsertInChunks(client, 'tournaments', tournamentRows, 'id');
    await pruneMissingRows(
      client,
      'tournaments',
      'id',
      tournamentRows.map((r) => r.id),
      trackedIds.tournaments
    );

    const participantRows: Record<string, unknown>[] = [];
    const matchRows: Record<string, unknown>[] = [];
    for (const t of store.tournaments.values()) {
      if (!gameIds.has(t.gameId)) continue;
      for (const p of t.participants) {
        if (!userIds.has(p.userId)) continue;
        participantRows.push({
          tournament_id: t.id,
          user_id: p.userId,
          username: p.username,
          avatar_id: p.avatarId || 'bee_ace',
          seed: Math.max(1, p.seed || 1),
          eliminated: Boolean(p.eliminated),
          points: p.points || 0,
          approval_status: p.approvalStatus || 'pending',
          accepted_terms_at: toIso(p.acceptedTermsAt) || new Date().toISOString(),
        });
      }
      for (const m of t.matches) {
        matchRows.push({
          id: m.id,
          tournament_id: t.id,
          round: Math.max(1, m.round || 1),
          pod_index: Math.max(1, m.podIndex || 1),
          player_ids: m.playerIds || [],
          player_a_id: m.playerAId && userIds.has(m.playerAId) ? m.playerAId : null,
          player_b_id: m.playerBId && userIds.has(m.playerBId) ? m.playerBId : null,
          winner_id: m.winnerId && userIds.has(m.winnerId) ? m.winnerId : null,
          status: m.status || 'pending',
          room_id: m.roomId || null,
        });
      }
    }
    await upsertInChunks(client, 'tournament_participants', participantRows, 'tournament_id,user_id');
    await upsertInChunks(client, 'tournament_matches', matchRows, 'id');

    // 5. USDT Wallets, Wallet Credentials, Transfers & Payment Transactions
    const walletRows = Array.from(store.usdtWallets.values()).map((w) => ({
      owner_id: w.ownerId,
      owner_username: w.ownerUsername,
      currency: 'USDT',
      active_chain: w.activeChain,
      address: w.address,
      chain_addresses: w.chainAddresses || {},
      balance_usdt: Math.max(0, Number(w.balanceUsdt || 0)),
      total_received_usdt: Math.max(0, Number(w.totalReceivedUsdt || 0)),
      total_sent_usdt: Math.max(0, Number(w.totalSentUsdt || 0)),
      has_wallet_password: Boolean(w.hasWalletPassword),
    }));
    await upsertInChunks(client, 'usdt_wallets', walletRows, 'owner_id');

    const walletCredRows = Array.from(store.walletCredentials.entries()).map(([ownerId, cred]) => ({
      owner_id: ownerId,
      password_hash: cred.hash,
      password_salt: cred.salt,
    }));
    await upsertInChunks(client, 'wallet_credentials', walletCredRows, 'owner_id');

    const transferRows = store.usdtTransfers.slice(0, 500).map((t) => ({
      id: t.id,
      transfer_type: t.type,
      chain: t.chain,
      network_label: t.networkLabel,
      currency: 'USDT',
      amount_usdt: Math.max(0.01, Number(t.amountUsdt || 0.01)),
      from_owner_id: t.fromOwnerId,
      from_username: t.fromUsername,
      from_address: t.fromAddress,
      to_owner_id: t.toOwnerId,
      to_username: t.toUsername,
      to_address: t.toAddress,
      tx_hash: t.txHash,
      note: t.note || null,
      plan_id: t.planId || null,
      status: t.status,
      reviewed_by: t.reviewedBy || null,
      reviewed_at: toIso(t.reviewedAt),
      on_chain_verified: Boolean(t.onChainVerified),
      confirmations: Math.max(0, Math.round(t.confirmations || 0)),
      block_number: typeof t.blockNumber === 'number' ? Math.round(t.blockNumber) : null,
      explorer_url: t.explorerUrl || null,
      verification_message: t.verificationMessage || null,
      created_at: toIso(t.createdAt) || new Date().toISOString(),
    }));
    await upsertInChunks(client, 'usdt_transfers', transferRows, 'id');

    const txRows = store.transactions
      .slice(0, 500)
      .filter((tx) => userIds.has(tx.userId))
      .map((tx) => ({
        id: tx.id,
        user_id: tx.userId,
        username: tx.username,
        plan: tx.plan,
        amount_usd: Math.max(0, Number(tx.amountUsd || 0)),
        payment_method: tx.paymentMethod,
        crypto_currency: tx.cryptoCurrency || null,
        crypto_network: tx.cryptoNetwork || null,
        crypto_amount: tx.cryptoAmount || null,
        wallet_address: tx.walletAddress || null,
        sender_address: tx.senderAddress || null,
        tx_hash: tx.txHash || null,
        admin_note: tx.adminNote || null,
        reviewed_by: tx.reviewedBy && userIds.has(tx.reviewedBy) ? tx.reviewedBy : null,
        reviewed_at: toIso(tx.reviewedAt),
        status: tx.status,
        on_chain_verified: Boolean(tx.onChainVerified),
        confirmations: Math.max(0, Math.round(tx.confirmations || 0)),
        block_number: typeof tx.blockNumber === 'number' ? Math.round(tx.blockNumber) : null,
        explorer_url: tx.explorerUrl || null,
        verification_message: tx.verificationMessage || null,
        created_at: toIso(tx.createdAt) || new Date().toISOString(),
      }));
    await upsertInChunks(client, 'payment_transactions', txRows, 'id');

    // 6. Friends, Family, Notifications, Announcements, Admin Team, History, Reports, Chat
    const friendRows = store.friends
      .filter((f) => userIds.has(f.userId) && userIds.has(f.friendId) && userIds.has(f.requesterId))
      .map((f) => ({
        user_id: f.userId,
        friend_id: f.friendId,
        requester_id: f.requesterId,
        status: f.status,
        created_at: toIso(f.createdAt) || new Date().toISOString(),
      }));
    await upsertInChunks(client, 'friends', friendRows, 'user_id,friend_id');

    const familyRows = store.familyMembers
      .filter((m) => userIds.has(m.ownerUserId))
      .map((m) => ({
        id: m.id,
        family_group_id: m.familyGroupId,
        owner_user_id: m.ownerUserId,
        member_user_id: m.memberUserId && userIds.has(m.memberUserId) ? m.memberUserId : null,
        name: m.name,
        relationship: m.relationship || 'Relative',
        contact_or_handle: m.contactOrHandle || '',
        avatar_id: m.avatarId || 'bee_ace',
        is_registered: Boolean(m.isRegistered),
        status: m.status === 'pending' ? 'pending' : 'accepted',
        added_at: toIso(m.addedAt) || new Date().toISOString(),
      }));
    await upsertInChunks(client, 'family_members', familyRows, 'id');
    await pruneMissingRows(
      client,
      'family_members',
      'id',
      familyRows.map((r) => r.id),
      trackedIds.familyMembers
    );

    const notifRows = store.notifications.slice(0, 500).map((n) => ({
      id: n.id,
      audience: n.audience,
      recipient_user_id: n.recipientUserId,
      category: n.category,
      priority: n.priority || 'info',
      title: n.title,
      message: n.message,
      created_by_name: n.createdByName || null,
      target_view: n.targetView || null,
      read_by: n.readBy || [],
      meta: n.meta || null,
      created_at: toIso(n.createdAt) || new Date().toISOString(),
    }));
    await upsertInChunks(client, 'notifications', notifRows, 'id');
    await pruneMissingRows(
      client,
      'notifications',
      'id',
      notifRows.map((r) => r.id),
      trackedIds.notifications
    );

    const annRows = store.announcements
      .filter((a) => userIds.has(a.createdById))
      .map((a) => ({
        id: a.id,
        title: a.title,
        message: a.message,
        target_type: a.targetType,
        target_user_ids: a.targetUserIds || [],
        target_usernames: a.targetUsernames || [],
        priority: a.priority || 'important',
        created_by_id: a.createdById,
        created_by_name: a.createdByName,
        created_at: toIso(a.createdAt) || new Date().toISOString(),
      }));
    await upsertInChunks(client, 'admin_announcements', annRows, 'id');

    const teamRows = Array.from(store.adminTeam.values()).map((m) => ({
      id: m.id,
      user_id: m.userId || null,
      email: m.email || null,
      phone: m.phone || null,
      label: m.label || null,
      never_lose: Boolean(m.neverLose),
      created_by: m.createdById && userIds.has(m.createdById) ? m.createdById : null,
      created_at: toIso(m.createdAt) || new Date().toISOString(),
      updated_at: toIso(m.updatedAt) || new Date().toISOString(),
    }));
    await upsertInChunks(client, 'admin_team_members', teamRows, 'id');
    await pruneMissingRows(
      client,
      'admin_team_members',
      'id',
      teamRows.map((r) => r.id),
      trackedIds.adminTeam
    );

    const historyRows = store.matchHistory
      .slice(0, 500)
      .filter((h) => gameIds.has(h.gameId))
      .map((h) => ({
        id: h.id,
        room_id: null, // rooms are transient WebSocket rooms and may be closed/expired
        game_id: h.gameId,
        game_title: h.gameTitle,
        players: h.players || [],
        duration_sec: Math.max(0, Math.round(h.durationSec || 0)),
        flagged_suspicious: Boolean(h.flaggedSuspicious),
        completed_at: toIso(h.completedAt) || new Date().toISOString(),
      }));
    await upsertInChunks(client, 'match_history', historyRows, 'id');

    const reportRows = store.reports
      .slice(0, 500)
      .filter((r) => userIds.has(r.reporterId) && userIds.has(r.targetUserId))
      .map((r) => ({
        id: r.id,
        reporter_id: r.reporterId,
        reporter_name: r.reporterName,
        target_user_id: r.targetUserId,
        target_username: r.targetUsername,
        reason: r.reason,
        context: r.context || '',
        status: r.status || 'open',
        created_at: toIso(r.createdAt) || new Date().toISOString(),
      }));
    await upsertInChunks(client, 'moderation_reports', reportRows, 'id');

    const chatRows = store.chatMessages
      .slice(-200)
      .filter((m) => m.text && m.text.trim().length > 0)
      .map((m) => ({
        id: m.id,
        channel: m.channel,
        sender_id: m.senderId,
        sender_name: m.senderName,
        sender_role: m.senderRole,
        text: m.text.slice(0, 500),
        flagged: Boolean(m.flagged),
        created_at: toIso(m.timestamp) || new Date().toISOString(),
      }));
    await upsertInChunks(client, 'chat_messages', chatRows, 'id');
    await pruneMissingRows(
      client,
      'chat_messages',
      'id',
      chatRows.map((r) => r.id),
      trackedIds.chatMessages
    );

    // 7. CMS, Site Settings & Admin Secrets
    const cmsRows = Array.from(store.cmsPages.values()).map((p) => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      meta_title: p.metaTitle,
      meta_description: p.metaDescription || '',
      published: Boolean(p.published),
      sections: p.sections || [],
      updated_at: toIso(p.updatedAt) || new Date().toISOString(),
    }));
    await upsertInChunks(client, 'cms_pages', cmsRows, 'id');
    await pruneMissingRows(
      client,
      'cms_pages',
      'id',
      cmsRows.map((r) => r.id),
      trackedIds.cmsPages
    );

    const { error: settingsErr } = await client.from('site_settings').upsert(
      {
        id: 1,
        seo_config: store.seoSettings,
        payment_public_config: store.getPublicPaymentConfig(),
        google_auth_public_config: {
          enabled: store.googleAuthConfig.enabled,
          allowSignup: store.googleAuthConfig.allowSignup,
        },
      },
      { onConflict: 'id' }
    );
    if (settingsErr) {
      throw new Error(`Supabase upsert failed on site_settings: ${settingsErr.message}`);
    }

    const secretRows = [
      {
        key: 'admin_auth',
        value: {
          adminClaimHash: store.adminClaimHash,
          adminAccount: store.adminAccount,
        },
      },
      {
        key: 'google_auth',
        value: store.googleAuthConfig,
      },
      {
        key: 'payment_settings',
        value: store.paymentSettings,
      },
    ];
    await upsertInChunks(client, 'admin_secrets', secretRows, 'key');

    lastSyncAt = Date.now();
    lastSyncError = null;
  };

  activeSyncPromise = (async () => {
    try {
      await runSync();
      while (queuedSyncAgain) {
        queuedSyncAgain = false;
        await runSync();
      }
    } catch (err) {
      lastSyncError = err instanceof Error ? err.message : String(err);
      console.warn('Supabase persistence sync warning:', lastSyncError);
    } finally {
      activeSyncPromise = null;
    }
  })();

  await activeSyncPromise;
}
