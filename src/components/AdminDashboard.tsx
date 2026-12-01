import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Check,
  Clock,
  Copy,
  CreditCard,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Gamepad2,
  Globe,
  KeyRound,
  Lock,
  Megaphone,
  Pencil,
  PlugZap,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type {
  AdminAnnouncement,
  AdminTeamMemberView,
  AnnouncementPriority,
  ChatMessage,
  CmsPage,
  CmsSection,
  GameDefinition,
  GameRoom,
  GoogleAuthAdminSettings,
  GoogleAuthPublicStatus,
  MatchHistoryRecord,
  ModerationReport,
  PaymentSettings,
  PaymentTransaction,
  PlayerRankingSummary,
  PublicPaymentConfig,
  SiteSeoSettings,
  Tournament,
  UsdtChainId,
  UsdtChainMeta,
  UsdtTransferRecord,
  UsdtWallet,
  UserNotificationItem,
  UserProfile,
  WalletPromotionConfig,
} from '../types/platform';
import { computePlayerRanking } from '../utils/ranking';
import { AvatarBadge } from './AvatarBadge';
import { PerformanceBadgeList, RankBadge } from './RankBadge';
import { TournamentBracketTree } from './TournamentBracketTree';

interface AdminOverviewData {
  metrics: {
    totalUsers: number;
    onlineUsers: number;
    liveActiveUsers: number;
    liveVisitors: number;
    activeAccounts: number;
    deactivatedAccounts: number;
    retainedUsers: number;
    retentionRatePct: number;
    totalPlayTimeSec: number;
    activeRooms: number;
    activeSessions: number;
    totalMatches: number;
    premiumMembers: number;
    openReports: number;
    revenueUsd: number;
  };
  liveConnectedUserIds: string[];
  users: UserProfile[];
  adminTeam?: AdminTeamMemberView[];
  rooms: GameRoom[];
  games: GameDefinition[];
  tournaments: Tournament[];
  cmsPages: CmsPage[];
  seo: SiteSeoSettings;
  googleAuth?: GoogleAuthAdminSettings;
  paymentSettings?: PaymentSettings;
  supportedChains?: UsdtChainMeta[];
  adminWallet?: UsdtWallet;
  userWallets?: UsdtWallet[];
  walletTransfers?: UsdtTransferRecord[];
  announcements?: AdminAnnouncement[];
  adminNotifications?: UserNotificationItem[];
  reports: ModerationReport[];
  transactions: PaymentTransaction[];
  recentChat: ChatMessage[];
  matchHistory: MatchHistoryRecord[];
  persistence?: {
    backend: 'supabase' | 'local-json';
    supabase: {
      configured: boolean;
      syncing: boolean;
      pendingRetry: boolean;
      lastSyncAt: number | null;
      lastSyncError: string | null;
    };
  };
  analytics: {
    dailyActiveUsers: { day: string; dau: number; matches: number }[];
    platformShare: { web: number; android: number; desktop: number };
  };
}

interface InspectedUserDetails {
  user: UserProfile;
  isLiveOnline: boolean;
  ranking: PlayerRankingSummary;
  friendsCount: number;
  recentMatches: MatchHistoryRecord[];
  tournamentsEntered: { id: string; title: string; status: string; approvalStatus?: string }[];
}

function formatDuration(sec?: number): string {
  const s = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

export type AdminTab =
  | 'overview'
  | 'players'
  | 'admin_team'
  | 'announcements'
  | 'games'
  | 'connector'
  | 'rooms'
  | 'tournaments'
  | 'cms'
  | 'google_auth'
  | 'analytics'
  | 'leaderboards'
  | 'moderation'
  | 'payments';

interface Props {
  token: string | null;
  currentUser: UserProfile | null;
  activeTab?: AdminTab;
  onTabChange?: (tab: AdminTab) => void;
  liveStatsOverride?: { liveActiveUsers: number; liveConnectedUserIds: string[]; liveVisitors: number } | null;
  onUserUpdated: (user: UserProfile) => void;
  onGoogleAuthUpdated?: (status: GoogleAuthPublicStatus) => void;
  onPaymentConfigUpdated?: (config: PublicPaymentConfig) => void;
  onOpenProfile?: () => void;
  onRequireAuth: () => void;
  onToast: (msg: string) => void;
}

export const AdminDashboard: React.FC<Props> = ({
  token,
  currentUser,
  activeTab,
  onTabChange,
  liveStatsOverride,
  onUserUpdated,
  onGoogleAuthUpdated,
  onPaymentConfigUpdated,
  onOpenProfile,
  onRequireAuth,
  onToast,
}) => {
  const [internalTab, setInternalTab] = useState<AdminTab>('overview');
  const tab = activeTab ?? internalTab;
  const setTab = (next: AdminTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };
  const [claimStatus, setClaimStatus] = useState<{
    claimed: boolean;
    envConfigured: boolean;
    isAdmin: boolean;
  } | null>(null);
  const [passcode, setPasscode] = useState('');
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [playerSearch, setPlayerSearch] = useState('');
  const [playerFilter, setPlayerFilter] = useState<'all' | 'live' | 'active' | 'deactivated' | 'retained'>('all');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [inspectedUser, setInspectedUser] = useState<InspectedUserDetails | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [directNoticeTitle, setDirectNoticeTitle] = useState('');
  const [directNoticeMsg, setDirectNoticeMsg] = useState('');

  // Announcements Tab Form
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [annTargetType, setAnnTargetType] = useState<'global' | 'personal'>('global');
  const [annPriority, setAnnPriority] = useState<AnnouncementPriority>('important');
  const [annSelectedUsers, setAnnSelectedUsers] = useState<string[]>([]);
  const [annUserSearch, setAnnUserSearch] = useState('');

  // External Connector Form
  const [extTitle, setExtTitle] = useState('');
  const [extCategory, setExtCategory] = useState<GameDefinition['category']>('Arcade');
  const [extLaunchUrl, setExtLaunchUrl] = useState('');
  const [extMinPlayers, setExtMinPlayers] = useState(2);
  const [extMaxPlayers, setExtMaxPlayers] = useState(4);
  const [extTagline, setExtTagline] = useState('');

  // Tournament Form
  const [tourTitle, setTourTitle] = useState('');
  const [tourGameId, setTourGameId] = useState('tictactoe');
  const [tourMaxPlayers, setTourMaxPlayers] = useState(8);
  const [tourPrizeCoins, setTourPrizeCoins] = useState(1000);
  const [tourEntryType, setTourEntryType] = useState<'free' | 'premium'>('free');
  const [tourVisibility, setTourVisibility] = useState<'global' | 'private'>('global');
  const [tourEntryFeeUsdt, setTourEntryFeeUsdt] = useState('');
  const [tourTerms, setTourTerms] = useState(
    '1. All participants must compete fairly using a single Play Hive account. 2. Admin approval is required before bracket seeding. 3. Prizes are awarded upon championship completion.'
  );

  // CMS & SEO Forms
  const [newPageTitle, setNewPageTitle] = useState('');
  const [newPageSlug, setNewPageSlug] = useState('');
  const [selectedPageId, setSelectedPageId] = useState<string>('page_home');
  const [secHeading, setSecHeading] = useState('');
  const [secSubheading, setSecSubheading] = useState('');
  const [secBody, setSecBody] = useState('');
  const [secType, setSecType] = useState<CmsSection['type']>('features');
  const [seoForm, setSeoForm] = useState<SiteSeoSettings | null>(null);
  const [showClaimPasscode, setShowClaimPasscode] = useState(false);

  // Google Sign-Up & Login Integration Form
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [googleAllowSignup, setGoogleAllowSignup] = useState(true);
  const [googleClientId, setGoogleClientId] = useState('');
  const [googleClientSecret, setGoogleClientSecret] = useState('');
  const [showGoogleSecret, setShowGoogleSecret] = useState(false);
  const [googleFormInitialized, setGoogleFormInitialized] = useState(false);
  const [copiedCallback, setCopiedCallback] = useState(false);

  // Crypto & Payment Settings Form (USDT-Only Multi-Chain + Admin Treasury Wallet)
  const [paymentDraft, setPaymentDraft] = useState<PaymentSettings | null>(null);
  const [paymentDraftInitialized, setPaymentDraftInitialized] = useState(false);
  const [treasuryTopupAmt, setTreasuryTopupAmt] = useState('500');
  const [treasuryTopupPwd, setTreasuryTopupPwd] = useState('');
  const [showTopupPwd, setShowTopupPwd] = useState(false);
  const [sendPlayerIdentifier, setSendPlayerIdentifier] = useState('');
  const [sendPlayerAmt, setSendPlayerAmt] = useState('');
  const [sendPlayerNote, setSendPlayerNote] = useState('');
  const [sendPlayerPwd, setSendPlayerPwd] = useState('');
  const [showSendPlayerPwd, setShowSendPlayerPwd] = useState(false);
  const [adminWalletPwdCurrent, setAdminWalletPwdCurrent] = useState('');
  const [adminWalletPwdNew, setAdminWalletPwdNew] = useState('');
  const [adminWalletPwdConfirm, setAdminWalletPwdConfirm] = useState('');
  const [showAdminWalletPwd, setShowAdminWalletPwd] = useState(false);
  const [walletActionBusy, setWalletActionBusy] = useState(false);
  const [copiedAdminAddress, setCopiedAdminAddress] = useState(false);
  const [withdrawChain, setWithdrawChain] = useState<UsdtChainId>('TRC20');
  const [withdrawLabel, setWithdrawLabel] = useState('Binance');
  const [withdrawAddress, setWithdrawAddress] = useState('');
  const [withdrawAmt, setWithdrawAmt] = useState('');
  const [withdrawTxHash, setWithdrawTxHash] = useState('');
  const [withdrawNote, setWithdrawNote] = useState('');
  const [withdrawPwd, setWithdrawPwd] = useState('');
  const [showWithdrawPwd, setShowWithdrawPwd] = useState(false);

  // Admin Team Management State
  const [teamUserId, setTeamUserId] = useState('');
  const [teamEmail, setTeamEmail] = useState('');
  const [teamPhone, setTeamPhone] = useState('');
  const [teamLabel, setTeamLabel] = useState('');
  const [teamNeverLose, setTeamNeverLose] = useState(true);
  const [teamBusy, setTeamBusy] = useState(false);
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [editTeamUserId, setEditTeamUserId] = useState('');
  const [editTeamEmail, setEditTeamEmail] = useState('');
  const [editTeamPhone, setEditTeamPhone] = useState('');
  const [editTeamLabel, setEditTeamLabel] = useState('');
  const [editTeamNeverLose, setEditTeamNeverLose] = useState(true);

  const authHeaders: Record<string, string> = token
    ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
    : { 'Content-Type': 'application/json' };

  const loadClaimStatus = async () => {
    try {
      const res = await fetch('/api/admin/claim-status', { headers: authHeaders });
      const json = await res.json();
      setClaimStatus(json);
    } catch {
      // ignore
    }
  };

  const loadOverview = async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/admin/overview', { headers: authHeaders });
      if (res.ok) {
        const json: AdminOverviewData = await res.json();
        setData(json);
        setSeoForm(json.seo);
        if (json.googleAuth && !googleFormInitialized) {
          setGoogleEnabled(json.googleAuth.enabled);
          setGoogleAllowSignup(json.googleAuth.allowSignup);
          setGoogleClientId(json.googleAuth.clientId);
          setGoogleFormInitialized(true);
        }
        if (json.paymentSettings && !paymentDraftInitialized) {
          setPaymentDraft(json.paymentSettings);
          setWithdrawChain(json.paymentSettings.activeChain);
          setPaymentDraftInitialized(true);
        }
        if (json.cmsPages.length > 0 && !json.cmsPages.some((p) => p.id === selectedPageId)) {
          setSelectedPageId(json.cmsPages[0].id);
        }
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadClaimStatus();
  }, [token, currentUser?.role]);

  useEffect(() => {
    if (currentUser?.role === 'admin') {
      loadOverview();
      const iv = setInterval(loadOverview, 5000);
      return () => clearInterval(iv);
    }
  }, [currentUser?.role, token]);

  const openUserInspector = async (u: UserProfile) => {
    setSelectedUserId(u.id);
    setDirectNoticeTitle('');
    setDirectNoticeMsg('');
    const liveIds = liveStatsOverride?.liveConnectedUserIds || data?.liveConnectedUserIds || [];
    setInspectedUser({
      user: u,
      isLiveOnline: liveIds.includes(u.id) || u.onlineStatus !== 'offline',
      ranking: computePlayerRanking(u),
      friendsCount: 0,
      recentMatches: [],
      tournamentsEntered: [],
    });
    if (!token) return;
    setInspectLoading(true);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(u.id)}/details`, {
        headers: authHeaders,
      });
      if (res.ok) {
        const json: InspectedUserDetails = await res.json();
        setInspectedUser(json);
      }
    } catch {
      // keep summary
    } finally {
      setInspectLoading(false);
    }
  };

  if (!currentUser || !token) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
        <Lock className="w-10 h-10 text-amber-400 mx-auto" />
        <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
          Administrator Sign In Required
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Sign in to your Play Hive account first to access or claim platform administration.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer"
        >
          Sign In
        </button>
      </div>
    );
  }

  if (currentUser.role !== 'admin') {
    const handleClaim = async (e: React.FormEvent) => {
      e.preventDefault();
      const res = await fetch('/api/admin/claim', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ passcode }),
      });
      const json = await res.json();
      if (!res.ok) {
        onToast(json.error || 'Verification failed');
        return;
      }
      onUserUpdated(json.user);
      onToast(json.firstClaim ? 'Admin access claimed!' : 'Admin access unlocked');
      setPasscode('');
    };

    return (
      <div className="max-w-md mx-auto px-4 py-14">
        <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                {claimStatus?.claimed ? 'Verify Admin Passcode' : 'Claim First-Run Admin Access'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {claimStatus?.envConfigured
                  ? 'Enter the configured ADMIN_PASSCODE secret.'
                  : claimStatus?.claimed
                  ? 'Enter the claimed administrator passcode.'
                  : 'No admin has been claimed yet. Set a passcode (6+ chars) to claim admin control.'}
              </p>
            </div>
          </div>

          <form onSubmit={handleClaim} className="space-y-3">
            <div className="relative">
              <input
                type={showClaimPasscode ? 'text' : 'password'}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter admin passcode (min 6 characters)"
                required
                minLength={6}
                className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowClaimPasscode((v) => !v)}
                aria-label={showClaimPasscode ? 'Hide passcode' : 'Show passcode'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                {showClaimPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer"
            >
              {claimStatus?.claimed ? 'Unlock Admin Console' : 'Claim Admin Ownership'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const navItems: { id: AdminTab; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Overview', icon: <Activity className="w-4 h-4" /> },
    { id: 'players', label: 'Players', icon: <Users className="w-4 h-4" /> },
    { id: 'admin_team', label: 'Admin Team', icon: <ShieldCheck className="w-4 h-4" /> },
    { id: 'announcements', label: 'Announcements', icon: <Megaphone className="w-4 h-4" /> },
    { id: 'games', label: 'Games', icon: <Gamepad2 className="w-4 h-4" /> },
    { id: 'connector', label: 'External Connector', icon: <PlugZap className="w-4 h-4" /> },
    { id: 'rooms', label: 'Rooms', icon: <RefreshCw className="w-4 h-4" /> },
    { id: 'tournaments', label: 'Tournaments', icon: <Trophy className="w-4 h-4" /> },
    { id: 'cms', label: 'CMS & SEO', icon: <FileText className="w-4 h-4" /> },
    { id: 'google_auth', label: 'Google Auth', icon: <KeyRound className="w-4 h-4" /> },
    { id: 'analytics', label: 'Analytics', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'leaderboards', label: 'Leaderboards', icon: <Globe className="w-4 h-4" /> },
    { id: 'moderation', label: 'Moderation', icon: <ShieldAlert className="w-4 h-4" /> },
    { id: 'payments', label: 'Payments', icon: <CreditCard className="w-4 h-4" /> },
  ];

  const apiCall = async (url: string, method: string, body?: unknown, successMsg?: string) => {
    const res = await fetch(url, {
      method,
      headers: authHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    if (!res.ok) {
      onToast(json.error || 'Action failed');
      return null;
    }
    if (successMsg) onToast(successMsg);
    await loadOverview();
    return json;
  };

  const selectedPage = data?.cmsPages.find((p) => p.id === selectedPageId);
  const currentNav = navItems.find((n) => n.id === tab);
  const liveConnectedIds =
    liveStatsOverride?.liveConnectedUserIds ?? data?.liveConnectedUserIds ?? [];
  const liveActiveUsersCount =
    liveStatsOverride?.liveActiveUsers ?? data?.metrics.liveActiveUsers ?? data?.metrics.onlineUsers ?? 0;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 relative">
      {/* Admin Section Status Bar (Navigation lives in header 3-line menu) */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 px-4 py-3">
        <div className="flex items-center gap-3">
          <div>
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Admin Console
            </div>
            <div className="text-sm font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
              {currentNav?.icon}
              <span>{currentNav?.label}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-xs font-semibold text-emerald-500 dark:text-emerald-300">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>{liveActiveUsersCount} Live Active</span>
          </div>
          {onOpenProfile && (
            <button
              type="button"
              onClick={onOpenProfile}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium hover:border-amber-400 cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5 text-amber-400" /> My Profile
            </button>
          )}
          <button
            type="button"
            onClick={loadOverview}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-medium hover:border-amber-400 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* Full-Width Main Viewport */}
      <main className="min-w-0 space-y-6">
        {!data ? (
          <div className="p-8 rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-sm text-slate-400">
            Loading live platform telemetry...
          </div>
        ) : (
          <>
            {tab === 'overview' && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                    Real-Time Platform Overview
                  </h2>
                  {data.persistence && (
                    <div
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold ${
                        data.persistence.backend === 'supabase'
                          ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-400'
                          : 'bg-amber-500/15 border-amber-400/30 text-amber-400'
                      }`}
                    >
                      <Database className="w-3.5 h-3.5" />
                      <span>
                        {data.persistence.backend === 'supabase'
                          ? 'Supabase PostgreSQL Synced'
                          : 'Local JSON Storage'}
                      </span>
                      {data.persistence.supabase.lastSyncAt && (
                        <span className="font-mono text-[10px] opacity-80">
                          · {new Date(data.persistence.supabase.lastSyncAt).toLocaleTimeString()}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {data.persistence?.supabase?.lastSyncError && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
                    Supabase Sync Warning: {data.persistence.supabase.lastSyncError}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  {[
                    { label: 'Live Active Users', val: liveActiveUsersCount },
                    { label: 'Retained Players', val: `${data.metrics.retainedUsers} (${data.metrics.retentionRatePct}%)` },
                    { label: 'Active Accounts', val: data.metrics.activeAccounts },
                    { label: 'Deactivated / Restricted', val: data.metrics.deactivatedAccounts },
                    { label: 'Active Rooms', val: data.metrics.activeRooms },
                    { label: 'Live Match Sessions', val: data.metrics.activeSessions },
                    { label: 'Registered Users', val: data.metrics.totalUsers },
                    { label: 'Total Play Time', val: formatDuration(data.metrics.totalPlayTimeSec) },
                    { label: 'Total Matches', val: data.metrics.totalMatches },
                    { label: 'Hive Pro Members', val: data.metrics.premiumMembers },
                    { label: 'Open Reports', val: data.metrics.openReports },
                    { label: 'Revenue (USD)', val: `$${data.metrics.revenueUsd.toFixed(2)}` },
                  ].map((kpi) => (
                    <div
                      key={kpi.label}
                      className="p-4 rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10"
                    >
                      <div className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</div>
                      <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white">
                        {kpi.val}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'players' && (
              <div className="space-y-5">
                {/* Live Player Telemetry Summary Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div className="p-4 rounded-2xl bg-white dark:bg-[#0D1A38] border border-emerald-400/30">
                    <div className="flex items-center gap-1.5 text-xs text-emerald-500 dark:text-emerald-300 font-semibold">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      Live Active Count
                    </div>
                    <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white">
                      {liveActiveUsersCount}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10">
                    <div className="text-xs text-slate-500 dark:text-slate-400">Active Accounts</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-emerald-400">
                      {data.metrics.activeAccounts}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10">
                    <div className="text-xs text-slate-500 dark:text-slate-400">Deactivated / Restricted</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-rose-400">
                      {data.metrics.deactivatedAccounts}
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10">
                    <div className="text-xs text-slate-500 dark:text-slate-400">Retention Users</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-amber-400">
                      {data.metrics.retainedUsers}{' '}
                      <span className="text-xs font-normal text-slate-400">
                        ({data.metrics.retentionRatePct}%)
                      </span>
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10">
                    <div className="text-xs text-slate-500 dark:text-slate-400">Aggregate Play Time</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-sky-400">
                      {formatDuration(data.metrics.totalPlayTimeSec)}
                    </div>
                  </div>
                </div>

                {/* Full User Management & Details Table */}
                <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                        Full Player Directory ({data.users.length})
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Click any player row to inspect full profile details, country, play time, and retention history.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="search"
                        value={playerSearch}
                        onChange={(e) => setPlayerSearch(e.target.value)}
                        placeholder="Search name, email, or country..."
                        className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs"
                      />
                    </div>
                  </div>

                  {/* Quick Filters */}
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'all', label: 'All Users' },
                        { id: 'live', label: 'Live Online' },
                        { id: 'active', label: 'Active Status' },
                        { id: 'deactivated', label: 'Deactive / Restricted' },
                        { id: 'retained', label: 'Retained Users' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setPlayerFilter(f.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          playerFilter === f.id
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-slate-100 dark:bg-[#13244A] text-slate-500 dark:text-slate-300'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 dark:border-white/10 text-slate-400">
                        <tr>
                          <th className="py-2.5 pr-4">Player</th>
                          <th className="py-2.5 px-3">Country</th>
                          <th className="py-2.5 px-3">Real-Time State</th>
                          <th className="py-2.5 px-3">Account Status</th>
                          <th className="py-2.5 px-3">Play Time</th>
                          <th className="py-2.5 px-3">Retention</th>
                          <th className="py-2.5 px-3 text-right">XP / Matches</th>
                          <th className="py-2.5 pl-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-white/5">
                        {data.users
                          .filter((u) => {
                            const isLive = liveConnectedIds.includes(u.id) || u.onlineStatus !== 'offline';
                            if (playerFilter === 'live' && !isLive) return false;
                            if (playerFilter === 'active' && u.status !== 'active') return false;
                            if (playerFilter === 'deactivated' && u.status === 'active') return false;
                            if (playerFilter === 'retained' && !u.isRetained) return false;
                            if (!playerSearch) return true;
                            const q = playerSearch.toLowerCase();
                            return (
                              u.username.toLowerCase().includes(q) ||
                              (u.email || '').toLowerCase().includes(q) ||
                              (u.country || '').toLowerCase().includes(q) ||
                              u.id.toLowerCase().includes(q)
                            );
                          })
                          .map((u) => {
                            const isLive = liveConnectedIds.includes(u.id) || u.onlineStatus !== 'offline';
                            return (
                              <tr
                                key={u.id}
                                onClick={() => openUserInspector(u)}
                                className="hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer transition-colors"
                              >
                                <td className="py-3 pr-4">
                                  <div className="flex items-center gap-2.5">
                                    <div className="relative shrink-0">
                                      <AvatarBadge
                                        avatarId={u.avatarId}
                                        frameId={u.equippedFrame}
                                        username={u.username}
                                        size="sm"
                                      />
                                      <span
                                        className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-[#0D1A38] ${
                                          isLive ? 'bg-emerald-400' : 'bg-slate-400'
                                        }`}
                                      />
                                    </div>
                                    <div>
                                      <div className="font-semibold text-slate-900 dark:text-white">
                                        {u.username}{' '}
                                        {u.isGuest ? (
                                          <span className="text-[10px] text-slate-400">(Guest)</span>
                                        ) : null}
                                      </div>
                                      <div className="text-[11px] text-slate-400 truncate max-w-[160px]">
                                        {u.email || u.id}
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                                  {u.country || 'Global'}
                                </td>
                                <td className="py-3 px-3">
                                  {isLive ? (
                                    <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-500 dark:text-emerald-400">
                                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                      {u.onlineStatus === 'in_match'
                                        ? 'In Match'
                                        : u.onlineStatus === 'in_lobby'
                                        ? 'In Lobby'
                                        : 'Live Online'}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">Offline</span>
                                  )}
                                </td>
                                <td className="py-3 px-3">
                                  <span
                                    className={`font-semibold uppercase text-[11px] ${
                                      u.status === 'active'
                                        ? 'text-emerald-400'
                                        : u.status === 'deactivated'
                                        ? 'text-slate-400'
                                        : u.status === 'suspended'
                                        ? 'text-amber-400'
                                        : 'text-rose-400'
                                    }`}
                                  >
                                    {u.status === 'deactivated' ? 'Deactive' : u.status}
                                  </span>
                                </td>
                                <td className="py-3 px-3 font-mono text-sky-400">
                                  {formatDuration(u.totalPlayTimeSec)}
                                </td>
                                <td className="py-3 px-3">
                                  {u.isRetained ? (
                                    <span className="text-amber-400 font-semibold">
                                      Retained · {u.sessionCount || 1}s
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">
                                      New · {u.sessionCount || 1}s
                                    </span>
                                  )}
                                </td>
                                <td className="py-3 px-3 text-right font-mono">
                                  {u.xp} XP · {u.stats.matchesPlayed}M
                                </td>
                                <td
                                  className="py-3 pl-3 text-right space-x-1.5 whitespace-nowrap"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    onClick={() => openUserInspector(u)}
                                    className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-500 dark:text-amber-300 font-semibold cursor-pointer"
                                  >
                                    Details
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      apiCall(
                                        `/api/admin/users/${u.id}`,
                                        'PATCH',
                                        { status: u.status === 'active' ? 'deactivated' : 'active' },
                                        u.status === 'active' ? 'Player deactivated' : 'Player activated'
                                      )
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#13244A] hover:border-amber-400 border border-slate-200 dark:border-white/10 cursor-pointer"
                                  >
                                    {u.status === 'active' ? 'Deactivate' : 'Activate'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      apiCall(
                                        `/api/admin/users/${u.id}`,
                                        'PATCH',
                                        { status: 'banned' },
                                        'Player banned'
                                      )
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-400 cursor-pointer"
                                  >
                                    Ban
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {tab === 'announcements' && (
              <div className="space-y-6">
                <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-5">
                  <div>
                    <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <Megaphone className="w-5 h-5 text-amber-400" />
                      Announcement Settings (Global &amp; Personal)
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Broadcast platform-wide notices to every player or send targeted announcements to specific players. All announcements are delivered immediately as player notifications.
                    </p>
                  </div>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const res = await apiCall(
                        '/api/admin/announcements',
                        'POST',
                        {
                          title: annTitle,
                          message: annMessage,
                          targetType: annTargetType,
                          priority: annPriority,
                          targetUserIds: annTargetType === 'personal' ? annSelectedUsers : [],
                        },
                        annTargetType === 'global'
                          ? 'Global announcement sent to all players!'
                          : 'Personal announcement delivered!'
                      );
                      if (res) {
                        setAnnTitle('');
                        setAnnMessage('');
                        setAnnSelectedUsers([]);
                      }
                    }}
                    className="space-y-4 text-xs"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <span className="block font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                          Target Audience
                        </span>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setAnnTargetType('global')}
                            className={`py-2.5 rounded-xl font-semibold border cursor-pointer ${
                              annTargetType === 'global'
                                ? 'bg-amber-500 text-slate-950 border-amber-400'
                                : 'bg-slate-100 dark:bg-[#13244A] border-slate-200 dark:border-white/10 text-slate-400'
                            }`}
                          >
                            Global (All)
                          </button>
                          <button
                            type="button"
                            onClick={() => setAnnTargetType('personal')}
                            className={`py-2.5 rounded-xl font-semibold border cursor-pointer ${
                              annTargetType === 'personal'
                                ? 'bg-amber-500 text-slate-950 border-amber-400'
                                : 'bg-slate-100 dark:bg-[#13244A] border-slate-200 dark:border-white/10 text-slate-400'
                            }`}
                          >
                            Personal
                          </button>
                        </div>
                      </div>

                      <label className="font-semibold text-slate-500 dark:text-slate-400">
                        Priority Level
                        <select
                          value={annPriority}
                          onChange={(e) => setAnnPriority(e.target.value as AnnouncementPriority)}
                          className="mt-1.5 w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                        >
                          <option value="info">Info Notice</option>
                          <option value="important">Important Update</option>
                          <option value="alert">Urgent Alert</option>
                        </select>
                      </label>

                      <label className="font-semibold text-slate-500 dark:text-slate-400">
                        Announcement Title
                        <input
                          type="text"
                          required
                          value={annTitle}
                          onChange={(e) => setAnnTitle(e.target.value)}
                          placeholder="e.g. Weekend Ludo Cup Live!"
                          className="mt-1.5 w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                        />
                      </label>
                    </div>

                    {annTargetType === 'personal' && (
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            Select Recipient Player(s) ({annSelectedUsers.length} selected)
                          </span>
                          <input
                            type="search"
                            value={annUserSearch}
                            onChange={(e) => setAnnUserSearch(e.target.value)}
                            placeholder="Filter players..."
                            className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs"
                          />
                        </div>
                        <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                          {data.users
                            .filter((u) => {
                              if (!annUserSearch) return true;
                              const q = annUserSearch.toLowerCase();
                              return (
                                u.username.toLowerCase().includes(q) ||
                                (u.email || '').toLowerCase().includes(q)
                              );
                            })
                            .map((u) => {
                              const checked = annSelectedUsers.includes(u.id);
                              return (
                                <label
                                  key={u.id}
                                  className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer ${
                                    checked
                                      ? 'bg-amber-500/15 border-amber-400 text-slate-900 dark:text-white'
                                      : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      setAnnSelectedUsers((prev) =>
                                        e.target.checked
                                          ? [...prev, u.id]
                                          : prev.filter((id) => id !== u.id)
                                      );
                                    }}
                                  />
                                  <span className="truncate font-semibold">{u.username}</span>
                                  <span className="text-[10px] text-slate-400 ml-auto">
                                    {u.country || 'Global'}
                                  </span>
                                </label>
                              );
                            })}
                        </div>
                      </div>
                    )}

                    <label className="block font-semibold text-slate-500 dark:text-slate-400">
                      Notice Message
                      <textarea
                        required
                        rows={3}
                        value={annMessage}
                        onChange={(e) => setAnnMessage(e.target.value)}
                        placeholder="Write the announcement players will see in their notification feed..."
                        className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                      />
                    </label>

                    <button
                      type="submit"
                      className="min-h-[44px] px-6 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                      {annTargetType === 'global'
                        ? 'Send Global Announcement'
                        : 'Send Personal Announcement'}
                    </button>
                  </form>
                </div>

                {/* Sent Announcements History */}
                <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-4">
                  <h3 className="text-base font-display font-bold text-slate-900 dark:text-white">
                    Published Announcements ({data.announcements?.length || 0})
                  </h3>
                  {!data.announcements || data.announcements.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      No announcements published yet. Create a global or personal notice above.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {data.announcements.map((a) => (
                        <div
                          key={a.id}
                          className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 flex flex-wrap items-start justify-between gap-3 text-xs"
                        >
                          <div className="space-y-1 max-w-2xl">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`font-bold uppercase text-[10px] px-2 py-0.5 rounded ${
                                  a.targetType === 'global'
                                    ? 'bg-amber-500/20 text-amber-400'
                                    : 'bg-sky-500/20 text-sky-400'
                                }`}
                              >
                                {a.targetType === 'global'
                                  ? 'Global Broadcast'
                                  : `Personal: ${a.targetUsernames.join(', ')}`}
                              </span>
                              <span className="text-[11px] uppercase font-mono text-slate-400">
                                {a.priority}
                              </span>
                              <span className="text-[11px] text-slate-400">
                                {new Date(a.createdAt).toLocaleString()}
                              </span>
                            </div>
                            <div className="text-sm font-bold text-slate-900 dark:text-white">
                              {a.title}
                            </div>
                            <p className="text-slate-600 dark:text-slate-300">{a.message}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              apiCall(
                                `/api/admin/announcements/${a.id}`,
                                'DELETE',
                                undefined,
                                'Announcement removed'
                              )
                            }
                            className="p-2 rounded-lg text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                            title="Delete announcement"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

              {tab === 'games' && (
                <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-4">
                  <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                    Game Catalog Administration
                  </h2>
                  <div className="space-y-3">
                    {data.games.map((g) => (
                      <div
                        key={g.id}
                        className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-4"
                      >
                        <div>
                          <div className="text-sm font-bold text-slate-900 dark:text-white">
                            {g.title} · {g.sourceType === 'external' ? 'External Bridge' : 'Built-In 2D'}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {g.category} · {g.minPlayers}-{g.maxPlayers} Players · {g.stats.totalMatches} matches
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              apiCall(
                                `/api/admin/games/${g.id}`,
                                'PATCH',
                                { published: !g.published },
                                g.published ? 'Game disabled' : 'Game published'
                              )
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                              g.published
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-slate-200 dark:bg-white/10 text-slate-400'
                            }`}
                          >
                            {g.published ? 'Published' : 'Disabled'}
                          </button>
                          {g.sourceType === 'external' && (
                            <button
                              type="button"
                              onClick={() =>
                                apiCall(`/api/admin/games/${g.id}`, 'DELETE', undefined, 'Game removed')
                              }
                              className="p-2 rounded-lg text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {tab === 'connector' && (
                <div className="space-y-6">
                  <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-4">
                    <div>
                      <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                        External Game Connector
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        Connect any external game built in another repository or domain directly into Play Hive’s Room Manager, Matchmaking, and Leaderboards with zero codebase changes.
                      </p>
                    </div>

                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const res = await apiCall(
                          '/api/admin/games',
                          'POST',
                          {
                            title: extTitle,
                            category: extCategory,
                            tagline: extTagline || 'Connected External Multiplayer Game',
                            launchUrl: extLaunchUrl,
                            minPlayers: extMinPlayers,
                            maxPlayers: extMaxPlayers,
                            sourceType: 'external',
                            published: true,
                          },
                          'External game connected & published to catalog!'
                        );
                        if (res) {
                          setExtTitle('');
                          setExtLaunchUrl('');
                          setExtTagline('');
                        }
                      }}
                      className="grid grid-cols-1 sm:grid-cols-2 gap-4"
                    >
                      <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Game Title
                        <input
                          type="text"
                          required
                          value={extTitle}
                          onChange={(e) => setExtTitle(e.target.value)}
                          placeholder="e.g. Cyber Chess Pro"
                          className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                        />
                      </label>
                      <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        External Game Launch URL (HTTPS)
                        <input
                          type="url"
                          required
                          value={extLaunchUrl}
                          onChange={(e) => setExtLaunchUrl(e.target.value)}
                          placeholder="https://my-other-game.vercel.app/play"
                          className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                        />
                      </label>
                      <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Category
                        <select
                          value={extCategory}
                          onChange={(e) => setExtCategory(e.target.value as GameDefinition['category'])}
                          className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                        >
                          <option value="Arcade">Arcade</option>
                          <option value="Strategy">Strategy</option>
                          <option value="Board">Board</option>
                          <option value="Action">Action</option>
                          <option value="Puzzle">Puzzle</option>
                        </select>
                      </label>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          Min Players
                          <input
                            type="number"
                            min={1}
                            max={8}
                            value={extMinPlayers}
                            onChange={(e) => setExtMinPlayers(Number(e.target.value))}
                            className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                          />
                        </label>
                        <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          Max Players
                          <input
                            type="number"
                            min={2}
                            max={8}
                            value={extMaxPlayers}
                            onChange={(e) => setExtMaxPlayers(Number(e.target.value))}
                            className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                          />
                        </label>
                      </div>
                      <label className="sm:col-span-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Short Tagline
                        <input
                          type="text"
                          value={extTagline}
                          onChange={(e) => setExtTagline(e.target.value)}
                          placeholder="Cross-project real-time duel"
                          className="mt-1 w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                        />
                      </label>
                      <div className="sm:col-span-2">
                        <button
                          type="submit"
                          className="min-h-[44px] px-6 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm inline-flex items-center gap-2 cursor-pointer"
                        >
                          <Plus className="w-4 h-4" /> Connect External Game
                        </button>
                      </div>
                    </form>
                  </div>

                  {/* Connected External Games & Webhook Secret */}
                  <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-3">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Webhook Score Submission Protocol
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      External games receive <code className="font-mono text-amber-400">?playhive_room=...&playhive_user=...</code> query parameters and post results to <code className="font-mono text-amber-400">POST /api/connector/score</code> with header <code className="font-mono text-amber-400">x-playhive-secret</code>.
                    </p>
                    {data.games
                      .filter((g) => g.sourceType === 'external')
                      .map((g) => (
                        <div
                          key={g.id}
                          className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-white/10 text-xs space-y-1"
                        >
                          <div className="font-bold text-slate-900 dark:text-white">{g.title}</div>
                          <div className="text-slate-400">URL: {g.externalConfig?.launchUrl}</div>
                          <div className="font-mono text-amber-400">
                            Webhook Secret: {g.externalConfig?.webhookSecret}
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {tab === 'rooms' && (
                <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-4">
                  <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                    Active Rooms ({data.rooms.length})
                  </h2>
                  {data.rooms.length === 0 ? (
                    <p className="text-sm text-slate-400">No rooms currently active.</p>
                  ) : (
                    <div className="space-y-3">
                      {data.rooms.map((r) => (
                        <div
                          key={r.id}
                          className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-white/10 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="text-xs space-y-1">
                            <div className="text-sm font-bold text-slate-900 dark:text-white">
                              {r.gameTitle} · Code {r.code}
                            </div>
                            <div className="text-slate-400">
                              {r.lifecycle} · {r.participants.length}/{r.maxPlayers} players ·{' '}
                              {r.spectators.length} spectators
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              apiCall(`/api/admin/rooms/${r.id}/close`, 'POST', undefined, 'Room closed')
                            }
                            className="px-3 py-1.5 rounded-lg bg-rose-500/15 text-rose-400 text-xs font-semibold cursor-pointer"
                          >
                            Close Room
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === 'tournaments' && (
                <div className="space-y-6">
                  <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                          Create Global or Private Tournament
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Ludo tournaments automatically use 4-player pods (1 winner advances per match) supporting up to 100,000 players.
                        </p>
                      </div>
                      <div className="text-xs font-mono text-amber-400">
                        {(() => {
                          const podSize = tourGameId === 'ludo' ? 4 : 2;
                          const clamped = Math.max(4, Math.min(100000, tourMaxPlayers || 16));
                          const rounds = Math.ceil(Math.log(clamped) / Math.log(podSize));
                          const r1Pods = Math.ceil(clamped / podSize);
                          return `${podSize}P Pods · ${r1Pods.toLocaleString()} R1 Pods · ${rounds} Rounds`;
                        })()}
                      </div>
                    </div>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const res = await apiCall(
                          '/api/admin/tournaments',
                          'POST',
                          {
                            title: tourTitle,
                            gameId: tourGameId,
                            maxParticipants: tourMaxPlayers,
                            playersPerMatch: tourGameId === 'ludo' ? 4 : 2,
                            prizeCoins: tourPrizeCoins,
                            prizeXp: tourPrizeCoins,
                            entryType: tourEntryType,
                            visibility: tourVisibility,
                            entryFeeUsdt: tourEntryFeeUsdt.trim() ? Number(tourEntryFeeUsdt) : 0,
                            termsAndConditions: tourTerms,
                          },
                          'Tournament created'
                        );
                        if (res) {
                          setTourTitle('');
                          setTourEntryFeeUsdt('');
                        }
                      }}
                      className="grid grid-cols-1 sm:grid-cols-3 gap-3"
                    >
                      <input
                        type="text"
                        required
                        value={tourTitle}
                        onChange={(e) => setTourTitle(e.target.value)}
                        placeholder="Tournament Title"
                        className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-sm"
                      />
                      <select
                        value={tourGameId}
                        onChange={(e) => setTourGameId(e.target.value)}
                        className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-sm"
                      >
                        {data.games.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.title} ({g.id === 'ludo' ? '4P Pods · 1 Winner' : '2P Match'})
                          </option>
                        ))}
                      </select>
                      <select
                        value={tourEntryType}
                        onChange={(e) => setTourEntryType(e.target.value as 'free' | 'premium')}
                        className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-sm"
                      >
                        <option value="free">Open Entry (Free)</option>
                        <option value="premium">Hive Pro Only</option>
                      </select>
                      <select
                        value={tourVisibility}
                        onChange={(e) => setTourVisibility(e.target.value as 'global' | 'private')}
                        className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-sm"
                      >
                        <option value="global">Global Watch (View-Only Visitors)</option>
                        <option value="private">Private (Code / Invite Only)</option>
                      </select>
                      <input
                        type="number"
                        min={4}
                        max={100000}
                        value={tourMaxPlayers}
                        onChange={(e) => setTourMaxPlayers(Math.max(4, Math.min(100000, Number(e.target.value) || 4)))}
                        placeholder="Max Players (up to 100,000)"
                        className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-sm font-mono"
                      />
                      <input
                        type="number"
                        min={100}
                        step={100}
                        value={tourPrizeCoins}
                        onChange={(e) => setTourPrizeCoins(Number(e.target.value))}
                        placeholder="Prize Coins"
                        className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-sm font-mono"
                      />
                      <input
                        type="number"
                        min={0}
                        step="0.5"
                        value={tourEntryFeeUsdt}
                        onChange={(e) => setTourEntryFeeUsdt(e.target.value)}
                        placeholder="USDT Entry Fee (0 or 0.50+)"
                        className="sm:col-span-3 px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-sm font-mono"
                      />
                      <div className="sm:col-span-3 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="text-slate-400 mr-1">Capacity Presets:</span>
                        {[16, 64, 256, 1024, 16384, 100000].map((cap) => (
                          <button
                            key={cap}
                            type="button"
                            onClick={() => setTourMaxPlayers(cap)}
                            className={`px-2.5 py-1 rounded-lg border font-mono cursor-pointer ${
                              tourMaxPlayers === cap
                                ? 'bg-amber-500 text-slate-950 border-amber-400 font-bold'
                                : 'bg-slate-100 dark:bg-[#13244A] border-white/10 text-slate-300'
                            }`}
                          >
                            {cap.toLocaleString()}
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={2}
                        value={tourTerms}
                        onChange={(e) => setTourTerms(e.target.value)}
                        placeholder="Tournament Registration Terms & Conditions"
                        className="sm:col-span-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-xs"
                      />
                      <button
                        type="submit"
                        className="min-h-[40px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer"
                      >
                        Create Tournament
                      </button>
                    </form>
                  </div>

                  <div className="space-y-4">
                    {data.tournaments.map((t) => {
                      const pendingRegs = t.participants.filter((p) => p.approvalStatus === 'pending');
                      const approvedRegs = t.participants.filter((p) => p.approvalStatus === 'approved');
                      const approvedCount = t.approvedCount ?? approvedRegs.length;
                      const pendingCount = t.pendingCount ?? pendingRegs.length;
                      const podSize = t.playersPerMatch || (t.gameId === 'ludo' ? 4 : 2);
                      const visibleQueue = t.participants.slice(0, 25);

                      return (
                        <div
                          key={t.id}
                          className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <div className="text-base font-bold text-slate-900 dark:text-white">
                                {t.title} ({t.status})
                              </div>
                              <div className="text-xs text-slate-400">
                                {t.gameTitle} ({podSize}P Pods · 1 Winner) · {approvedCount.toLocaleString()}/
                                {t.maxParticipants.toLocaleString()} approved · {pendingCount.toLocaleString()} pending · Round{' '}
                                {t.currentRound || 1}/{t.totalRounds || 1} ·{' '}
                                {t.entryFeeUsdt && t.entryFeeUsdt > 0
                                  ? `${t.entryFeeUsdt.toFixed(2)} USDT Entry (Pool: ${(t.escrowPoolUsdt || 0).toFixed(2)} USDT) · `
                                  : ''}
                                <span className={t.visibility === 'private' ? 'text-sky-400 font-semibold' : 'text-amber-400 font-semibold'}>
                                  {t.visibility === 'private'
                                    ? `Private (Code: ${t.privateCode || 'N/A'})`
                                    : 'Global (Visitor View-Only)'}
                                </span>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  apiCall(
                                    `/api/admin/tournaments/${t.id}`,
                                    'PATCH',
                                    { visibility: t.visibility === 'global' ? 'private' : 'global' },
                                    t.visibility === 'global'
                                      ? 'Switched to Private Tournament'
                                      : 'Published Globally (Visitor View-Only)'
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#13244A] border border-white/10 text-xs font-semibold text-slate-200 hover:border-amber-400 cursor-pointer"
                              >
                                {t.visibility === 'global' ? 'Make Private' : 'Publish Globally'}
                              </button>
                              {pendingCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    apiCall(
                                      `/api/admin/tournaments/${t.id}/approve-all`,
                                      'POST',
                                      undefined,
                                      'All pending registrations approved!'
                                    )
                                  }
                                  className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 text-xs font-semibold cursor-pointer"
                                >
                                  Approve All ({pendingCount.toLocaleString()})
                                </button>
                              )}
                              {t.status === 'REGISTRATION' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    apiCall(
                                      `/api/admin/tournaments/${t.id}/start`,
                                      'POST',
                                      undefined,
                                      'Bracket started!'
                                    )
                                  }
                                  className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold cursor-pointer"
                                >
                                  Generate Bracket &amp; Start
                                </button>
                              )}
                              {t.status === 'IN_PROGRESS' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      apiCall(
                                        `/api/admin/tournaments/${t.id}/launch-round`,
                                        'POST',
                                        { round: t.currentRound || 1, limit: 20 },
                                        'Launched active round pod rooms!'
                                      )
                                    }
                                    className="px-3 py-1.5 rounded-lg bg-sky-500/20 text-sky-300 border border-sky-400/30 text-xs font-semibold cursor-pointer"
                                  >
                                    Launch Round Pods (20)
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      apiCall(
                                        `/api/admin/tournaments/${t.id}/auto-advance-round`,
                                        'POST',
                                        undefined,
                                        'Current round pods resolved & next round seeded!'
                                      )
                                    }
                                    className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold cursor-pointer"
                                  >
                                    Advance Current Round
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  apiCall(
                                    `/api/admin/tournaments/${t.id}`,
                                    'DELETE',
                                    undefined,
                                    'Tournament deleted'
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg bg-rose-500/15 text-rose-400 text-xs font-semibold cursor-pointer"
                              >
                                Delete
                              </button>
                            </div>
                          </div>

                          {/* Registration Approval Queue (Capped preview for 100K scalability) */}
                          {t.participants.length > 0 && (
                            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-white/10">
                              <div className="flex items-center justify-between text-xs font-semibold text-slate-400">
                                <span>
                                  Player Registrations (T&amp;C Accepted · Showing {visibleQueue.length} of{' '}
                                  {(t.participantCount ?? t.participants.length).toLocaleString()})
                                </span>
                              </div>
                              <div className="space-y-1.5">
                                {visibleQueue.map((p) => (
                                  <div
                                    key={p.userId}
                                    className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#13244A] text-xs"
                                  >
                                    <div className="flex items-center gap-2">
                                      <span className="font-semibold text-slate-900 dark:text-white">
                                        {p.username}
                                      </span>
                                      <span
                                        className={
                                          p.approvalStatus === 'approved'
                                            ? 'text-emerald-400'
                                            : p.approvalStatus === 'rejected'
                                            ? 'text-rose-400'
                                            : 'text-amber-400'
                                        }
                                      >
                                        ({p.approvalStatus})
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                      {p.approvalStatus !== 'approved' && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            apiCall(
                                              `/api/admin/tournaments/${t.id}/registrations`,
                                              'POST',
                                              { userId: p.userId, decision: 'approved' },
                                              `${p.username} approved`
                                            )
                                          }
                                          className="px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-300 font-semibold cursor-pointer"
                                        >
                                          Approve
                                        </button>
                                      )}
                                      {p.approvalStatus !== 'rejected' && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            apiCall(
                                              `/api/admin/tournaments/${t.id}/registrations`,
                                              'POST',
                                              { userId: p.userId, decision: 'rejected' },
                                              `${p.username} rejected`
                                            )
                                          }
                                          className="px-2.5 py-1 rounded bg-rose-500/15 text-rose-400 font-semibold cursor-pointer"
                                        >
                                          Reject
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          <TournamentBracketTree
                            tournament={t}
                            currentUserId={currentUser?.id}
                            isAdmin
                            token={token}
                            privateCode={t.privateCode}
                            onLaunchMatch={(matchId) =>
                              apiCall(
                                `/api/admin/tournaments/${t.id}/launch-match`,
                                'POST',
                                { matchId },
                                'Live tournament match room launched!'
                              )
                            }
                            onResolveWinner={(matchId, winnerId) => {
                              const winnerName =
                                t.participants.find((p) => p.userId === winnerId)?.username ||
                                'Winner';
                              apiCall(
                                `/api/admin/tournaments/${t.id}/resolve-match`,
                                'POST',
                                { matchId, winnerId },
                                `${winnerName} advanced in bracket`
                              );
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {tab === 'cms' && (
                <div className="space-y-6">
                  {/* Pages & Sections CRUD */}
                  <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-5">
                    <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                      CMS Pages & Sections Manager
                    </h2>

                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const res = await apiCall(
                          '/api/admin/cms/pages',
                          'POST',
                          { title: newPageTitle, slug: newPageSlug },
                          'CMS Page created'
                        );
                        if (res?.page) {
                          setSelectedPageId(res.page.id);
                          setNewPageTitle('');
                          setNewPageSlug('');
                        }
                      }}
                      className="flex flex-wrap gap-2"
                    >
                      <input
                        type="text"
                        required
                        value={newPageTitle}
                        onChange={(e) => setNewPageTitle(e.target.value)}
                        placeholder="New Page Title"
                        className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-xs"
                      />
                      <input
                        type="text"
                        value={newPageSlug}
                        onChange={(e) => setNewPageSlug(e.target.value)}
                        placeholder="slug (optional)"
                        className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-xs"
                      />
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-semibold text-xs cursor-pointer"
                      >
                        Add Page
                      </button>
                    </form>

                    <div className="flex flex-wrap gap-2">
                      {data.cmsPages.map((p) => (
                        <div key={p.id} className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedPageId(p.id)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                              selectedPageId === p.id
                                ? 'bg-amber-500 text-slate-950'
                                : 'bg-slate-100 dark:bg-[#13244A] text-slate-300'
                            }`}
                          >
                            {p.title} (/{p.slug})
                          </button>
                          {p.slug !== 'home' && (
                            <button
                              type="button"
                              onClick={() =>
                                apiCall(`/api/admin/cms/pages/${p.id}`, 'DELETE', undefined, 'Page deleted')
                              }
                              className="p-1.5 text-rose-400 cursor-pointer"
                              title="Delete page"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    {selectedPage && (
                      <div className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-4">
                        <div className="text-sm font-bold text-slate-900 dark:text-white">
                          Sections in "{selectedPage.title}" ({selectedPage.sections.length})
                        </div>

                        <div className="space-y-2">
                          {selectedPage.sections.map((sec) => (
                            <div
                              key={sec.id}
                              className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-white/10 flex items-start justify-between gap-3"
                            >
                              <div className="text-xs space-y-1">
                                <div className="font-bold text-slate-900 dark:text-white">
                                  [{sec.type}] {sec.heading}
                                </div>
                                <div className="text-slate-400">{sec.subheading}</div>
                                <div className="text-slate-300">{sec.body}</div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const updated = selectedPage.sections.map((s) =>
                                      s.id === sec.id ? { ...s, visible: !s.visible } : s
                                    );
                                    apiCall(
                                      `/api/admin/cms/pages/${selectedPage.id}`,
                                      'PATCH',
                                      { sections: updated },
                                      'Section visibility toggled'
                                    );
                                  }}
                                  className="px-2.5 py-1 rounded bg-white/10 text-xs cursor-pointer"
                                >
                                  {sec.visible ? 'Visible' : 'Hidden'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const updated = selectedPage.sections.filter((s) => s.id !== sec.id);
                                    apiCall(
                                      `/api/admin/cms/pages/${selectedPage.id}`,
                                      'PATCH',
                                      { sections: updated },
                                      'Section deleted'
                                    );
                                  }}
                                  className="p-1.5 text-rose-400 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Add Section to Selected Page */}
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            const newSec: CmsSection = {
                              id: `sec_${Date.now()}`,
                              type: secType,
                              heading: secHeading,
                              subheading: secSubheading,
                              body: secBody,
                              order: selectedPage.sections.length + 1,
                              visible: true,
                            };
                            const ok = await apiCall(
                              `/api/admin/cms/pages/${selectedPage.id}`,
                              'PATCH',
                              { sections: [...selectedPage.sections, newSec] },
                              'Section added to page'
                            );
                            if (ok) {
                              setSecHeading('');
                              setSecSubheading('');
                              setSecBody('');
                            }
                          }}
                          className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2"
                        >
                          <select
                            value={secType}
                            onChange={(e) => setSecType(e.target.value as CmsSection['type'])}
                            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-xs"
                          >
                            <option value="hero">Hero Banner</option>
                            <option value="features">Feature Block</option>
                            <option value="announcement">Announcement</option>
                            <option value="faq">FAQ Entry</option>
                            <option value="custom">Custom Section</option>
                          </select>
                          <input
                            type="text"
                            required
                            value={secHeading}
                            onChange={(e) => setSecHeading(e.target.value)}
                            placeholder="Section Heading"
                            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-xs"
                          />
                          <input
                            type="text"
                            value={secSubheading}
                            onChange={(e) => setSecSubheading(e.target.value)}
                            placeholder="Subheading"
                            className="sm:col-span-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-xs"
                          />
                          <textarea
                            required
                            rows={2}
                            value={secBody}
                            onChange={(e) => setSecBody(e.target.value)}
                            placeholder="Section content body..."
                            className="sm:col-span-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-xs"
                          />
                          <button
                            type="submit"
                            className="sm:col-span-2 min-h-[40px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs cursor-pointer"
                          >
                            Add Section to {selectedPage.title}
                          </button>
                        </form>
                      </div>
                    )}
                  </div>

                  {/* SEO, Verification & Site Settings */}
                  {seoForm && (
                    <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-4">
                      <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                        SEO, Search Console, Domain Verification & Meta Pixel
                      </h2>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          apiCall('/api/admin/seo', 'PUT', seoForm, 'SEO & Site Settings saved');
                        }}
                        className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs"
                      >
                        <label className="font-semibold text-slate-400">
                          Site Name
                          <input
                            type="text"
                            value={seoForm.siteName}
                            onChange={(e) => setSeoForm({ ...seoForm, siteName: e.target.value })}
                            className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-sm text-slate-900 dark:text-white"
                          />
                        </label>
                        <label className="font-semibold text-slate-400">
                          Canonical Domain URL
                          <input
                            type="text"
                            value={seoForm.canonicalUrl}
                            onChange={(e) => setSeoForm({ ...seoForm, canonicalUrl: e.target.value })}
                            className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-sm text-slate-900 dark:text-white"
                          />
                        </label>
                        <label className="sm:col-span-2 font-semibold text-slate-400">
                          Global Meta Title
                          <input
                            type="text"
                            value={seoForm.metaTitle}
                            onChange={(e) => setSeoForm({ ...seoForm, metaTitle: e.target.value })}
                            className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-sm text-slate-900 dark:text-white"
                          />
                        </label>
                        <label className="sm:col-span-2 font-semibold text-slate-400">
                          Global Meta Description
                          <textarea
                            rows={2}
                            value={seoForm.metaDescription}
                            onChange={(e) => setSeoForm({ ...seoForm, metaDescription: e.target.value })}
                            className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-sm text-slate-900 dark:text-white"
                          />
                        </label>
                        <label className="font-semibold text-slate-400">
                          Google Search Console Verification Code
                          <input
                            type="text"
                            value={seoForm.googleSearchConsoleCode}
                            onChange={(e) =>
                              setSeoForm({ ...seoForm, googleSearchConsoleCode: e.target.value })
                            }
                            placeholder="google-site-verification content token"
                            className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-sm text-slate-900 dark:text-white font-mono"
                          />
                        </label>
                        <label className="font-semibold text-slate-400">
                          Facebook / Meta Domain Verification
                          <input
                            type="text"
                            value={seoForm.domainVerificationMeta}
                            onChange={(e) =>
                              setSeoForm({ ...seoForm, domainVerificationMeta: e.target.value })
                            }
                            placeholder="facebook-domain-verification token"
                            className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-sm text-slate-900 dark:text-white font-mono"
                          />
                        </label>
                        <label className="font-semibold text-slate-400">
                          Meta Pixel ID
                          <input
                            type="text"
                            value={seoForm.metaPixelId}
                            onChange={(e) => setSeoForm({ ...seoForm, metaPixelId: e.target.value })}
                            placeholder="e.g. 123456789012345"
                            className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-sm text-slate-900 dark:text-white font-mono"
                          />
                        </label>
                        <label className="font-semibold text-slate-400">
                          Google Analytics 4 Measurement ID
                          <input
                            type="text"
                            value={seoForm.googleAnalyticsId}
                            onChange={(e) =>
                              setSeoForm({ ...seoForm, googleAnalyticsId: e.target.value })
                            }
                            placeholder="e.g. G-XXXXXXXXXX"
                            className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-white/10 text-sm text-slate-900 dark:text-white font-mono"
                          />
                        </label>

                        <div className="sm:col-span-2 flex flex-wrap gap-6 pt-2">
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={seoForm.allowRegistration}
                              onChange={(e) =>
                                setSeoForm({ ...seoForm, allowRegistration: e.target.checked })
                              }
                            />
                            Allow New Registrations
                          </label>
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={seoForm.allowGuestPlay}
                              onChange={(e) =>
                                setSeoForm({ ...seoForm, allowGuestPlay: e.target.checked })
                              }
                            />
                            Allow Guest Quick-Play
                          </label>
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={seoForm.maintenanceMode}
                              onChange={(e) =>
                                setSeoForm({ ...seoForm, maintenanceMode: e.target.checked })
                              }
                            />
                            Maintenance Mode
                          </label>
                        </div>

                        <div className="sm:col-span-2">
                          <button
                            type="submit"
                            className="min-h-[44px] px-6 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer"
                          >
                            Save SEO & Site Settings
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </div>
              )}

              {tab === 'google_auth' && (
                <div className="space-y-6">
                  <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                          Google Sign-Up &amp; Login Integration
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          Connect Google OAuth 2.0 credentials so players can sign up and sign in with their Google accounts.
                        </p>
                      </div>
                      <span
                        className={`px-3 py-1 rounded-lg text-xs font-bold ${
                          data.googleAuth?.enabled && data.googleAuth?.hasClientSecret && data.googleAuth?.clientId
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : 'bg-amber-500/15 text-amber-400'
                        }`}
                      >
                        {data.googleAuth?.enabled && data.googleAuth?.hasClientSecret && data.googleAuth?.clientId
                          ? 'Active & Ready'
                          : 'Not Enabled'}
                      </span>
                    </div>

                    {/* Redirect URI Setup Helper */}
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 space-y-2.5">
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        Authorized Redirect URIs (Add to Google Cloud Console → OAuth 2.0 Client)
                      </div>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 px-3 py-2 rounded-lg bg-white dark:bg-[#071127] border border-slate-200 dark:border-white/10 font-mono text-xs text-amber-500 overflow-x-auto">
                          {typeof window !== 'undefined'
                            ? `${window.location.origin}/api/auth/google/callback`
                            : '/api/auth/google/callback'}
                        </code>
                        <button
                          type="button"
                          onClick={() => {
                            const uri = `${window.location.origin}/api/auth/google/callback`;
                            navigator.clipboard?.writeText(uri).catch(() => {});
                            setCopiedCallback(true);
                            onToast('Callback URL copied!');
                            setTimeout(() => setCopiedCallback(false), 2000);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs shrink-0 cursor-pointer"
                        >
                          {copiedCallback ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedCallback ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      {typeof window !== 'undefined' &&
                        window.location.origin !== 'https://playhive-seven.vercel.app' && (
                          <div className="flex items-center gap-2">
                            <code className="flex-1 px-3 py-1.5 rounded-lg bg-white dark:bg-[#071127] border border-slate-200 dark:border-white/10 font-mono text-[11px] text-emerald-400 overflow-x-auto">
                              https://playhive-seven.vercel.app/api/auth/google/callback
                            </code>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard
                                  ?.writeText('https://playhive-seven.vercel.app/api/auth/google/callback')
                                  .catch(() => {});
                                onToast('Production callback URL copied!');
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 font-semibold text-[11px] shrink-0 cursor-pointer"
                            >
                              Copy Prod
                            </button>
                          </div>
                        )}
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Create Web application OAuth credentials in Google Cloud Console, paste these callback URLs under Authorized redirect URIs, then enter your Client ID and Client Secret below. Mobile browsers and installed PWAs automatically use full-page redirect login without popups.
                      </p>
                    </div>

                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const res = await apiCall(
                          '/api/admin/google-auth',
                          'PUT',
                          {
                            enabled: googleEnabled,
                            allowSignup: googleAllowSignup,
                            clientId: googleClientId.trim(),
                            clientSecret: googleClientSecret.trim() || undefined,
                          },
                          'Google OAuth integration settings saved!'
                        );
                        if (res?.publicStatus && onGoogleAuthUpdated) {
                          onGoogleAuthUpdated(res.publicStatus);
                        }
                        if (res) {
                          setGoogleClientSecret('');
                        }
                      }}
                      className="space-y-4 text-xs"
                    >
                      <div className="flex flex-wrap gap-6">
                        <label className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={googleEnabled}
                            onChange={(e) => setGoogleEnabled(e.target.checked)}
                          />
                          Enable Google Sign-Up &amp; Login
                        </label>
                        <label className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={googleAllowSignup}
                            onChange={(e) => setGoogleAllowSignup(e.target.checked)}
                          />
                          Allow New Player Auto Sign-Up via Google
                        </label>
                      </div>

                      <div className="grid grid-cols-1 gap-4">
                        <label className="font-semibold text-slate-500 dark:text-slate-400">
                          Google OAuth Client ID
                          <input
                            type="text"
                            value={googleClientId}
                            onChange={(e) => setGoogleClientId(e.target.value)}
                            placeholder="1234567890-xxxxxxxx.apps.googleusercontent.com"
                            className="mt-1 w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white font-mono"
                          />
                        </label>

                        <label className="font-semibold text-slate-500 dark:text-slate-400">
                          Google OAuth Client Secret{' '}
                          {data.googleAuth?.hasClientSecret && (
                            <span className="text-emerald-400 font-normal ml-1">
                              (Saved on server: {data.googleAuth.maskedClientSecret})
                            </span>
                          )}
                          <div className="relative mt-1">
                            <input
                              type={showGoogleSecret ? 'text' : 'password'}
                              value={googleClientSecret}
                              onChange={(e) => setGoogleClientSecret(e.target.value)}
                              placeholder={
                                data.googleAuth?.hasClientSecret
                                  ? 'Leave blank to keep existing Client Secret'
                                  : 'Enter Google OAuth Client Secret'
                              }
                              className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => setShowGoogleSecret((v) => !v)}
                              aria-label={showGoogleSecret ? 'Hide client secret' : 'Show client secret'}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                            >
                              {showGoogleSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <button
                          type="submit"
                          className="min-h-[44px] px-6 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer"
                        >
                          Save Google Auth Settings
                        </button>
                        {data.googleAuth?.hasClientSecret && !data.googleAuth.envOverride && (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await apiCall(
                                '/api/admin/google-auth',
                                'PUT',
                                {
                                  enabled: false,
                                  allowSignup: googleAllowSignup,
                                  clientId: '',
                                  clearSecret: true,
                                },
                                'Google OAuth credentials cleared'
                              );
                              if (res) {
                                setGoogleEnabled(false);
                                setGoogleClientId('');
                                setGoogleClientSecret('');
                                if (res.publicStatus && onGoogleAuthUpdated) {
                                  onGoogleAuthUpdated(res.publicStatus);
                                }
                              }
                            }}
                            className="min-h-[44px] px-4 rounded-xl bg-rose-500/15 text-rose-400 font-semibold text-xs cursor-pointer"
                          >
                            Disconnect &amp; Clear Credentials
                          </button>
                        )}
                      </div>
                    </form>
                  </div>
                </div>
              )}

              {tab === 'analytics' && (
                <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-6">
                  <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                    Daily Active Users & Retention Analytics
                  </h2>
                  <div className="grid grid-cols-7 gap-3 items-end h-48 pt-4">
                    {data.analytics.dailyActiveUsers.map((d) => {
                      const heightPct = Math.min(100, Math.round((d.dau / 750) * 100));
                      return (
                        <div key={d.day} className="flex flex-col items-center gap-2 h-full justify-end">
                          <span className="font-mono text-[11px] text-amber-400">{d.dau}</span>
                          <div
                            className="w-full max-w-[44px] rounded-t-lg bg-amber-500/80"
                            style={{ height: `${heightPct}%` }}
                          />
                          <span className="text-xs text-slate-400">{d.day}</span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-3 gap-4 pt-4 border-t border-white/10 text-xs">
                    <div>
                      <span className="text-slate-400">Browser / PWA Users</span>
                      <div className="font-mono text-lg font-bold mt-1">
                        {data.analytics.platformShare.web}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-400">Android (Capacitor)</span>
                      <div className="font-mono text-lg font-bold mt-1">
                        {data.analytics.platformShare.android}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-400">Desktop (Tauri)</span>
                      <div className="font-mono text-lg font-bold mt-1">
                        {data.analytics.platformShare.desktop}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {tab === 'leaderboards' && (
                <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-4">
                  <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                    Anti-Cheat Score Audit ({data.matchHistory.length} Recorded Matches)
                  </h2>
                  {data.matchHistory.length === 0 ? (
                    <p className="text-sm text-slate-400">No matches recorded yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {data.matchHistory.map((m) => (
                        <div
                          key={m.id}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-[#13244A] flex items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <div className="font-bold text-slate-900 dark:text-white">
                              {m.gameTitle} · {m.durationSec}s
                            </div>
                            <div className="text-slate-400">
                              {m.players.map((p) => `${p.username}: ${p.score}`).join(' · ')}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              apiCall(`/api/admin/matches/${m.id}/flag`, 'POST', undefined, 'Match flag toggled')
                            }
                            className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                              m.flaggedSuspicious
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-white/10 text-slate-300'
                            }`}
                          >
                            {m.flaggedSuspicious ? 'Flagged Suspicious' : 'Flag Score'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === 'moderation' && (
                <div className="space-y-6">
                  <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-3">
                    <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                      Player Reports ({data.reports.length})
                    </h2>
                    {data.reports.length === 0 ? (
                      <p className="text-sm text-slate-400">No open reports.</p>
                    ) : (
                      data.reports.map((rep) => (
                        <div
                          key={rep.id}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-[#13244A] flex items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <div className="font-bold">
                              Target: {rep.targetUsername} · Reported by {rep.reporterName}
                            </div>
                            <div className="text-slate-400">{rep.reason}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              apiCall(
                                `/api/admin/reports/${rep.id}`,
                                'PATCH',
                                { status: 'resolved' },
                                'Report resolved'
                              )
                            }
                            className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 cursor-pointer"
                          >
                            {rep.status === 'resolved' ? 'Resolved' : 'Resolve'}
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-3">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Chat Moderation Queue
                    </h3>
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {data.recentChat.map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between gap-3 text-xs py-1.5 border-b border-white/5"
                        >
                          <span>
                            <strong>{m.senderName}:</strong> {m.text}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              apiCall(`/api/admin/chat/${m.id}`, 'DELETE', undefined, 'Message deleted')
                            }
                            className="text-rose-400 hover:underline cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'payments' && (
                <div className="space-y-6">
                  {/* USDT-Only Multi-Chain Platform Settings */}
                  {paymentDraft && (
                    <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <Wallet className="w-5 h-5 text-emerald-400" />
                            USDT Multi-Chain &amp; Payment Settings
                          </h2>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            USDT-only platform wallet &amp; checkout. Selecting an active chain below automatically applies to the Admin Treasury and every player&apos;s USDT wallet.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              const nextEnabled = paymentDraft.entryFeeMatchesEnabled === false;
                              const nextCfg = {
                                ...paymentDraft,
                                entryFeeMatchesEnabled: nextEnabled,
                              };
                              setPaymentDraft(nextCfg);
                              const res = await apiCall(
                                '/api/admin/payment-settings',
                                'PUT',
                                nextCfg,
                                nextEnabled
                                  ? 'USDT Entry-Fee Matches are now ON!'
                                  : 'USDT Entry-Fee Matches turned OFF — Private matches continue free as normal.'
                              );
                              if (res?.paymentSettings) setPaymentDraft(res.paymentSettings);
                              if (res?.publicConfig) onPaymentConfigUpdated?.(res.publicConfig);
                            }}
                            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                              paymentDraft.entryFeeMatchesEnabled !== false
                                ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                                : 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-400/30'
                            }`}
                            title="Turn all USDT entry-fee matches on or off without affecting free private matches"
                          >
                            {paymentDraft.entryFeeMatchesEnabled !== false ? (
                              <>
                                <Check className="w-4 h-4" /> Entry-Fee Matches: ON
                              </>
                            ) : (
                              <>
                                <X className="w-4 h-4" /> Entry-Fee Matches: OFF
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={async () => {
                              const nextVisible = paymentDraft.showCryptoWallet === false;
                              const nextCfg = {
                                ...paymentDraft,
                                showCryptoWallet: nextVisible,
                              };
                              setPaymentDraft(nextCfg);
                              const res = await apiCall(
                                '/api/admin/payment-settings',
                                'PUT',
                                nextCfg,
                                nextVisible
                                  ? 'Player Crypto Wallet section is now published!'
                                  : 'Player Crypto Wallet section is now hidden from players.'
                              );
                              if (res?.paymentSettings) setPaymentDraft(res.paymentSettings);
                              if (res?.publicConfig) onPaymentConfigUpdated?.(res.publicConfig);
                            }}
                            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                              paymentDraft.showCryptoWallet !== false
                                ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                                : 'bg-slate-200 dark:bg-[#13244A] text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-white/10'
                            }`}
                            title="Publish or hide the My USDT Crypto Wallet section for players"
                          >
                            {paymentDraft.showCryptoWallet !== false ? (
                              <>
                                <Eye className="w-4 h-4" /> Crypto Wallet: Published
                              </>
                            ) : (
                              <>
                                <EyeOff className="w-4 h-4" /> Crypto Wallet: Hidden
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={async () => {
                              const nextCfg = {
                                ...paymentDraft,
                                showPaymentMethods: !paymentDraft.showPaymentMethods,
                              };
                              setPaymentDraft(nextCfg);
                              const res = await apiCall(
                                '/api/admin/payment-settings',
                                'PUT',
                                nextCfg,
                                nextCfg.showPaymentMethods
                                  ? 'Payment methods are now visible to players'
                                  : 'Payment methods are now hidden from players'
                              );
                              if (res?.paymentSettings) setPaymentDraft(res.paymentSettings);
                              if (res?.publicConfig) onPaymentConfigUpdated?.(res.publicConfig);
                            }}
                            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                              paymentDraft.showPaymentMethods
                                ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                                : 'bg-slate-200 dark:bg-[#13244A] text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-white/10'
                            }`}
                          >
                            {paymentDraft.showPaymentMethods ? (
                              <>
                                <Eye className="w-4 h-4" /> Payment Methods: Shown
                              </>
                            ) : (
                              <>
                                <EyeOff className="w-4 h-4" /> Payment Methods: Hidden
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 cursor-pointer">
                          <div>
                            <div className="font-bold text-slate-900 dark:text-white">USDT Payments</div>
                            <div className="text-[11px] text-slate-400">USDT-only crypto checkout</div>
                          </div>
                          <input
                            type="checkbox"
                            checked={paymentDraft.cryptoEnabled}
                            onChange={(e) =>
                              setPaymentDraft({ ...paymentDraft, cryptoEnabled: e.target.checked })
                            }
                            className="w-4 h-4 accent-emerald-500"
                          />
                        </label>

                        <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 cursor-pointer">
                          <div>
                            <div className="font-bold text-slate-900 dark:text-white">Standard Checkout</div>
                            <div className="text-[11px] text-slate-400">Allow card/store upgrade button</div>
                          </div>
                          <input
                            type="checkbox"
                            checked={paymentDraft.standardEnabled}
                            onChange={(e) =>
                              setPaymentDraft({ ...paymentDraft, standardEnabled: e.target.checked })
                            }
                            className="w-4 h-4 accent-amber-500"
                          />
                        </label>

                        <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 cursor-pointer">
                          <div>
                            <div className="font-bold text-slate-900 dark:text-white">Auto-Validate Wallet Buy</div>
                            <div className="text-[11px] text-slate-400">Instant Player → Admin USDT purchase</div>
                          </div>
                          <input
                            type="checkbox"
                            checked={paymentDraft.autoValidateWalletPurchase}
                            onChange={(e) =>
                              setPaymentDraft({
                                ...paymentDraft,
                                autoValidateWalletPurchase: e.target.checked,
                              })
                            }
                            className="w-4 h-4 accent-emerald-500"
                          />
                        </label>

                        <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 cursor-pointer">
                          <div>
                            <div className="font-bold text-slate-900 dark:text-white">Auto-Approve TxHash</div>
                            <div className="text-[11px] text-slate-400">Off = manual TxHash review</div>
                          </div>
                          <input
                            type="checkbox"
                            checked={paymentDraft.autoApproveCrypto}
                            onChange={(e) =>
                              setPaymentDraft({ ...paymentDraft, autoApproveCrypto: e.target.checked })
                            }
                            className="w-4 h-4 accent-amber-500"
                          />
                        </label>
                      </div>

                      {/* Platform-Wide Active USDT Chain Selector */}
                      <div className="p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/20 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold text-slate-900 dark:text-white">
                              Active Platform Blockchain (Applies to All User &amp; Admin Wallets)
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Supported coin: <span className="font-bold text-emerald-400">USDT Only</span> · Choose one active network below
                            </div>
                          </div>
                          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 text-[11px] font-bold">
                            Active: {paymentDraft.activeChain}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                          {(
                            data.supportedChains || [
                              { id: 'TRC20' as UsdtChainId, name: 'TRON (TRC20)', networkLabel: 'TRON · TRC20', addressPrefix: 'T', explorerHint: 'Tronscan' },
                              { id: 'ERC20' as UsdtChainId, name: 'Ethereum (ERC20)', networkLabel: 'Ethereum · ERC20', addressPrefix: '0x', explorerHint: 'Etherscan' },
                              { id: 'BEP20' as UsdtChainId, name: 'BNB Smart Chain (BEP20)', networkLabel: 'BNB Chain · BEP20', addressPrefix: '0x', explorerHint: 'BscScan' },
                              { id: 'POLYGON' as UsdtChainId, name: 'Polygon (PoS)', networkLabel: 'Polygon · POS', addressPrefix: '0x', explorerHint: 'Polygonscan' },
                              { id: 'ARBITRUM' as UsdtChainId, name: 'Arbitrum One', networkLabel: 'Arbitrum · One', addressPrefix: '0x', explorerHint: 'Arbiscan' },
                              { id: 'SOL' as UsdtChainId, name: 'Solana (SPL)', networkLabel: 'Solana · SPL', addressPrefix: 'Sol', explorerHint: 'Solscan' },
                              { id: 'TON' as UsdtChainId, name: 'TON Network', networkLabel: 'TON · Jetton', addressPrefix: 'UQ', explorerHint: 'Tonviewer' },
                            ]
                          ).map((chain) => {
                            const selected = paymentDraft.activeChain === chain.id;
                            return (
                              <button
                                key={chain.id}
                                type="button"
                                onClick={() =>
                                  setPaymentDraft({ ...paymentDraft, activeChain: chain.id })
                                }
                                className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                                  selected
                                    ? 'bg-emerald-500/15 border-emerald-400 text-emerald-300 shadow-sm'
                                    : 'bg-white dark:bg-[#0D1A38] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:border-emerald-400/50'
                                }`}
                              >
                                <div className="text-xs font-bold">{chain.id}</div>
                                <div className="text-[10px] opacity-80 truncate">{chain.networkLabel}</div>
                              </button>
                            );
                          })}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                              Admin Treasury Address ({paymentDraft.activeChain})
                            </label>
                            <input
                              value={paymentDraft.chainAddresses?.[paymentDraft.activeChain] || ''}
                              onChange={(e) =>
                                setPaymentDraft({
                                  ...paymentDraft,
                                  chainAddresses: {
                                    ...paymentDraft.chainAddresses,
                                    [paymentDraft.activeChain]: e.target.value,
                                  },
                                })
                              }
                              placeholder={`Enter Admin Treasury USDT (${paymentDraft.activeChain}) address`}
                              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-white"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                              Player USDT Payment Instructions
                            </label>
                            <input
                              value={paymentDraft.cryptoInstructions}
                              onChange={(e) =>
                                setPaymentDraft({ ...paymentDraft, cryptoInstructions: e.target.value })
                              }
                              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                            />
                          </div>
                        </div>

                        {/* Commission & Winner Prize Split Settings (%) */}
                        <div className="p-3.5 rounded-xl bg-white/70 dark:bg-[#0D1A38]/80 border border-emerald-500/20 space-y-3">
                          <div>
                            <div className="text-xs font-bold text-slate-900 dark:text-white">
                              Match &amp; Tournament Winner Payout &amp; Admin Commission (%)
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              Set how much of each USDT pool the winner receives (Admin Commission = 100% − Winner %).
                            </p>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                Entry-Fee Match Regular Winner (%)
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step={1}
                                value={
                                  paymentDraft.matchWinnerPct ??
                                  Math.max(0, Math.min(100, 100 - (paymentDraft.privateMatchFeePct ?? 10)))
                                }
                                onChange={(e) => {
                                  const winPct = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                                  setPaymentDraft({
                                    ...paymentDraft,
                                    matchWinnerPct: winPct,
                                    privateMatchFeePct: Math.max(0, Math.min(50, 100 - winPct)),
                                  });
                                }}
                                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-white"
                              />
                              <p className="text-[10px] text-emerald-400 mt-1">
                                Admin Commission:{' '}
                                {(
                                  100 -
                                  (paymentDraft.matchWinnerPct ??
                                    Math.max(0, Math.min(100, 100 - (paymentDraft.privateMatchFeePct ?? 10))))
                                ).toFixed(0)}
                                %
                              </p>
                            </div>

                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                Entry-Fee Match Admin Team Winner (%)
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step={1}
                                value={paymentDraft.adminTeamMatchWinnerPct ?? 90}
                                onChange={(e) =>
                                  setPaymentDraft({
                                    ...paymentDraft,
                                    adminTeamMatchWinnerPct: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-white"
                              />
                              <p className="text-[10px] text-amber-400 mt-1">
                                Platform Remainder:{' '}
                                {(100 - (paymentDraft.adminTeamMatchWinnerPct ?? 90)).toFixed(0)}%
                              </p>
                            </div>

                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                Tournament Regular Winner (%)
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step={1}
                                value={paymentDraft.tournamentWinnerPct ?? 90}
                                onChange={(e) =>
                                  setPaymentDraft({
                                    ...paymentDraft,
                                    tournamentWinnerPct: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-white"
                              />
                              <p className="text-[10px] text-emerald-400 mt-1">
                                Admin Commission:{' '}
                                {(100 - (paymentDraft.tournamentWinnerPct ?? 90)).toFixed(0)}%
                              </p>
                            </div>

                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                Tournament Admin Team Winner (%)
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step={1}
                                value={paymentDraft.tournamentAdminTeamWinnerPct ?? 90}
                                onChange={(e) =>
                                  setPaymentDraft({
                                    ...paymentDraft,
                                    tournamentAdminTeamWinnerPct: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-white"
                              />
                              <p className="text-[10px] text-amber-400 mt-1">
                                Platform Remainder:{' '}
                                {(100 - (paymentDraft.tournamentAdminTeamWinnerPct ?? 90)).toFixed(0)}%
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await apiCall(
                              '/api/admin/payment-settings',
                              'PUT',
                              paymentDraft,
                              `USDT settings & ${paymentDraft.activeChain} chain applied to all wallets!`
                            );
                            if (res?.paymentSettings) setPaymentDraft(res.paymentSettings);
                            if (res?.publicConfig) onPaymentConfigUpdated?.(res.publicConfig);
                          }}
                          className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                        >
                          Save &amp; Apply Chain to All Wallets
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Player Crypto Wallet Promotion Area Settings (Text + Referral Exchange/Wallet Link + Publish/Hide Toggle) */}
                  {paymentDraft && (() => {
                    const promoDraft: WalletPromotionConfig = paymentDraft.walletPromo || {
                      published: false,
                      title: '',
                      text: '',
                      buttonLabel: 'Buy USDT on Exchange',
                      buttonUrl: '',
                    };
                    const updatePromoDraft = (patch: Partial<WalletPromotionConfig>) => {
                      setPaymentDraft({
                        ...paymentDraft,
                        walletPromo: { ...promoDraft, ...patch },
                      });
                    };
                    const savePromoSettings = async (
                      nextPromo: WalletPromotionConfig,
                      successMsg: string
                    ) => {
                      const nextCfg = { ...paymentDraft, walletPromo: nextPromo };
                      setPaymentDraft(nextCfg);
                      const res = await apiCall(
                        '/api/admin/payment-settings',
                        'PUT',
                        nextCfg,
                        successMsg
                      );
                      if (res?.paymentSettings) setPaymentDraft(res.paymentSettings);
                      if (res?.publicConfig) onPaymentConfigUpdated?.(res.publicConfig);
                    };

                    return (
                      <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                              <Sparkles className="w-5 h-5 text-amber-400" />
                              Player Crypto Wallet Promotion Area
                            </h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                              Displayed directly under every player&apos;s USDT Crypto Wallet so users without USDT can click through to your referral exchange or crypto wallet to buy USDT.
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              savePromoSettings(
                                { ...promoDraft, published: !promoDraft.published },
                                !promoDraft.published
                                  ? 'Wallet promotion section published for players!'
                                  : 'Wallet promotion section hidden from players.'
                              )
                            }
                            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                              promoDraft.published
                                ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                                : 'bg-slate-200 dark:bg-[#13244A] text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-white/10'
                            }`}
                          >
                            {promoDraft.published ? (
                              <>
                                <Eye className="w-4 h-4" /> Promotion: Published
                              </>
                            ) : (
                              <>
                                <EyeOff className="w-4 h-4" /> Promotion: Hidden
                              </>
                            )}
                          </button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                              Promotion Headline
                            </label>
                            <input
                              type="text"
                              maxLength={120}
                              value={promoDraft.title}
                              onChange={(e) => updatePromoDraft({ title: e.target.value })}
                              placeholder="e.g. Need USDT to Play?"
                              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                              Button Label
                            </label>
                            <input
                              type="text"
                              maxLength={80}
                              value={promoDraft.buttonLabel}
                              onChange={(e) => updatePromoDraft({ buttonLabel: e.target.value })}
                              placeholder="e.g. Buy USDT on Binance"
                              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                            />
                          </div>

                          <div className="md:col-span-2">
                            <div className="flex items-center justify-between mb-1">
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                Promotion Description Text
                              </label>
                              {(promoDraft.title || promoDraft.text) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    savePromoSettings(
                                      { ...promoDraft, title: '', text: '' },
                                      'Promotion text deleted.'
                                    )
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-400 hover:text-rose-300 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" /> Delete Text
                                </button>
                              )}
                            </div>
                            <textarea
                              rows={3}
                              maxLength={500}
                              value={promoDraft.text}
                              onChange={(e) => updatePromoDraft({ text: e.target.value })}
                              placeholder="Write instructions or promo text for players who don't have USDT yet..."
                              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                            />
                          </div>

                          <div className="md:col-span-2">
                            <div className="flex items-center justify-between mb-1">
                              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                Button Navigation Link (Admin Referral Exchange or Crypto Wallet URL)
                              </label>
                              {promoDraft.buttonUrl && (
                                <button
                                  type="button"
                                  onClick={() => updatePromoDraft({ buttonUrl: '' })}
                                  className="text-[11px] font-semibold text-slate-400 hover:text-rose-400 cursor-pointer"
                                >
                                  Clear Link
                                </button>
                              )}
                            </div>
                            <input
                              type="url"
                              maxLength={500}
                              value={promoDraft.buttonUrl}
                              onChange={(e) => updatePromoDraft({ buttonUrl: e.target.value })}
                              placeholder="https://your-referral-exchange-or-wallet-link.com"
                              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-white"
                            />
                          </div>
                        </div>

                        {/* Live Preview */}
                        <div className="p-3.5 rounded-xl bg-gradient-to-r from-emerald-500/10 via-amber-500/10 to-sky-500/10 border border-emerald-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-900/60 text-slate-200">
                                {promoDraft.published ? 'Live Player Preview' : 'Preview (Currently Hidden)'}
                              </span>
                              {promoDraft.title && (
                                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                  {promoDraft.title}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300">
                              {promoDraft.text || 'No promotion text set.'}
                            </p>
                          </div>
                          {promoDraft.buttonUrl ? (
                            <span className="px-3.5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 shrink-0">
                              {promoDraft.buttonLabel || 'Buy USDT'}
                              <ExternalLink className="w-3.5 h-3.5" />
                            </span>
                          ) : (
                            <span className="text-[11px] text-amber-400 font-semibold shrink-0">
                              No button link set
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                savePromoSettings(
                                  {
                                    published: false,
                                    title: '',
                                    text: '',
                                    buttonLabel: '',
                                    buttonUrl: '',
                                  },
                                  'Wallet promotion deleted and hidden from players.'
                                )
                              }
                              className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Delete All &amp; Hide
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updatePromoDraft({
                                  title: 'Need USDT to Play?',
                                  text: 'Don’t have USDT yet? Visit our recommended partner exchange or wallet to buy USDT and transfer straight to your Play Hive wallet.',
                                  buttonLabel: 'Buy USDT on Exchange',
                                  buttonUrl: 'https://www.binance.com/en/buy-sell-crypto',
                                })
                              }
                              className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] hover:bg-slate-200 dark:hover:bg-[#1B3160] text-slate-700 dark:text-slate-200 font-semibold text-xs cursor-pointer"
                            >
                              Load Sample Text
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              savePromoSettings(
                                promoDraft,
                                'Wallet promotion settings saved!'
                              )
                            }
                            className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" /> Save Promotion Settings
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Admin Treasury USDT Wallet (Receive + QR, Wallet Password, Top Up, Send to Player, Deposit Queue, Ledger) */}
                  {data.adminWallet && (
                    <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-5">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                          <div className="flex items-center gap-2">
                            <Wallet className="w-5 h-5 text-emerald-400" />
                            <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                              Admin Treasury USDT Wallet
                            </h2>
                            <span className="text-[11px] font-mono font-bold text-emerald-400">
                              {data.adminWallet.networkLabel}
                            </span>
                            <span
                              className={`text-[11px] font-semibold ${
                                data.adminWallet.hasWalletPassword ? 'text-emerald-400' : 'text-amber-400'
                              }`}
                            >
                              · {data.adminWallet.hasWalletPassword ? 'Password Set' : 'Set Password Required'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            Holds paid private match escrow, platform fees, auto-validated purchases, and funds payouts to winners.
                          </p>
                        </div>

                        <div className="text-right">
                          <div className="text-[11px] uppercase tracking-wider text-slate-400">
                            Treasury Balance
                          </div>
                          <div className="text-2xl font-mono font-extrabold text-emerald-400">
                            {data.adminWallet.balanceUsdt.toFixed(2)} USDT
                          </div>
                          <div className="text-[11px] text-slate-400">
                            In: {data.adminWallet.totalReceivedUsdt.toFixed(2)} · Out: {data.adminWallet.totalSentUsdt.toFixed(2)} USDT
                          </div>
                        </div>
                      </div>

                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 flex flex-col sm:flex-row items-center gap-4">
                        <div className="p-2 rounded-xl bg-white border border-slate-200 shrink-0">
                          <QRCodeSVG value={data.adminWallet.address} size={112} />
                        </div>
                        <div className="flex-1 min-w-0 w-full space-y-2">
                          <div className="text-[11px] text-slate-400 font-semibold">
                            Treasury Receive Address &amp; QR ({data.adminWallet.activeChain})
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10">
                            <span className="font-mono text-xs text-slate-900 dark:text-white break-all">
                              {data.adminWallet.address}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(data.adminWallet!.address).catch(() => {});
                                setCopiedAdminAddress(true);
                                setTimeout(() => setCopiedAdminAddress(false), 1800);
                                onToast('Admin Treasury USDT address copied');
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25 text-xs font-semibold shrink-0 cursor-pointer"
                            >
                              {copiedAdminAddress ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                              {copiedAdminAddress ? 'Copied' : 'Copy Address'}
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Admin Treasury Wallet Password Management */}
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (adminWalletPwdNew.trim().length < 4 || adminWalletPwdNew.trim().length > 32) {
                            onToast('Treasury Wallet Password must be 4 to 32 characters');
                            return;
                          }
                          if (adminWalletPwdNew !== adminWalletPwdConfirm) {
                            onToast('Treasury Wallet Password confirmation does not match');
                            return;
                          }
                          setWalletActionBusy(true);
                          try {
                            const res = await apiCall(
                              '/api/wallet/password',
                              'POST',
                              {
                                scope: 'treasury',
                                currentPassword: data.adminWallet?.hasWalletPassword
                                  ? adminWalletPwdCurrent
                                  : undefined,
                                newPassword: adminWalletPwdNew.trim(),
                              },
                              'Admin Treasury Wallet Password updated!'
                            );
                            if (res) {
                              setAdminWalletPwdCurrent('');
                              setAdminWalletPwdNew('');
                              setAdminWalletPwdConfirm('');
                            }
                          } finally {
                            setWalletActionBusy(false);
                          }
                        }}
                        className="p-4 rounded-xl bg-amber-500/5 border border-amber-400/25 space-y-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <KeyRound className="w-4 h-4 text-amber-400" />
                            Admin Treasury Wallet Password
                          </div>
                          <span className="text-[11px] text-slate-400">
                            Required for Treasury Top-Ups &amp; Sending USDT
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                          {data.adminWallet.hasWalletPassword && (
                            <input
                              required
                              type={showAdminWalletPwd ? 'text' : 'password'}
                              value={adminWalletPwdCurrent}
                              onChange={(e) => setAdminWalletPwdCurrent(e.target.value)}
                              placeholder="Current Wallet / Admin Password"
                              className="px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs"
                            />
                          )}
                          <div className="relative">
                            <input
                              required
                              minLength={4}
                              maxLength={32}
                              type={showAdminWalletPwd ? 'text' : 'password'}
                              value={adminWalletPwdNew}
                              onChange={(e) => setAdminWalletPwdNew(e.target.value)}
                              placeholder="New Wallet Password (4-32)"
                              className="w-full px-3 py-2 pr-8 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => setShowAdminWalletPwd((v) => !v)}
                              aria-label={showAdminWalletPwd ? 'Hide password' : 'Show password'}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                            >
                              {showAdminWalletPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                          <input
                            required
                            minLength={4}
                            maxLength={32}
                            type={showAdminWalletPwd ? 'text' : 'password'}
                            value={adminWalletPwdConfirm}
                            onChange={(e) => setAdminWalletPwdConfirm(e.target.value)}
                            placeholder="Confirm Wallet Password"
                            className="px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs"
                          />
                          <button
                            type="submit"
                            disabled={walletActionBusy}
                            className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                          >
                            {data.adminWallet.hasWalletPassword ? 'Update Password' : 'Set Treasury Password'}
                          </button>
                        </div>
                      </form>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {/* Top Up Treasury */}
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (!data.adminWallet?.hasWalletPassword) {
                              onToast('Set the Admin Treasury Wallet Password above first.');
                              return;
                            }
                            const amt = Number(treasuryTopupAmt);
                            if (!Number.isFinite(amt) || amt < 1) {
                              onToast('Enter at least 1.00 USDT to top up Treasury');
                              return;
                            }
                            if (!treasuryTopupPwd.trim()) {
                              onToast('Enter Admin Treasury Wallet Password');
                              return;
                            }
                            setWalletActionBusy(true);
                            try {
                              const res = await apiCall(
                                '/api/admin/wallet/topup',
                                'POST',
                                { amountUsdt: amt, walletPassword: treasuryTopupPwd },
                                `Credited +${amt.toFixed(2)} USDT to Admin Treasury`
                              );
                              if (res) setTreasuryTopupPwd('');
                            } finally {
                              setWalletActionBusy(false);
                            }
                          }}
                          className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 space-y-3"
                        >
                          <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <ArrowDownLeft className="w-4 h-4 text-emerald-400" />
                            Top Up Treasury USDT Liquidity
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="number"
                              min="1"
                              step="0.01"
                              value={treasuryTopupAmt}
                              onChange={(e) => setTreasuryTopupAmt(e.target.value)}
                              placeholder="Amount (USDT)"
                              className="px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-white"
                            />
                            <div className="relative">
                              <input
                                type={showTopupPwd ? 'text' : 'password'}
                                value={treasuryTopupPwd}
                                onChange={(e) => setTreasuryTopupPwd(e.target.value)}
                                placeholder="Wallet Password *"
                                className="w-full px-3 py-2 pr-8 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                              />
                              <button
                                type="button"
                                onClick={() => setShowTopupPwd((v) => !v)}
                                aria-label={showTopupPwd ? 'Hide password' : 'Show password'}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                              >
                                {showTopupPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                          </div>
                          <button
                            type="submit"
                            disabled={walletActionBusy || !data.adminWallet.hasWalletPassword}
                            className="w-full px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                          >
                            Verify Password &amp; Add USDT
                          </button>
                        </form>

                        {/* Send USDT from Treasury to Player */}
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (!data.adminWallet?.hasWalletPassword) {
                              onToast('Set the Admin Treasury Wallet Password above first.');
                              return;
                            }
                            const amt = Number(sendPlayerAmt);
                            if (!sendPlayerIdentifier.trim() || !Number.isFinite(amt) || amt < 0.01) {
                              onToast('Enter recipient username/address and a valid USDT amount');
                              return;
                            }
                            if (!sendPlayerPwd.trim()) {
                              onToast('Enter Admin Treasury Wallet Password');
                              return;
                            }
                            setWalletActionBusy(true);
                            try {
                              const res = await apiCall(
                                '/api/admin/wallet/send',
                                'POST',
                                {
                                  recipient: sendPlayerIdentifier.trim(),
                                  amountUsdt: amt,
                                  note: sendPlayerNote.trim() || undefined,
                                  walletPassword: sendPlayerPwd,
                                },
                                `Sent ${amt.toFixed(2)} USDT to ${sendPlayerIdentifier.trim()}`
                              );
                              if (res) {
                                setSendPlayerIdentifier('');
                                setSendPlayerAmt('');
                                setSendPlayerNote('');
                                setSendPlayerPwd('');
                              }
                            } finally {
                              setWalletActionBusy(false);
                            }
                          }}
                          className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 space-y-2.5"
                        >
                          <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <ArrowUpRight className="w-4 h-4 text-amber-400" />
                            Send USDT to Player Wallet
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              value={sendPlayerIdentifier}
                              onChange={(e) => setSendPlayerIdentifier(e.target.value)}
                              placeholder="Username, ID, or USDT address"
                              className="px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                            />
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={sendPlayerAmt}
                              onChange={(e) => setSendPlayerAmt(e.target.value)}
                              placeholder="Amount USDT"
                              className="px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-white"
                            />
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div className="relative">
                              <input
                                type={showSendPlayerPwd ? 'text' : 'password'}
                                value={sendPlayerPwd}
                                onChange={(e) => setSendPlayerPwd(e.target.value)}
                                placeholder="Treasury Wallet Password *"
                                className="w-full px-3 py-2 pr-8 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                              />
                              <button
                                type="button"
                                onClick={() => setShowSendPlayerPwd((v) => !v)}
                                aria-label={showSendPlayerPwd ? 'Hide password' : 'Show password'}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                              >
                                {showSendPlayerPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                            <input
                              value={sendPlayerNote}
                              onChange={(e) => setSendPlayerNote(e.target.value)}
                              placeholder="Optional note (e.g. Tournament Prize)"
                              className="px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                            />
                          </div>
                          <button
                            type="submit"
                            disabled={walletActionBusy || !data.adminWallet.hasWalletPassword}
                            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                          >
                            <Send className="w-3.5 h-3.5" /> Verify Password &amp; Send USDT
                          </button>
                        </form>
                      </div>

                      {/* Withdraw Treasury USDT to External Wallet / Exchange */}
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!data.adminWallet?.hasWalletPassword) {
                            onToast('Set the Admin Treasury Wallet Password above first.');
                            return;
                          }
                          const amt = Number(withdrawAmt);
                          if (!withdrawAddress.trim()) {
                            onToast('Enter your external wallet or exchange USDT address');
                            return;
                          }
                          if (!Number.isFinite(amt) || amt < 0.01) {
                            onToast('Enter a valid withdrawal amount (minimum 0.01 USDT)');
                            return;
                          }
                          if (amt > data.adminWallet.balanceUsdt) {
                            onToast(
                              `Insufficient Treasury balance (${data.adminWallet.balanceUsdt.toFixed(2)} USDT available)`
                            );
                            return;
                          }
                          if (!withdrawPwd.trim()) {
                            onToast('Enter Admin Treasury Wallet Password');
                            return;
                          }
                          setWalletActionBusy(true);
                          try {
                            const res = await apiCall(
                              '/api/admin/wallet/withdraw',
                              'POST',
                              {
                                chain: withdrawChain,
                                destinationLabel: withdrawLabel.trim() || 'External Wallet / Exchange',
                                destinationAddress: withdrawAddress.trim(),
                                amountUsdt: amt,
                                txHash: withdrawTxHash.trim() || undefined,
                                note: withdrawNote.trim() || undefined,
                                walletPassword: withdrawPwd,
                              },
                              `Withdrew ${amt.toFixed(2)} USDT (${withdrawChain}) to ${withdrawLabel.trim() || 'External Wallet'}`
                            );
                            if (res) {
                              setWithdrawAddress('');
                              setWithdrawAmt('');
                              setWithdrawTxHash('');
                              setWithdrawNote('');
                              setWithdrawPwd('');
                            }
                          } finally {
                            setWalletActionBusy(false);
                          }
                        }}
                        className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-amber-500/30 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                              <Wallet className="w-4 h-4 text-amber-400" />
                              Withdraw Treasury USDT to External Wallet / Exchange
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              Cash out Admin Treasury USDT to Binance, OKX, Bybit, Trust Wallet, MetaMask, or any self-custody wallet.
                            </p>
                          </div>
                          <div className="text-xs font-mono font-bold text-emerald-400">
                            Available: {data.adminWallet.balanceUsdt.toFixed(2)} USDT
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-slate-400 mr-1">Destination preset:</span>
                          {['Binance', 'OKX', 'Bybit', 'Trust Wallet', 'MetaMask', 'Cold Wallet'].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setWithdrawLabel(preset)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                                withdrawLabel === preset
                                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                                  : 'bg-white dark:bg-[#0D1A38] text-slate-500 dark:text-slate-300 border-slate-200 dark:border-white/10 hover:border-amber-400'
                              }`}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <select
                            aria-label="Withdrawal Network Chain"
                            value={withdrawChain}
                            onChange={(e) => setWithdrawChain(e.target.value as UsdtChainId)}
                            className="px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-900 dark:text-white"
                          >
                            {(data.supportedChains || []).length > 0 ? (
                              (data.supportedChains || []).map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.networkLabel}
                                </option>
                              ))
                            ) : (
                              <>
                                <option value="TRC20">Tron (TRC20)</option>
                                <option value="ERC20">Ethereum (ERC20)</option>
                                <option value="BEP20">BNB Smart Chain (BEP20)</option>
                                <option value="POLYGON">Polygon (POS)</option>
                                <option value="ARBITRUM">Arbitrum One</option>
                                <option value="SOL">Solana (SPL)</option>
                                <option value="TON">TON Network</option>
                              </>
                            )}
                          </select>
                          <input
                            value={withdrawLabel}
                            onChange={(e) => setWithdrawLabel(e.target.value)}
                            placeholder="Wallet / Exchange Name (e.g. Binance)"
                            className="px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                          />
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={withdrawAmt}
                              onChange={(e) => setWithdrawAmt(e.target.value)}
                              placeholder="Amount (USDT)"
                              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-white"
                            />
                            <button
                              type="button"
                              onClick={() => setWithdrawAmt(String(data.adminWallet?.balanceUsdt ?? 0))}
                              className="px-2.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 font-bold text-[11px] shrink-0 cursor-pointer"
                            >
                              Max
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            value={withdrawAddress}
                            onChange={(e) => setWithdrawAddress(e.target.value)}
                            placeholder={`External ${withdrawChain} Deposit Address (${
                              data.supportedChains?.find((c) => c.id === withdrawChain)?.addressHint ||
                              'Paste wallet address'
                            })`}
                            className="px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-white"
                          />
                          <input
                            value={withdrawTxHash}
                            onChange={(e) => setWithdrawTxHash(e.target.value)}
                            placeholder="Optional Settlement TxHash (for Explorer audit)"
                            className="px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-900 dark:text-white"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            value={withdrawNote}
                            onChange={(e) => setWithdrawNote(e.target.value)}
                            placeholder="Optional withdrawal memo / reference"
                            className="sm:col-span-2 px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                          />
                          <div className="relative">
                            <input
                              type={showWithdrawPwd ? 'text' : 'password'}
                              value={withdrawPwd}
                              onChange={(e) => setWithdrawPwd(e.target.value)}
                              placeholder="Treasury Wallet Password *"
                              className="w-full px-3 py-2 pr-8 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                            />
                            <button
                              type="button"
                              onClick={() => setShowWithdrawPwd((v) => !v)}
                              aria-label={showWithdrawPwd ? 'Hide password' : 'Show password'}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                            >
                              {showWithdrawPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        </div>

                        <button
                          type="submit"
                          disabled={
                            walletActionBusy ||
                            !data.adminWallet.hasWalletPassword ||
                            data.adminWallet.balanceUsdt <= 0
                          }
                          className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                        >
                          <ArrowUpRight className="w-4 h-4" />
                          Verify Treasury Password &amp; Withdraw USDT
                        </button>
                      </form>

                      {/* Pending External USDT Wallet Deposits */}
                      {(() => {
                        const pendingDeposits = (data.walletTransfers || []).filter(
                          (t) => t.type === 'deposit_external' && t.status === 'pending'
                        );
                        if (pendingDeposits.length === 0) return null;
                        return (
                          <div className="space-y-2">
                            <div className="text-xs font-bold text-amber-400">
                              Pending External USDT Wallet Deposits ({pendingDeposits.length})
                            </div>
                            <div className="space-y-2">
                              {pendingDeposits.map((dep) => (
                                <div
                                  key={dep.id}
                                  className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-3 text-xs"
                                >
                                  <div className="space-y-1 min-w-0">
                                    <div className="font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                                      <span>
                                        {dep.toUsername} · +{dep.amountUsdt.toFixed(2)} USDT ({dep.networkLabel})
                                      </span>
                                      <span
                                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                          dep.onChainVerified
                                            ? 'bg-emerald-500/20 text-emerald-400'
                                            : 'bg-amber-500/20 text-amber-400'
                                        }`}
                                      >
                                        {dep.onChainVerified
                                          ? `On-Chain Verified (${dep.confirmations || 1} confs)`
                                          : 'Awaiting On-Chain Proof'}
                                      </span>
                                    </div>
                                    <div className="font-mono text-[11px] text-slate-400 break-all flex flex-wrap items-center gap-2">
                                      <span>TxHash: {dep.txHash}</span>
                                      {dep.explorerUrl && (
                                        <a
                                          href={dep.explorerUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 text-sky-400 hover:underline"
                                        >
                                          Explorer <ExternalLink className="w-3 h-3" />
                                        </a>
                                      )}
                                    </div>
                                    {dep.verificationMessage && (
                                      <div className="text-[11px] text-slate-300">
                                        {dep.verificationMessage}
                                      </div>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        apiCall(
                                          `/api/admin/wallet/deposits/${dep.id}/verify-onchain`,
                                          'POST',
                                          { autoApproveIfVerified: true },
                                          'On-chain blockchain check completed'
                                        )
                                      }
                                      className="px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 font-semibold cursor-pointer"
                                    >
                                      Verify On-Chain
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        apiCall(
                                          `/api/admin/wallet/deposits/${dep.id}/approve`,
                                          'POST',
                                          { forceApprove: Boolean(!dep.onChainVerified) },
                                          `Credited +${dep.amountUsdt.toFixed(2)} USDT to ${dep.toUsername}`
                                        )
                                      }
                                      className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold cursor-pointer"
                                    >
                                      {dep.onChainVerified ? 'Approve & Credit' : 'Force Approve'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        apiCall(
                                          `/api/admin/wallet/deposits/${dep.id}/reject`,
                                          'POST',
                                          {},
                                          'External deposit rejected'
                                        )
                                      }
                                      className="px-3 py-1.5 rounded-lg bg-rose-500/15 text-rose-400 font-semibold cursor-pointer"
                                    >
                                      Reject
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })()}

                      {/* Player USDT Wallets Snapshot + Recent Platform Transfers */}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                            Player USDT Wallets ({(data.userWallets || []).length})
                          </div>
                          <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                            {(data.userWallets || []).length === 0 ? (
                              <p className="text-xs text-slate-400">No player USDT wallets active yet.</p>
                            ) : (
                              (data.userWallets || []).slice(0, 20).map((w) => (
                                <div
                                  key={w.ownerId}
                                  className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#13244A] flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="min-w-0">
                                    <div className="font-semibold text-slate-900 dark:text-white truncate">
                                      {w.ownerUsername}
                                    </div>
                                    <div className="font-mono text-[10px] text-slate-400 truncate">
                                      {w.address}
                                    </div>
                                  </div>
                                  <div className="text-right shrink-0">
                                    <div className="font-mono font-bold text-emerald-400">
                                      {w.balanceUsdt.toFixed(2)} USDT
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setSendPlayerIdentifier(w.ownerUsername)}
                                      className="text-[10px] text-amber-400 hover:underline cursor-pointer"
                                    >
                                      Quick Send
                                    </button>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                            Recent USDT Ledger ({(data.walletTransfers || []).length})
                          </div>
                          <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                            {(data.walletTransfers || []).length === 0 ? (
                              <p className="text-xs text-slate-400">No USDT transfers recorded yet.</p>
                            ) : (
                              (data.walletTransfers || []).slice(0, 25).map((t) => (
                                <div
                                  key={t.id}
                                  className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#13244A] text-[11px] flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="font-semibold text-slate-900 dark:text-white truncate">
                                      {t.fromUsername} → {t.toUsername}
                                    </div>
                                    <div className="text-slate-400 truncate flex items-center gap-1.5">
                                      <span>
                                        {t.type === 'admin_withdraw' ? 'External Withdraw' : t.type} · {t.networkLabel}
                                      </span>
                                      {t.explorerUrl && (
                                        <a
                                          href={t.explorerUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-0.5 text-sky-400 hover:underline"
                                        >
                                          Tx <ExternalLink className="w-2.5 h-2.5" />
                                        </a>
                                      )}
                                    </div>
                                    {t.type === 'admin_withdraw' && t.toAddress && (
                                      <div className="font-mono text-[10px] text-slate-400 truncate">
                                        To: {t.toAddress}
                                      </div>
                                    )}
                                  </div>
                                  <div className="text-right shrink-0">
                                    <div
                                      className={`font-mono font-bold ${
                                        t.type === 'admin_withdraw' ? 'text-amber-400' : 'text-emerald-400'
                                      }`}
                                    >
                                      {t.type === 'admin_withdraw' ? '-' : ''}
                                      {t.amountUsdt.toFixed(2)} USDT
                                    </div>
                                    <span
                                      className={`text-[10px] uppercase font-bold ${
                                        t.status === 'completed'
                                          ? 'text-emerald-400'
                                          : t.status === 'pending'
                                          ? 'text-amber-400'
                                          : 'text-rose-400'
                                      }`}
                                    >
                                      {t.status}
                                    </span>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Transactions & Pending USDT Verification */}
                  <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-4">
                    <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                      Subscriptions, Auto USDT Purchases &amp; Refunds ({data.transactions.length})
                    </h2>
                    {data.transactions.length === 0 ? (
                      <p className="text-sm text-slate-400">
                        No transactions recorded yet.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {data.transactions.map((tx) => (
                          <div
                            key={tx.id}
                            className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#13244A] flex flex-wrap items-center justify-between gap-3 text-xs border border-slate-200 dark:border-white/5"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                                <span>{tx.username}</span>
                                <span className="text-amber-400">{tx.plan}</span>
                                <span>${tx.amountUsd.toFixed(2)}</span>
                                <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-white/10 text-[10px] uppercase">
                                  {tx.paymentMethod === 'crypto'
                                    ? `${tx.cryptoAmount || tx.amountUsd.toFixed(2)} USDT`
                                    : 'Standard'}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                    tx.status === 'completed'
                                      ? 'bg-emerald-500/15 text-emerald-400'
                                      : tx.status === 'pending'
                                      ? 'bg-amber-500/15 text-amber-400'
                                      : 'bg-rose-500/15 text-rose-400'
                                  }`}
                                >
                                  {tx.status}
                                </span>
                                {(tx.reviewedBy === 'auto_validator' || tx.reviewedBy === 'onchain_auto_verifier') && (
                                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 text-[10px] font-bold">
                                    {tx.reviewedBy === 'onchain_auto_verifier' ? 'On-Chain Auto-Verified' : 'Auto-Verified'}
                                  </span>
                                )}
                                {tx.paymentMethod === 'crypto' && tx.onChainVerified && (
                                  <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-400 text-[10px] font-bold">
                                    Verified On-Chain{tx.confirmations ? ` (${tx.confirmations} confs)` : ''}
                                  </span>
                                )}
                              </div>
                              {tx.txHash && (
                                <div className="text-[11px] font-mono text-slate-400 break-all flex flex-wrap items-center gap-2">
                                  <span>
                                    TxHash: {tx.txHash}
                                    {tx.cryptoNetwork ? ` · ${tx.cryptoNetwork}` : ''}
                                  </span>
                                  {tx.explorerUrl && (
                                    <a
                                      href={tx.explorerUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-sky-400 hover:underline"
                                    >
                                      Explorer <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                </div>
                              )}
                              {tx.verificationMessage && (
                                <div className="text-[11px] text-slate-300">
                                  {tx.verificationMessage}
                                </div>
                              )}
                              {tx.senderAddress && (
                                <div className="text-[11px] font-mono text-slate-400 break-all">
                                  From: {tx.senderAddress}
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {tx.status === 'pending' && (
                                <>
                                  {tx.paymentMethod === 'crypto' && tx.txHash && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        apiCall(
                                          `/api/admin/transactions/${tx.id}/verify-onchain`,
                                          'POST',
                                          { autoApproveIfVerified: true },
                                          'On-chain blockchain check completed'
                                        )
                                      }
                                      className="px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 font-semibold cursor-pointer"
                                    >
                                      Verify On-Chain
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      apiCall(
                                        `/api/admin/transactions/${tx.id}/approve`,
                                        'POST',
                                        { forceApprove: Boolean(tx.paymentMethod === 'crypto' && !tx.onChainVerified) },
                                        'USDT payment approved & benefits activated!'
                                      )
                                    }
                                    className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold cursor-pointer"
                                  >
                                    {tx.onChainVerified || tx.paymentMethod !== 'crypto' ? 'Approve' : 'Force Approve'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      apiCall(
                                        `/api/admin/transactions/${tx.id}/reject`,
                                        'POST',
                                        {},
                                        'USDT payment rejected'
                                      )
                                    }
                                    className="px-3 py-1.5 rounded-lg bg-rose-500/15 text-rose-400 font-semibold cursor-pointer"
                                  >
                                    Reject
                                  </button>
                                </>
                              )}
                              {tx.status === 'completed' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    apiCall(
                                      `/api/admin/transactions/${tx.id}/refund`,
                                      'POST',
                                      undefined,
                                      'Transaction refunded & Pro revoked'
                                    )
                                  }
                                  className="px-3 py-1.5 rounded-lg bg-rose-500/15 text-rose-400 font-semibold cursor-pointer"
                                >
                                  Issue Refund
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === 'admin_team' && (
                <div className="space-y-6">
                  <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                          <ShieldCheck className="w-5 h-5 text-amber-400" />
                          Admin Team Roster &amp; Never-Lose Toggle
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          Add team members using their <strong>User ID / Username</strong>, <strong>Email</strong>, or <strong>Phone Number</strong> (any one or combination). When the toggle is <strong>ON</strong>, that member never loses any match across Play Hive. When <strong>OFF</strong>, they play and can lose as a regular player.
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-400 font-mono text-xs font-bold">
                        {(data.adminTeam || []).filter((m) => m.neverLose).length} Active / {(data.adminTeam || []).length} Total
                      </span>
                    </div>

                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!teamUserId.trim() && !teamEmail.trim() && !teamPhone.trim()) {
                          onToast('Enter at least a User ID, Email, or Phone Number');
                          return;
                        }
                        setTeamBusy(true);
                        try {
                          const res = await apiCall(
                            '/api/admin/team',
                            'POST',
                            {
                              userId: teamUserId.trim(),
                              email: teamEmail.trim(),
                              phone: teamPhone.trim(),
                              label: teamLabel.trim(),
                              neverLose: teamNeverLose,
                            },
                            'Admin team member added'
                          );
                          if (res) {
                            setTeamUserId('');
                            setTeamEmail('');
                            setTeamPhone('');
                            setTeamLabel('');
                            setTeamNeverLose(true);
                          }
                        } finally {
                          setTeamBusy(false);
                        }
                      }}
                      className="space-y-3 pt-2 border-t border-slate-200 dark:border-white/10"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
                          User ID or Username
                          <input
                            type="text"
                            value={teamUserId}
                            onChange={(e) => setTeamUserId(e.target.value)}
                            placeholder="usr_... or username"
                            className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                          />
                        </label>
                        <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
                          Email Address
                          <input
                            type="email"
                            value={teamEmail}
                            onChange={(e) => setTeamEmail(e.target.value)}
                            placeholder="member@example.com"
                            className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                          />
                        </label>
                        <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
                          Phone Number
                          <input
                            type="tel"
                            value={teamPhone}
                            onChange={(e) => setTeamPhone(e.target.value)}
                            placeholder="+1 555 234 5678"
                            className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                          />
                        </label>
                        <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
                          Team Label / Note (optional)
                          <input
                            type="text"
                            value={teamLabel}
                            onChange={(e) => setTeamLabel(e.target.value)}
                            placeholder="e.g. Co-Host, QA VIP"
                            className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                          />
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-4">
                          <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={teamNeverLose}
                              onClick={() => setTeamNeverLose((v) => !v)}
                              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                                teamNeverLose ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
                              }`}
                            >
                              <span
                                className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                                  teamNeverLose ? 'translate-x-6' : 'translate-x-1'
                                }`}
                              />
                            </button>
                            <span>Never Lose Protection ({teamNeverLose ? 'ON' : 'OFF'})</span>
                          </label>

                          {data.users.length > 0 && (
                            <select
                              value=""
                              onChange={(e) => {
                                const picked = data.users.find((u) => u.id === e.target.value);
                                if (!picked) return;
                                setTeamUserId(picked.id);
                                setTeamEmail(picked.email || '');
                                setTeamPhone(picked.phone || '');
                                if (!teamLabel) setTeamLabel(picked.username);
                              }}
                              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs text-slate-700 dark:text-slate-200"
                            >
                              <option value="">Quick-fill from registered players...</option>
                              {data.users.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.username} ({u.email || u.phone || u.id})
                                </option>
                              ))}
                            </select>
                          )}
                        </div>

                        <button
                          type="submit"
                          disabled={teamBusy}
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <Plus className="w-4 h-4" />
                          {teamBusy ? 'Adding...' : 'Add Team Member'}
                        </button>
                      </div>
                    </form>
                  </div>

                  {/* Team Members List */}
                  <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-3">
                    <h4 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                      Team Members ({(data.adminTeam || []).length})
                    </h4>

                    {(data.adminTeam || []).length === 0 ? (
                      <div className="p-6 text-center rounded-xl bg-slate-50 dark:bg-[#13244A] text-xs text-slate-500 dark:text-slate-400">
                        No Admin Team members added yet. Use the form above to add a member by User ID, Email, or Phone Number.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {(data.adminTeam || []).map((member) => {
                          const isEditing = editingTeamId === member.id;
                          return (
                            <div
                              key={member.id}
                              className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 space-y-3"
                            >
                              {isEditing ? (
                                <form
                                  onSubmit={async (e) => {
                                    e.preventDefault();
                                    if (
                                      !editTeamUserId.trim() &&
                                      !editTeamEmail.trim() &&
                                      !editTeamPhone.trim()
                                    ) {
                                      onToast('Enter at least a User ID, Email, or Phone Number');
                                      return;
                                    }
                                    const res = await apiCall(
                                      `/api/admin/team/${member.id}`,
                                      'PUT',
                                      {
                                        userId: editTeamUserId.trim(),
                                        email: editTeamEmail.trim(),
                                        phone: editTeamPhone.trim(),
                                        label: editTeamLabel.trim(),
                                        neverLose: editTeamNeverLose,
                                      },
                                      'Team member updated'
                                    );
                                    if (res) {
                                      setEditingTeamId(null);
                                    }
                                  }}
                                  className="space-y-3"
                                >
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                                    <input
                                      type="text"
                                      value={editTeamUserId}
                                      onChange={(e) => setEditTeamUserId(e.target.value)}
                                      placeholder="User ID or Username"
                                      className="px-3 py-2 rounded-lg bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10"
                                    />
                                    <input
                                      type="email"
                                      value={editTeamEmail}
                                      onChange={(e) => setEditTeamEmail(e.target.value)}
                                      placeholder="Email Address"
                                      className="px-3 py-2 rounded-lg bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10"
                                    />
                                    <input
                                      type="tel"
                                      value={editTeamPhone}
                                      onChange={(e) => setEditTeamPhone(e.target.value)}
                                      placeholder="Phone Number"
                                      className="px-3 py-2 rounded-lg bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10"
                                    />
                                    <input
                                      type="text"
                                      value={editTeamLabel}
                                      onChange={(e) => setEditTeamLabel(e.target.value)}
                                      placeholder="Label / Note"
                                      className="px-3 py-2 rounded-lg bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10"
                                    />
                                  </div>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                                      <button
                                        type="button"
                                        role="switch"
                                        aria-checked={editTeamNeverLose}
                                        onClick={() => setEditTeamNeverLose((v) => !v)}
                                        className={`relative inline-flex h-5 w-10 items-center rounded-full transition-colors cursor-pointer ${
                                          editTeamNeverLose ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
                                        }`}
                                      >
                                        <span
                                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                                            editTeamNeverLose ? 'translate-x-5' : 'translate-x-1'
                                          }`}
                                        />
                                      </button>
                                      <span>Never Lose: {editTeamNeverLose ? 'ON' : 'OFF'}</span>
                                    </label>
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => setEditingTeamId(null)}
                                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/10 text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                                      >
                                        <X className="w-3.5 h-3.5" /> Cancel
                                      </button>
                                      <button
                                        type="submit"
                                        className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                                      >
                                        <Check className="w-3.5 h-3.5" /> Save Changes
                                      </button>
                                    </div>
                                  </div>
                                </form>
                              ) : (
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                  <div className="space-y-1 min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-bold text-sm text-slate-900 dark:text-white">
                                        {member.label ||
                                          member.matchedUser?.username ||
                                          member.userId ||
                                          member.email ||
                                          member.phone}
                                      </span>
                                      <span
                                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                          member.neverLose
                                            ? 'bg-emerald-500/20 text-emerald-400'
                                            : 'bg-slate-200 dark:bg-white/10 text-slate-500 dark:text-slate-400'
                                        }`}
                                      >
                                        {member.neverLose ? 'Never Lose: ON' : 'Regular Player (OFF)'}
                                      </span>
                                      {member.matchedUser ? (
                                        <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-400 text-[10px] font-semibold">
                                          Matched: {member.matchedUser.username} ({member.matchedUser.status})
                                        </span>
                                      ) : (
                                        <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-400 text-[10px] font-semibold">
                                          Waiting for matching player account
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                      {member.userId && <span>User ID: {member.userId}</span>}
                                      {member.email && <span>Email: {member.email}</span>}
                                      {member.phone && <span>Phone: {member.phone}</span>}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2.5 shrink-0">
                                    <button
                                      type="button"
                                      role="switch"
                                      aria-checked={member.neverLose}
                                      aria-label={`Toggle never lose for ${member.label || member.userId || member.email || member.phone}`}
                                      onClick={() =>
                                        apiCall(
                                          `/api/admin/team/${member.id}/toggle`,
                                          'PATCH',
                                          { neverLose: !member.neverLose },
                                          !member.neverLose
                                            ? 'Never-Lose protection turned ON'
                                            : 'Never-Lose protection turned OFF (regular player)'
                                        )
                                      }
                                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                                        member.neverLose
                                          ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-400 hover:bg-emerald-500/25'
                                          : 'bg-slate-200 dark:bg-white/5 border-slate-300 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:border-amber-400'
                                      }`}
                                    >
                                      <span
                                        className={`relative inline-flex h-4 w-8 items-center rounded-full transition-colors ${
                                          member.neverLose ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
                                        }`}
                                      >
                                        <span
                                          className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                                            member.neverLose ? 'translate-x-4' : 'translate-x-0.5'
                                          }`}
                                        />
                                      </span>
                                      <span>{member.neverLose ? 'ON' : 'OFF'}</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingTeamId(member.id);
                                        setEditTeamUserId(member.userId || '');
                                        setEditTeamEmail(member.email || '');
                                        setEditTeamPhone(member.phone || '');
                                        setEditTeamLabel(member.label || '');
                                        setEditTeamNeverLose(member.neverLose);
                                      }}
                                      className="p-2 rounded-lg bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:border-amber-400 cursor-pointer"
                                      title="Edit Team Member"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() =>
                                        apiCall(
                                          `/api/admin/team/${member.id}`,
                                          'DELETE',
                                          undefined,
                                          'Team member removed'
                                        )
                                      }
                                      className="p-2 rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 cursor-pointer"
                                      title="Delete Team Member"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
      </main>

      {/* Click-to-View Full User Details Modal */}
      {selectedUserId && inspectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-5 shadow-2xl my-auto max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <AvatarBadge
                  avatarId={inspectedUser.user.avatarId}
                  frameId={inspectedUser.user.equippedFrame}
                  username={inspectedUser.user.username}
                  size="lg"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-xl font-display font-bold text-slate-900 dark:text-white truncate">
                      {inspectedUser.user.username}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                        inspectedUser.user.status === 'active'
                          ? 'bg-emerald-500/20 text-emerald-400'
                          : 'bg-rose-500/20 text-rose-400'
                      }`}
                    >
                      {inspectedUser.user.status === 'deactivated'
                        ? 'Deactive'
                        : inspectedUser.user.status}
                    </span>
                    {inspectedUser.isLiveOnline && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 text-[11px] font-semibold">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        Live Connected
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    ID: <span className="font-mono">{inspectedUser.user.id}</span> ·{' '}
                    {inspectedUser.user.email || 'Guest Account'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedUserId(null);
                  setInspectedUser(null);
                }}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {inspectLoading && (
              <div className="text-xs text-amber-400">Refreshing latest player telemetry...</div>
            )}

            {/* Full Profile & Retention Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#13244A]">
                <div className="text-slate-400">Country</div>
                <div className="font-bold text-slate-900 dark:text-white mt-0.5 flex items-center gap-1">
                  <Globe className="w-3.5 h-3.5 text-amber-400" />
                  {inspectedUser.user.country || 'Global'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#13244A]">
                <div className="text-slate-400">Play Time</div>
                <div className="font-mono font-bold text-sky-400 mt-0.5 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {formatDuration(inspectedUser.user.totalPlayTimeSec)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#13244A]">
                <div className="text-slate-400">Retention Status</div>
                <div className="font-bold text-amber-400 mt-0.5 flex items-center gap-1">
                  <UserCheck className="w-3.5 h-3.5" />
                  {inspectedUser.user.isRetained ? 'Retained Player' : 'New Player'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#13244A]">
                <div className="text-slate-400">Sessions / Active Days</div>
                <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                  {inspectedUser.user.sessionCount || 1} sess ·{' '}
                  {inspectedUser.user.activeDates?.length || 1} day(s)
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#13244A]">
                <div className="text-slate-400">Auth &amp; Platform</div>
                <div className="font-semibold text-slate-900 dark:text-white mt-0.5 uppercase">
                  {inspectedUser.user.authProvider || 'local'} · {inspectedUser.user.platform}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#13244A]">
                <div className="text-slate-400">Level, XP &amp; Coins</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                  Lv.{inspectedUser.user.level} · {inspectedUser.user.xp} XP · {inspectedUser.user.coins}c
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#13244A]">
                <div className="text-slate-400">Matches &amp; Win Rate</div>
                <div className="font-mono font-semibold text-emerald-400 mt-0.5">
                  {inspectedUser.user.stats.wins}W / {inspectedUser.user.stats.losses}L (
                  {inspectedUser.ranking.winRate}%)
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#13244A]">
                <div className="text-slate-400">Last Active</div>
                <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                  {inspectedUser.user.lastActiveAt
                    ? new Date(inspectedUser.user.lastActiveAt).toLocaleString()
                    : new Date(inspectedUser.user.createdAt).toLocaleString()}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] space-y-2">
                <div className="font-bold text-slate-900 dark:text-white">
                  Bio &amp; Social Summary
                </div>
                <p className="text-slate-600 dark:text-slate-300">{inspectedUser.user.bio}</p>
                <div className="text-slate-400">
                  Role: <strong className="text-white">{inspectedUser.user.role}</strong> · Subscription:{' '}
                  <strong className="text-amber-400">{inspectedUser.user.subscription}</strong> · Friends:{' '}
                  <strong className="text-white">{inspectedUser.friendsCount}</strong> · Joined:{' '}
                  {new Date(inspectedUser.user.createdAt).toLocaleDateString()}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] space-y-2">
                <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  Competitive Rank &amp; Badges
                </div>
                <RankBadge ranking={inspectedUser.ranking} compact />
                <PerformanceBadgeList badges={inspectedUser.ranking.earnedBadges} />
              </div>
            </div>

            {/* Direct Account Status Controls */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-white/10 text-xs">
              <span className="font-semibold text-slate-400 mr-1">Account Controls:</span>
              <button
                type="button"
                onClick={async () => {
                  const res = await apiCall(
                    `/api/admin/users/${inspectedUser.user.id}`,
                    'PATCH',
                    { status: 'active' },
                    'Account activated'
                  );
                  if (res?.user) openUserInspector(res.user);
                }}
                className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-400 font-semibold cursor-pointer"
              >
                Activate
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await apiCall(
                    `/api/admin/users/${inspectedUser.user.id}`,
                    'PATCH',
                    { status: 'deactivated' },
                    'Account deactivated'
                  );
                  if (res?.user) openUserInspector(res.user);
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
              >
                Deactivate
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await apiCall(
                    `/api/admin/users/${inspectedUser.user.id}`,
                    'PATCH',
                    { status: 'suspended' },
                    'Account suspended'
                  );
                  if (res?.user) openUserInspector(res.user);
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-500/20 text-amber-400 font-semibold cursor-pointer"
              >
                Suspend
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await apiCall(
                    `/api/admin/users/${inspectedUser.user.id}`,
                    'PATCH',
                    { status: 'banned' },
                    'Account banned'
                  );
                  if (res?.user) openUserInspector(res.user);
                }}
                className="px-3 py-1.5 rounded-lg bg-rose-500/20 text-rose-400 font-semibold cursor-pointer"
              >
                Ban
              </button>
            </div>

            {/* Direct Personal Announcement from User Details Modal */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await apiCall(
                  '/api/admin/announcements',
                  'POST',
                  {
                    title: directNoticeTitle,
                    message: directNoticeMsg,
                    targetType: 'personal',
                    priority: 'important',
                    targetUserIds: [inspectedUser.user.id],
                  },
                  `Personal notice sent to ${inspectedUser.user.username}!`
                );
                if (res) {
                  setDirectNoticeTitle('');
                  setDirectNoticeMsg('');
                }
              }}
              className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 space-y-2.5 text-xs"
            >
              <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Megaphone className="w-3.5 h-3.5 text-amber-400" />
                Send Personal Notification to {inspectedUser.user.username}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={directNoticeTitle}
                  onChange={(e) => setDirectNoticeTitle(e.target.value)}
                  placeholder="Notice Title"
                  className="px-3 py-2 rounded-lg bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs"
                />
                <input
                  type="text"
                  required
                  value={directNoticeMsg}
                  onChange={(e) => setDirectNoticeMsg(e.target.value)}
                  placeholder="Personal message to this player..."
                  className="sm:col-span-2 px-3 py-2 rounded-lg bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" /> Send Personal Notice
              </button>
            </form>

            {inspectedUser.recentMatches.length > 0 && (
              <div className="space-y-2 text-xs">
                <div className="font-bold text-slate-900 dark:text-white">
                  Recent Matches ({inspectedUser.recentMatches.length})
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {inspectedUser.recentMatches.map((m) => (
                    <div
                      key={m.id}
                      className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#13244A] flex items-center justify-between"
                    >
                      <span>
                        <strong>{m.gameTitle}</strong> ·{' '}
                        {m.players.map((p) => `${p.username} (${p.score})`).join(' vs ')}
                      </span>
                      <span className="font-mono text-slate-400">{m.durationSec}s</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
