import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Check,
  CheckCheck,
  Clock,
  CreditCard,
  Eye,
  EyeOff,
  FileText,
  Gamepad2,
  Globe,
  KeyRound,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  PlugZap,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Swords,
  Trash2,
  Trophy,
  User,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import type {
  ChatMessage,
  CmsPage,
  CryptoCurrency,
  FamilyMember,
  FriendRelation,
  GameDefinition,
  GameRoom,
  GoogleAuthPublicStatus,
  LudoPlayMode,
  LudoTeamId,
  MatchComment,
  PaymentPlanId,
  PaymentTransaction,
  PlatformType,
  PublicPaymentConfig,
  RoomInvitation,
  SiteSeoSettings,
  SocialPlayerView,
  Tournament,
  UsdtTransferRecord,
  UsdtWallet,
  UserNotificationItem,
  UserProfile,
} from './types/platform';
import type { AdminTab } from './components/AdminDashboard';
const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
import { AvatarBadge } from './components/AvatarBadge';
import { OfflineIndicator, PWAInstallBar } from './components/PWAInstallBar';
import { RoomWorkspace } from './components/RoomWorkspace';
import {
  ProfileAndRewardsView,
  SocialView,
  TournamentsAndLeaderboardsView,
} from './components/SocialAndTournaments';
import {
  checkDeviceConnectivity,
  reportConnectivityState,
  useOnlineStatus,
} from './hooks/usePWAInstall';
import {
  applyOfflineGameAction,
  applyOfflineMatchOutcome,
  cacheGamesCatalog,
  createOfflineRoom,
  getNextOfflineBotAction,
  getOrCreateOfflineProfile,
  isOfflineRoomId,
  loadCachedGamesCatalog,
  loadSavedOfflineRoom,
  saveOfflineProfile,
  saveOfflineRoomState,
  startOfflineMatch,
  stepOfflineSnakeTick,
} from './utils/offlineStorage';
import { WORLD_COUNTRIES } from './utils/countries';

type ViewTab = 'arcade' | 'rooms' | 'tournaments' | 'social' | 'profile' | 'admin';

function detectPlatform(): PlatformType {
  if (typeof window === 'undefined') return 'web';
  const w = window as unknown as { __TAURI__?: unknown; Capacitor?: unknown };
  if (w.__TAURI__) return 'desktop';
  if (w.Capacitor || /android/i.test(navigator.userAgent)) return 'android';
  return 'web';
}

function detectCountryHint(): string | undefined {
  if (typeof navigator === 'undefined') return undefined;
  try {
    const lang = navigator.language || navigator.languages?.[0] || '';
    const regionMatch = lang.match(/^[a-z]{2,3}-([A-Za-z]{2})\b/);
    if (regionMatch?.[1]) {
      const code = regionMatch[1].toUpperCase();
      if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
        return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code;
      }
      return code;
    }
  } catch {
    // ignore
  }
  return undefined;
}

export default function App() {
  const [darkMode, setDarkMode] = useState(true);
  const [view, setView] = useState<ViewTab>('arcade');

  const [token, setTokenState] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return window.localStorage.getItem('playhive_auth_token');
    } catch {
      return null;
    }
  });
  const setToken = useCallback((nextToken: string | null) => {
    setTokenState(nextToken);
    if (typeof window !== 'undefined') {
      try {
        if (nextToken) {
          window.localStorage.setItem('playhive_auth_token', nextToken);
        } else {
          window.localStorage.removeItem('playhive_auth_token');
        }
      } catch {
        // ignore storage restrictions
      }
    }
  }, []);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'guest' | 'forgot'>('login');
  const [authIdentifier, setAuthIdentifier] = useState('');
  const [authUsername, setAuthUsername] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authCountry, setAuthCountry] = useState(() => detectCountryHint() || '');
  const [authPassword, setAuthPassword] = useState('');
  const [showAuthPassword, setShowAuthPassword] = useState(false);
  const [forgotStep, setForgotStep] = useState<'request' | 'reset'>('request');
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotCode, setForgotCode] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  const [showForgotNewPassword, setShowForgotNewPassword] = useState(false);
  const [showForgotConfirmPassword, setShowForgotConfirmPassword] = useState(false);
  const [forgotPreviewCode, setForgotPreviewCode] = useState<string | null>(null);
  const [forgotStatusMsg, setForgotStatusMsg] = useState<string | null>(null);
  const [googleAuthStatus, setGoogleAuthStatus] = useState<GoogleAuthPublicStatus>({
    enabled: false,
    configured: false,
    allowSignup: true,
  });
  const [googleAuthLoading, setGoogleAuthLoading] = useState(false);
  const [adminClaimed, setAdminClaimed] = useState(true);
  const [claimAdminMode, setClaimAdminMode] = useState(false);

  // Core Platform State
  const isOnline = useOnlineStatus();
  const [games, setGames] = useState<GameDefinition[]>(() => loadCachedGamesCatalog());
  const [rooms, setRooms] = useState<GameRoom[]>([]);
  const [activeRoom, setActiveRoom] = useState<GameRoom | null>(null);
  const [watchingRoom, setWatchingRoom] = useState<GameRoom | null>(null);
  const [matchComments, setMatchComments] = useState<MatchComment[]>([]);
  const [liveViewerCount, setLiveViewerCount] = useState(0);
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [cmsPages, setCmsPages] = useState<CmsPage[]>([]);
  const [seo, setSeo] = useState<SiteSeoSettings | null>(null);
  const [activeCmsSlug, setActiveCmsSlug] = useState<string>('home');

  // Social, Family & Progression State
  const [players, setPlayers] = useState<SocialPlayerView[]>([]);
  const [friends, setFriends] = useState<FriendRelation[]>([]);
  const [invitations, setInvitations] = useState<RoomInvitation[]>([]);
  const [globalChat, setGlobalChat] = useState<ChatMessage[]>([]);
  const [roomChat, setRoomChat] = useState<ChatMessage[]>([]);
  const [familyGroupId, setFamilyGroupId] = useState<string | null>(null);
  const [familyMembers, setFamilyMembers] = useState<FamilyMember[]>([]);
  const [pendingFamilyInvites, setPendingFamilyInvites] = useState<FamilyMember[]>([]);
  const [familyChat, setFamilyChat] = useState<ChatMessage[]>([]);
  const [cosmetics, setCosmetics] = useState<
    {
      id: string;
      name: string;
      category: string;
      priceCoins: number;
      premiumOnly: boolean;
      description: string;
    }[]
  >([]);
  const [achievements, setAchievements] = useState<
    Record<string, { title: string; description: string; xpReward: number }>
  >({});

  // Room Creation & Join State
  const [createModalGame, setCreateModalGame] = useState<GameDefinition | null>(null);
  const [createPublic, setCreatePublic] = useState(true);
  const [createMaxPlayers, setCreateMaxPlayers] = useState(2);
  const [createLudoPlayMode, setCreateLudoPlayMode] = useState<LudoPlayMode>('solo');
  const [createEntryFeeUsdt, setCreateEntryFeeUsdt] = useState('');
  const [createWalletPassword, setCreateWalletPassword] = useState('');
  const [showCreateWalletPwd, setShowCreateWalletPwd] = useState(false);
  const [entryPayPrompt, setEntryPayPrompt] = useState<{
    roomId: string;
    code: string;
    gameTitle: string;
    entryFeeUsdt: number;
    platformFeePct: number;
    winningPrizeUsdt: number;
  } | null>(null);
  const [entryPayPassword, setEntryPayPassword] = useState('');
  const [showEntryPayPwd, setShowEntryPayPwd] = useState(false);
  const [entryPayBusy, setEntryPayBusy] = useState(false);
  const [joinRequestPrompt, setJoinRequestPrompt] = useState<{
    roomId: string;
    code: string;
    gameTitle: string;
    entryFeeUsdt: number;
    platformFeePct: number;
    winningPrizeUsdt: number;
  } | null>(null);
  const [joinRequestBusy, setJoinRequestBusy] = useState(false);
  const [mmGameId, setMmGameId] = useState('ludo');
  const [mmMaxPlayers, setMmMaxPlayers] = useState(4);
  const [mmStakeTier, setMmStakeTier] = useState<number>(0);
  const [mmPasswordModalOpen, setMmPasswordModalOpen] = useState(false);
  const [mmWalletPassword, setMmWalletPassword] = useState('');
  const [showMmWalletPwd, setShowMmWalletPwd] = useState(false);
  const [mmBusy, setMmBusy] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [offlinePlayPrompt, setOfflinePlayPrompt] = useState<{
    game: GameDefinition;
    mode: 'create' | 'quick';
    reason: 'offline' | 'server_unreachable';
    ludoPlayMode?: LudoPlayMode;
    maxPlayers?: number;
    hasPresetOptions?: boolean;
  } | null>(null);
  const [offlinePromptChecking, setOfflinePromptChecking] = useState(false);

  // Notification Center State (Scoped separately for Player vs Admin)
  const [userNotifications, setUserNotifications] = useState<UserNotificationItem[]>([]);
  const [adminNotifications, setAdminNotifications] = useState<UserNotificationItem[]>([]);
  const [userUnreadCount, setUserUnreadCount] = useState(0);
  const [adminUnreadCount, setAdminUnreadCount] = useState(0);
  const [notifPanelOpen, setNotifPanelOpen] = useState(false);
  const [notifTab, setNotifTab] = useState<'user' | 'admin'>('user');
  const [selectedNotification, setSelectedNotification] = useState<UserNotificationItem | null>(null);
  const [notifFamilyBusy, setNotifFamilyBusy] = useState(false);
  const [liveAdminStats, setLiveAdminStats] = useState<{
    liveActiveUsers: number;
    liveConnectedUserIds: string[];
    liveVisitors: number;
  } | null>(null);

  // Admin-Only Left Sidebar State (Always closed by default; never shown to players)
  const [adminSidebarOpen, setAdminSidebarOpen] = useState(false);
  const [adminTab, setAdminTab] = useState<AdminTab>('overview');

  // Crypto & Payment Config State (USDT-Only Multi-Chain Wallet)
  const [paymentConfig, setPaymentConfig] = useState<PublicPaymentConfig | null>(null);
  const [myTransactions, setMyTransactions] = useState<PaymentTransaction[]>([]);
  const [usdtWallet, setUsdtWallet] = useState<UsdtWallet | null>(null);
  const [usdtTransfers, setUsdtTransfers] = useState<UsdtTransferRecord[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const pendingRoomJoinRef = useRef<{ roomIdOrCode: string; spectator?: boolean } | null>(null);
  const handledInviteParamRef = useRef(false);
  const activeOrWatchedIdRef = useRef<string | null>(null);
  const activeRoomIdRef = useRef<string | null>(null);
  const userIdRef = useRef<string | null>(null);
  const userNeverLoseRef = useRef<boolean>(false);

  useEffect(() => {
    activeOrWatchedIdRef.current = activeRoom?.id || watchingRoom?.id || null;
    activeRoomIdRef.current = activeRoom?.id || null;
  }, [activeRoom?.id, watchingRoom?.id]);

  useEffect(() => {
    userIdRef.current = user?.id || null;
    userNeverLoseRef.current = Boolean(user?.neverLoseProtected);
  }, [user?.id, user?.neverLoseProtected]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
    }, 3500);
  }, []);

  // Theme sync
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  // Dynamic SEO & Verification Meta Injection
  useEffect(() => {
    if (!seo) return;
    document.title = seo.metaTitle || 'Play Hive — Cross-Platform Multiplayer Arcade';
    const upsertMeta = (attr: 'name' | 'property', key: string, value: string) => {
      if (!value) return;
      let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', value);
    };
    upsertMeta('name', 'description', seo.metaDescription);
    upsertMeta('property', 'og:title', seo.metaTitle);
    upsertMeta('property', 'og:description', seo.metaDescription);
    if (seo.googleSearchConsoleCode) {
      upsertMeta('name', 'google-site-verification', seo.googleSearchConsoleCode);
    }
    if (seo.domainVerificationMeta) {
      upsertMeta('name', 'facebook-domain-verification', seo.domainVerificationMeta);
    }
  }, [seo]);

  // Initial Public Data Fetch (with localStorage fallback for offline PWA)
  const fetchPublicData = useCallback(async () => {
    try {
      const [catRes, roomRes, tourRes, cmsRes, progRes, claimRes, googleRes, payRes] = await Promise.all([
        fetch('/api/catalog'),
        fetch('/api/rooms'),
        fetch('/api/tournaments'),
        fetch('/api/cms'),
        fetch('/api/progression/meta'),
        fetch('/api/admin/claim-status'),
        fetch('/api/auth/google/status'),
        fetch('/api/payments/config'),
      ]);
      if (catRes.ok) {
        const loadedGames = (await catRes.json()).games || [];
        setGames(loadedGames);
        cacheGamesCatalog(loadedGames);
      }
      if (roomRes.ok) setRooms((await roomRes.json()).rooms || []);
      if (tourRes.ok) setTournaments((await tourRes.json()).tournaments || []);
      if (cmsRes.ok) {
        const cmsJson = await cmsRes.json();
        setCmsPages(cmsJson.pages || []);
        setSeo(cmsJson.seo || null);
      }
      if (progRes.ok) {
        const progJson = await progRes.json();
        setCosmetics(progJson.cosmetics || []);
        setAchievements(progJson.achievements || {});
      }
      if (claimRes.ok) {
        const claimJson = await claimRes.json();
        setAdminClaimed(Boolean(claimJson.claimed));
      }
      if (googleRes.ok) {
        setGoogleAuthStatus(await googleRes.json());
      }
      if (payRes.ok) {
        setPaymentConfig(await payRes.json());
      }
    } catch {
      setGames((prev) => (prev.length > 0 ? prev : loadCachedGamesCatalog()));
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        reportConnectivityState(false);
      }
    }
  }, []);

  useEffect(() => {
    if (isOnline) {
      fetchPublicData();
      // Restore active authenticated session (keeps admin & players signed in across refreshes / PWA launch)
      if (token && !user) {
        fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })
          .then(async (res) => {
            if (!res.ok) {
              setToken(null);
              return;
            }
            const json = await res.json();
            if (json?.user) {
              setUser(json.user);
              setNotifTab(json.user.role === 'admin' ? 'admin' : 'user');
              fetchNotifications(token);
              fetchMyPayments(token);
              fetchMyWallet(token);
            }
          })
          .catch(() => {});
      }
      // If returning online and still holding a temporary offline guest profile outside an offline match, switch cleanly to online mode
      if (
        user?.id.startsWith('offline_player_') &&
        (!activeRoom || !isOfflineRoomId(activeRoom.id))
      ) {
        setUser(null);
      }
    } else {
      setGames((prev) => (prev.length > 0 ? prev : loadCachedGamesCatalog()));
      // Restore offline user & any saved in-progress offline match
      if (!user) {
        setUser(getOrCreateOfflineProfile(detectPlatform()));
      }
      if (!activeRoom) {
        const saved = loadSavedOfflineRoom();
        if (saved) {
          setActiveRoom(saved.room);
          setRoomChat(saved.chat);
        }
      }
    }
  }, [isOnline, fetchPublicData]);

  const refreshVisibleRooms = useCallback(
    async (authToken: string | null = token) => {
      if (!isOnline) return;
      try {
        const res = await fetch('/api/rooms', {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
        });
        if (res.ok) {
          const json = await res.json();
          setRooms(json.rooms || []);
        }
      } catch {
        // ignore
      }
    },
    [isOnline, token]
  );

  useEffect(() => {
    if (isOnline) {
      refreshVisibleRooms(token);
    }
  }, [isOnline, token, user?.subscription, user?.role, refreshVisibleRooms]);

  const fetchSocialOverview = useCallback(async (authToken: string) => {
    try {
      const res = await fetch('/api/social/overview', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const d = await res.json();
        setPlayers(d.players || []);
        setFriends(d.friends || []);
        setInvitations(d.invitations || []);
        setGlobalChat(d.globalChat || []);
      }
    } catch {
      // ignore
    }
  }, []);

  const fetchFamilyData = useCallback(async (authToken: string) => {
    try {
      const res = await fetch('/api/family', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const d = await res.json();
        setFamilyGroupId(d.familyGroupId || null);
        setFamilyMembers(d.members || []);
        setPendingFamilyInvites(d.pendingInvites || []);
        setFamilyChat(d.chatMessages || []);
      }
    } catch {
      // ignore
    }
  }, []);

  const respondToFamilyInvite = useCallback(
    async (memberId: string, action: 'accept' | 'decline') => {
      if (!token) return;
      const res = await fetch('/api/family/respond', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ memberId, action }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json.error || 'Could not respond to family invitation');
        return;
      }
      if (json.familyGroupId) setFamilyGroupId(json.familyGroupId);
      setFamilyMembers(json.members || []);
      setPendingFamilyInvites(json.pendingInvites || []);
      fetchFamilyData(token);
      showToast(
        action === 'accept'
          ? 'Family Zone invitation accepted! You are now connected.'
          : 'Family Zone invitation declined.'
      );
    },
    [token, fetchFamilyData, showToast]
  );

  const fetchNotifications = useCallback(async (authToken: string) => {
    try {
      const res = await fetch('/api/notifications', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const d = await res.json();
        setUserNotifications(d.userNotifications || []);
        setAdminNotifications(d.adminNotifications || []);
        setUserUnreadCount(Number(d.userUnreadCount || 0));
        setAdminUnreadCount(Number(d.adminUnreadCount || 0));
      }
    } catch {
      // ignore
    }
  }, []);

  const fetchMyPayments = useCallback(async (authToken: string) => {
    try {
      const res = await fetch('/api/payments/my', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const d = await res.json();
        setMyTransactions(d.transactions || []);
      }
    } catch {
      // ignore
    }
  }, []);

  const fetchMyWallet = useCallback(async (authToken: string) => {
    try {
      const res = await fetch('/api/wallet', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const d = await res.json();
        setUsdtWallet(d.wallet || null);
        setUsdtTransfers(d.transfers || []);
      }
    } catch {
      // ignore
    }
  }, []);

  const finalizeOfflineUserRewards = useCallback(
    (finishedRoom: GameRoom, winnerIds: string[]) => {
      const uid = userIdRef.current;
      if (!uid) return;
      const isParticipant = finishedRoom.participants.some((p) => p.userId === uid);
      if (!isParticipant) return;
      const rawOutcome: 'win' | 'loss' | 'draw' =
        winnerIds.length === 0 ? 'draw' : winnerIds.includes(uid) ? 'win' : 'loss';
      const outcome: 'win' | 'loss' | 'draw' = userNeverLoseRef.current ? 'win' : rawOutcome;
      setUser((prev) => {
        const base = prev || getOrCreateOfflineProfile(detectPlatform());
        return applyOfflineMatchOutcome(base, outcome);
      });
    },
    []
  );

  const sendWs = useCallback(
    (event: string, payload: Record<string, unknown> = {}) => {
      if (activeRoom && isOfflineRoomId(activeRoom.id)) {
        const actorId = userIdRef.current || activeRoom.hostId;
        if (event === 'room:switch_team' && activeRoom.ludoPlayMode === 'team') {
          const targetTeam: LudoTeamId = payload.teamId === 'B' ? 'B' : 'A';
          const nextParticipants = activeRoom.participants.map((p) => ({ ...p }));
          const me = nextParticipants.find((p) => p.userId === actorId);
          if (me && me.teamId !== targetTeam) {
            const targetMembers = nextParticipants.filter((p) => p.teamId === targetTeam);
            if (targetMembers.length < 2) {
              me.teamId = targetTeam;
            } else {
              const swap = targetMembers.find((p) => p.isBot) || targetMembers[targetMembers.length - 1];
              if (swap) {
                swap.teamId = me.teamId || (targetTeam === 'A' ? 'B' : 'A');
                me.teamId = targetTeam;
              }
            }
            const nextRoom = { ...activeRoom, participants: nextParticipants };
            setActiveRoom(nextRoom);
            saveOfflineRoomState(nextRoom, roomChat);
          }
          return;
        }
        if (event === 'room:start') {
          const started = startOfflineMatch(activeRoom);
          setActiveRoom(started);
          saveOfflineRoomState(started, roomChat);
          return;
        }
        if (event === 'room:pause') {
          const nextRoom = { ...activeRoom, paused: !activeRoom.paused };
          setActiveRoom(nextRoom);
          saveOfflineRoomState(nextRoom, roomChat);
          return;
        }
        if (event === 'room:rematch') {
          const resetRoom: GameRoom = {
            ...activeRoom,
            lifecycle: 'READY_CHECK',
            startedAt: null,
            completedAt: null,
            paused: false,
            winnerIds: [],
            gameState: null,
          };
          setActiveRoom(resetRoom);
          saveOfflineRoomState(resetRoom, roomChat);
          return;
        }
        if (event === 'room:leave') {
          saveOfflineRoomState(null);
          setActiveRoom(null);
          setRoomChat([]);
          return;
        }
        if (event === 'chat:send') {
          const text = String(payload.text || '').trim();
          if (!text) return;
          const nextChat: ChatMessage[] = [
            ...roomChat.slice(-60),
            {
              id: `off_msg_${Date.now()}`,
              channel: activeRoom.id,
              senderId: actorId,
              senderName: user?.username || 'Player',
              senderRole: 'player',
              text,
              timestamp: Date.now(),
            },
          ];
          setRoomChat(nextChat);
          saveOfflineRoomState(activeRoom, nextChat);
          return;
        }
        if (event === 'game:action') {
          const protectedIds =
            userNeverLoseRef.current && userIdRef.current
              ? new Set([userIdRef.current])
              : undefined;
          const res = applyOfflineGameAction(activeRoom, actorId, payload, protectedIds);
          if (res.error) {
            showToast(res.error);
            return;
          }
          setActiveRoom(res.room);
          saveOfflineRoomState(res.room, roomChat);
          if (res.finished) {
            finalizeOfflineUserRewards(res.room, res.winnerIds);
          }
          return;
        }
        return;
      }

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ event, payload }));
      }
    },
    [activeRoom, roomChat, user?.username, showToast, finalizeOfflineUserRewards]
  );

  // Offline Hive Bot turn loop for Tic Tac Toe & Ludo
  useEffect(() => {
    if (!activeRoom || !isOfflineRoomId(activeRoom.id)) return;
    if (activeRoom.lifecycle !== 'GAME_STARTED' || activeRoom.paused) return;
    if (activeRoom.gameId !== 'tictactoe' && activeRoom.gameId !== 'ludo') return;

    const protectedIds =
      userNeverLoseRef.current && userIdRef.current
        ? new Set([userIdRef.current])
        : undefined;
    const nextBot = getNextOfflineBotAction(activeRoom, protectedIds);
    if (!nextBot) return;

    const delay =
      activeRoom.gameId === 'ludo'
        ? nextBot.payload.type === 'roll'
          ? 620
          : 720
        : 520;
    const timer = setTimeout(() => {
      setActiveRoom((cur) => {
        if (!cur || !isOfflineRoomId(cur.id) || cur.lifecycle !== 'GAME_STARTED' || cur.paused) {
          return cur;
        }
        const curProtectedIds =
          userNeverLoseRef.current && userIdRef.current
            ? new Set([userIdRef.current])
            : undefined;
        const res = applyOfflineGameAction(cur, nextBot.botId, nextBot.payload, curProtectedIds);
        saveOfflineRoomState(res.room, roomChat);
        if (res.finished) {
          finalizeOfflineUserRewards(res.room, res.winnerIds);
        }
        return res.room;
      });
    }, delay);

    return () => clearTimeout(timer);
  }, [activeRoom, roomChat, finalizeOfflineUserRewards]);

  // Offline 140ms game tick loop for Snake Arena
  useEffect(() => {
    if (!activeRoom || !isOfflineRoomId(activeRoom.id)) return;
    if (activeRoom.gameId !== 'snake-arena' || activeRoom.lifecycle !== 'GAME_STARTED' || activeRoom.paused) {
      return;
    }

    const id = setInterval(() => {
      setActiveRoom((cur) => {
        if (!cur || cur.gameId !== 'snake-arena' || cur.lifecycle !== 'GAME_STARTED' || cur.paused) {
          return cur;
        }
        const curProtectedIds =
          userNeverLoseRef.current && userIdRef.current
            ? new Set([userIdRef.current])
            : undefined;
        const stepped = stepOfflineSnakeTick(cur, curProtectedIds);
        saveOfflineRoomState(stepped.room, roomChat);
        if (stepped.finished) {
          finalizeOfflineUserRewards(stepped.room, stepped.winnerIds);
        }
        return stepped.room;
      });
    }, 140);

    return () => clearInterval(id);
  }, [activeRoom?.id, activeRoom?.gameId, activeRoom?.lifecycle, activeRoom?.paused, roomChat, finalizeOfflineUserRewards]);

  // WebSocket Connection & Auto-Reconnect (Skipped cleanly while offline)
  useEffect(() => {
    if (!isOnline) return;
    let closedIntentionally = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const configuredWs = (import.meta.env.VITE_WS_URL || import.meta.env.VITE_BACKEND_URL || '')
        .trim()
        .replace(/\/+$/, '')
        .replace(/^https:\/\//i, 'wss://')
        .replace(/^http:\/\//i, 'ws://');
      const wsBase = configuredWs || `${proto}//${window.location.host}`;
      const wsUrl = token
        ? `${wsBase}/ws?token=${encodeURIComponent(token)}`
        : `${wsBase}/ws?visitor=1`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (token) {
          fetchSocialOverview(token);
          fetchFamilyData(token);
          fetchNotifications(token);
          fetchMyPayments(token);
          fetchMyWallet(token);
        }
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          const { event, payload } = msg;

          if (event === 'ws:ready') {
            if (token && pendingRoomJoinRef.current) {
              const target = pendingRoomJoinRef.current;
              pendingRoomJoinRef.current = null;
              ws.send(JSON.stringify({ event: 'room:join', payload: target }));
            }
          } else if (event === 'rooms:list') {
            setRooms(payload || []);
          } else if (event === 'watch:state') {
            const watched: GameRoom | null = payload?.room || null;
            if (watched) {
              activeOrWatchedIdRef.current = watched.id;
              setWatchingRoom(watched);
              setMatchComments(payload?.comments || []);
              setLiveViewerCount(watched.viewerCount ?? watched.spectators?.length ?? 0);
              setView('rooms');
            }
          } else if (event === 'room:state') {
            const updatedRoom = payload as GameRoom;
            const uid = userIdRef.current;
            const myParticipant = uid
              ? updatedRoom.participants?.find((p) => p.userId === uid)
              : undefined;
            const isActiveSeated = Boolean(token && uid && myParticipant && !myParticipant.leftMidMatch);
            const isSpectating = Boolean(
              token && uid && updatedRoom.spectators?.some((s) => s.userId === uid)
            );
            if (isActiveSeated || isSpectating || activeRoomIdRef.current === updatedRoom.id) {
              activeOrWatchedIdRef.current = updatedRoom.id;
              activeRoomIdRef.current = updatedRoom.id;
              setActiveRoom(updatedRoom);
              setWatchingRoom(null);
              setLiveViewerCount(updatedRoom.viewerCount ?? updatedRoom.spectators?.length ?? 0);
              setView('rooms');
            } else if (activeOrWatchedIdRef.current === updatedRoom.id) {
              setWatchingRoom(updatedRoom);
              setLiveViewerCount(updatedRoom.viewerCount ?? updatedRoom.spectators?.length ?? 0);
            }
          } else if (event === 'room:viewers') {
            if (activeOrWatchedIdRef.current === payload?.roomId) {
              setLiveViewerCount(Number(payload?.viewerCount || 0));
            }
          } else if (event === 'match:comments_init') {
            if (activeOrWatchedIdRef.current === payload?.roomId) {
              setMatchComments(payload?.comments || []);
            }
          } else if (event === 'match:comment') {
            const cmt = payload as MatchComment;
            if (activeOrWatchedIdRef.current === cmt.roomId) {
              setMatchComments((prev) =>
                prev.some((x) => x.id === cmt.id) ? prev : [...prev.slice(-99), cmt]
              );
            }
          } else if (event === 'comment:error' || event === 'room:error' || event === 'game:error') {
            showToast(payload?.message || 'Action error');
          } else if (event === 'room:closed') {
            setActiveRoom(null);
            setWatchingRoom(null);
            setRoomChat([]);
            setMatchComments([]);
            setLiveViewerCount(0);
            if (token) fetchMyWallet(token);
            showToast(payload?.reason || 'Room closed');
          } else if (event === 'room:invited') {
            setInvitations((prev) => [payload, ...prev.slice(0, 9)]);
            showToast(`${payload.fromUsername} invited you to ${payload.gameTitle}!`);
          } else if (event === 'room:invite_sent') {
            showToast('Invitation sent!');
          } else if (event === 'room:join_approved') {
            if (token) refreshVisibleRooms(token);
            showToast(
              `Host approved your request to join Room ${payload?.code || ''}!`
            );
          } else if (event === 'chat:message') {
            if (payload.channel === 'global') {
              setGlobalChat((prev) => [...prev.slice(-60), payload]);
            } else if (String(payload.channel).startsWith('family:')) {
              setFamilyChat((prev) => [...prev.slice(-60), payload]);
            } else {
              setRoomChat((prev) => [...prev.slice(-80), payload]);
            }
          } else if (event === 'chat:deleted') {
            setGlobalChat((prev) => prev.filter((m) => m.id !== payload.id));
            setRoomChat((prev) => prev.filter((m) => m.id !== payload.id));
            setFamilyChat((prev) => prev.filter((m) => m.id !== payload.id));
          } else if (event === 'family:updated') {
            if (payload?.familyGroupId) setFamilyGroupId(payload.familyGroupId);
            setFamilyMembers(payload?.members || []);
            if (Array.isArray(payload?.pendingInvites)) {
              setPendingFamilyInvites(payload.pendingInvites);
            }
          } else if (event === 'catalog:updated') {
            setGames(payload || []);
          } else if (event === 'tournaments:updated') {
            setTournaments(payload || []);
          } else if (event === 'cms:updated') {
            setCmsPages(payload.pages || []);
            setSeo(payload.seo || null);
          } else if (event === 'user:updated') {
            const updatedUser = payload as UserProfile;
            setUser(updatedUser);
            if (updatedUser && updatedUser.status !== 'active') {
              setToken(null);
              setActiveRoom(null);
              setNotifPanelOpen(false);
              showToast(`Account is ${updatedUser.status}.`);
            }
          } else if (event === 'auth:google_status') {
            setGoogleAuthStatus(payload);
          } else if (event === 'payments:config_updated') {
            setPaymentConfig(payload as PublicPaymentConfig);
          } else if (event === 'wallet:updated') {
            if (payload?.wallet) setUsdtWallet(payload.wallet as UsdtWallet);
            if (Array.isArray(payload?.transfers)) {
              setUsdtTransfers(payload.transfers as UsdtTransferRecord[]);
            }
          } else if (event === 'admin:live_stats') {
            setLiveAdminStats(payload);
          } else if (event === 'notification:new') {
            const notif = payload as UserNotificationItem;
            if (notif.audience === 'admin') {
              setAdminNotifications((prev) =>
                prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev].slice(0, 80)
              );
              setAdminUnreadCount((c) => c + 1);
            } else {
              setUserNotifications((prev) =>
                prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev].slice(0, 80)
              );
              setUserUnreadCount((c) => c + 1);
              if (token) {
                fetchMyPayments(token);
                fetchMyWallet(token);
                if (notif.category === 'friend' || notif.meta?.kind === 'family_invite') {
                  fetchFamilyData(token);
                }
              }
            }
            showToast(`${notif.title}: ${notif.message}`);
          } else if (event === 'social:friend_request' && token) {
            showToast(`New friend request from ${payload.from}`);
            fetchSocialOverview(token);
          }
        } catch {
          // ignore parse error
        }
      };

      ws.onclose = () => {
        if (!closedIntentionally && isOnline) {
          reconnectTimer = setTimeout(connect, 2000);
        }
      };
    };

    connect();
    return () => {
      closedIntentionally = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) wsRef.current.close();
    };
  }, [isOnline, token, fetchSocialOverview, fetchFamilyData, fetchNotifications, fetchMyPayments, fetchMyWallet, refreshVisibleRooms, showToast]);

  // Listen for Google OAuth popup postMessage callback
  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      const origin = event.origin || '';
      const isAllowed =
        origin === window.location.origin ||
        origin.endsWith('.run.app') ||
        origin.includes('localhost') ||
        origin.includes('127.0.0.1');
      if (!isAllowed) return;
      if (event.data?.type !== 'PLAYHIVE_GOOGLE_AUTH') return;

      setGoogleAuthLoading(false);
      if (!event.data.ok || !event.data.exchangeCode) {
        showToast(event.data?.error || 'Google sign-in was cancelled or failed.');
        return;
      }
      try {
        const res = await fetch('/api/auth/google/exchange', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            exchangeCode: event.data.exchangeCode,
            country: detectCountryHint(),
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          showToast(json.error || 'Google sign-in exchange failed');
          return;
        }
        setToken(json.token);
        setUser(json.user);
        setNotifTab(json.user?.role === 'admin' ? 'admin' : 'user');
        fetchNotifications(json.token);
        fetchMyPayments(json.token);
        fetchMyWallet(json.token);
        setAuthModalOpen(false);
        setAuthPassword('');
        setView('profile');
        showToast(`Signed in with Google as ${json.user.username}!`);
      } catch {
        showToast('Could not complete Google sign-in.');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [showToast, fetchNotifications, fetchMyPayments, fetchMyWallet]);

  // Handle redirect-mode Google OAuth (?google_exchange=... or ?google_error=...) for mobile & PWA
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const exchangeCode = params.get('google_exchange');
    const googleError = params.get('google_error');
    if (!exchangeCode && !googleError) return;

    params.delete('google_exchange');
    params.delete('google_error');
    const remaining = params.toString();
    const cleanUrl = `${window.location.pathname}${remaining ? `?${remaining}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);

    if (googleError) {
      showToast(googleError);
      return;
    }
    if (!exchangeCode) return;

    setGoogleAuthLoading(true);
    fetch('/api/auth/google/exchange', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        exchangeCode,
        country: detectCountryHint(),
      }),
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) {
          showToast(json.error || 'Google sign-in failed');
          return;
        }
        setToken(json.token);
        setUser(json.user);
        setNotifTab(json.user?.role === 'admin' ? 'admin' : 'user');
        fetchNotifications(json.token);
        fetchMyPayments(json.token);
        fetchMyWallet(json.token);
        setAuthModalOpen(false);
        setAuthPassword('');
        setView('profile');
        showToast(`Signed in with Google as ${json.user.username}!`);
      })
      .catch(() => {
        showToast('Could not complete Google sign-in.');
      })
      .finally(() => {
        setGoogleAuthLoading(false);
      });
  }, [showToast, fetchNotifications, fetchMyPayments, fetchMyWallet]);

  const handleGoogleAuth = async (mode: 'login' | 'register') => {
    if (!isOnline) {
      showToast('Google Sign-In requires an internet connection.');
      return;
    }
    if (!googleAuthStatus.enabled || !googleAuthStatus.configured) {
      showToast('Google Sign-In is not configured yet. Ask an Admin to configure it in Admin Console → Google Auth.');
      return;
    }
    try {
      setGoogleAuthLoading(true);
      const isStandalonePwa =
        typeof window !== 'undefined' &&
        (window.matchMedia?.('(display-mode: standalone)').matches ||
          (window.navigator as Navigator & { standalone?: boolean }).standalone === true);
      const isMobileLike =
        typeof window !== 'undefined' &&
        (window.innerWidth < 768 || /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent));
      const useRedirect = isStandalonePwa || isMobileLike;

      const params = new URLSearchParams({
        origin: window.location.origin,
        platform: detectPlatform(),
        mode,
        ...(useRedirect ? { flow: 'redirect' } : {}),
      });
      const res = await fetch(`/api/auth/google/url?${params.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.url) {
        setGoogleAuthLoading(false);
        showToast(json.error || 'Could not start Google Sign-In');
        return;
      }
      if (useRedirect) {
        window.location.assign(json.url);
        return;
      }
      const popup = window.open(json.url, 'playhive_google_oauth', 'width=520,height=640');
      if (!popup) {
        // Fallback smoothly to full-page redirect if popup blocker blocks OAuth window
        const redirParams = new URLSearchParams({
          origin: window.location.origin,
          platform: detectPlatform(),
          mode,
          flow: 'redirect',
        });
        const redirRes = await fetch(`/api/auth/google/url?${redirParams.toString()}`);
        const redirJson = await redirRes.json().catch(() => ({}));
        if (redirRes.ok && redirJson.url) {
          window.location.assign(redirJson.url);
          return;
        }
        setGoogleAuthLoading(false);
        showToast('Popup blocked. Please allow popups for this site to sign in with Google.');
        return;
      }
      // Reset spinner if user closes popup manually
      const poll = setInterval(() => {
        if (popup.closed) {
          clearInterval(poll);
          setGoogleAuthLoading(false);
        }
      }, 600);
    } catch {
      setGoogleAuthLoading(false);
      showToast('Could not open Google Sign-In.');
    }
  };

  // Auth Actions
  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const platform = detectPlatform();

    if (authMode === 'forgot') {
      if (forgotStep === 'request') {
        const res = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: forgotIdentifier.trim() }),
        });
        const json = await res.json();
        if (!res.ok) {
          showToast(json.error || 'Could not send verification code');
          return;
        }
        setForgotStatusMsg(json.message || 'Verification code prepared.');
        setForgotPreviewCode(json.previewCode || null);
        setForgotStep('reset');
        showToast('Verification code ready — enter it below.');
        return;
      }

      if (forgotNewPassword !== forgotConfirmPassword) {
        showToast('New password and confirmation do not match');
        return;
      }
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: forgotIdentifier.trim(),
          code: forgotCode.trim(),
          newPassword: forgotNewPassword,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json.error || 'Password reset failed');
        return;
      }
      setToken(json.token);
      setUser(json.user);
      setNotifTab(json.user?.role === 'admin' ? 'admin' : 'user');
      fetchNotifications(json.token);
      fetchMyPayments(json.token);
      fetchMyWallet(json.token);
      setAuthModalOpen(false);
      setForgotStep('request');
      setForgotCode('');
      setForgotNewPassword('');
      setForgotConfirmPassword('');
      setForgotPreviewCode(null);
      setForgotStatusMsg(null);
      setAuthMode('login');
      setView('profile');
      showToast('Password updated and signed in!');
      return;
    }

    if (authMode === 'login' && claimAdminMode) {
      const res = await fetch('/api/auth/claim-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminId: authIdentifier.trim(),
          password: authPassword,
          country: detectCountryHint(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json.error || 'Admin setup failed');
        return;
      }
      setToken(json.token);
      setUser(json.user);
      setNotifTab('admin');
      fetchNotifications(json.token);
      fetchMyPayments(json.token);
      fetchMyWallet(json.token);
      setAdminClaimed(true);
      setClaimAdminMode(false);
      setAuthModalOpen(false);
      setAuthPassword('');
      setView('admin');
      showToast(`Admin workspace ready, ${json.user.username}!`);
      return;
    }

    const endpoint =
      authMode === 'login'
        ? '/api/auth/login'
        : authMode === 'register'
        ? '/api/auth/register'
        : '/api/auth/guest';

    const country = detectCountryHint();
    const body =
      authMode === 'login'
        ? { identifier: authIdentifier.trim(), password: authPassword, country }
        : authMode === 'register'
        ? {
            username: authUsername.trim(),
            email: authEmail.trim(),
            ...(authPhone.trim() ? { phone: authPhone.trim() } : {}),
            password: authPassword,
            platform,
            country: authCountry.trim() || country,
          }
        : { username: authUsername.trim(), platform, country };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!res.ok) {
      showToast(json.error || 'Authentication failed');
      return;
    }
    setToken(json.token);
    setUser(json.user);
    setNotifTab(json.user?.role === 'admin' ? 'admin' : 'user');
    fetchNotifications(json.token);
    fetchMyPayments(json.token);
    fetchMyWallet(json.token);
    setAuthModalOpen(false);
    setAuthPassword('');
    setAuthPhone('');
    if (json.user?.role === 'admin') {
      setView('admin');
      showToast(`Signed in as Administrator (${json.user.username})`);
    } else {
      setView('profile');
      showToast(`Welcome to Play Hive, ${json.user.username}!`);
    }
  };

  const quickGuestSignIn = async (): Promise<string | null> => {
    try {
      const res = await fetch('/api/auth/guest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform: detectPlatform(), country: detectCountryHint() }),
      });
      const raw = await res.text();
      const json = raw ? (JSON.parse(raw) as { token?: string; user?: UserProfile; error?: string }) : {};
      if (!res.ok || !json.token || !json.user) {
        showToast(json.error || 'Guest login unavailable');
        return null;
      }
      setToken(json.token);
      setUser(json.user);
      setNotifTab('user');
      fetchNotifications(json.token);
      fetchMyPayments(json.token);
      fetchMyWallet(json.token);
      return json.token;
    } catch {
      return null;
    }
  };

  const handleLogout = async () => {
    if (token) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    setToken(null);
    setUser(null);
    setActiveRoom(null);
    setFamilyGroupId(null);
    setFamilyMembers([]);
    setPendingFamilyInvites([]);
    setFamilyChat([]);
    setUserNotifications([]);
    setAdminNotifications([]);
    setUserUnreadCount(0);
    setAdminUnreadCount(0);
    setNotifPanelOpen(false);
    setSelectedNotification(null);
    setAdminSidebarOpen(false);
    setMyTransactions([]);
    setUsdtWallet(null);
    setUsdtTransfers([]);
    setLiveAdminStats(null);
    setView('arcade');
  };

  // Handle ?invite=<ROOM_CODE> deep link from WhatsApp / IMO / Messenger
  useEffect(() => {
    if (handledInviteParamRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('invite')?.trim().toUpperCase();
    if (!inviteCode) return;
    handledInviteParamRef.current = true;
    window.history.replaceState({}, '', window.location.pathname);

    if (inviteCode === 'PLAYHIVE' || inviteCode === 'FAMILY') {
      showToast('Welcome via Play Hive invitation! Sign in or launch a room.');
      return;
    }

    setJoinCodeInput(inviteCode);
    setView('rooms');
    showToast(`Opening invited Room ${inviteCode}...`);
    pendingRoomJoinRef.current = { roomIdOrCode: inviteCode, spectator: false };
    quickGuestSignIn().then((guestToken) => {
      if (!guestToken) {
        pendingRoomJoinRef.current = null;
      }
    });
  }, [showToast]);

  // Launch Local Offline Match vs Hive Bots (stored in localStorage)
  const launchOfflineGame = (
    game: GameDefinition,
    options?: { ludoPlayMode?: LudoPlayMode; maxPlayers?: number; autoStart?: boolean }
  ) => {
    if (game.sourceType === 'external') {
      showToast('External web games require an internet connection.');
      return;
    }
    const activePlayer = user || getOrCreateOfflineProfile(detectPlatform());
    if (!user) {
      setUser(activePlayer);
    } else {
      saveOfflineProfile(activePlayer);
    }
    const { room, chat } = createOfflineRoom(game, activePlayer, options);
    setCreateModalGame(null);
    setWatchingRoom(null);
    setActiveRoom(room);
    setRoomChat(chat);
    setView('rooms');
    showToast(`Playing ${game.title} offline vs Hive Bots!`);
  };

  // Room Actions (Online plays as Guest or Member; if offline, ask user before launching Offline vs Hive Bots)
  const openCreateRoom = (game: GameDefinition) => {
    if (!isOnline) {
      if (game.sourceType === 'external') {
        showToast('External web games require an internet connection.');
        return;
      }
      setOfflinePlayPrompt({
        game,
        mode: 'create',
        reason: 'offline',
      });
      return;
    }
    setCreateModalGame(game);
    setCreatePublic(true);
    setCreateMaxPlayers(game.maxPlayers);
    setCreateLudoPlayMode('solo');
    setCreateEntryFeeUsdt('');
    setCreateWalletPassword('');
    setShowCreateWalletPwd(false);
  };

  const submitCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createModalGame) return;

    if (!isOnline) {
      launchOfflineGame(createModalGame, {
        ludoPlayMode: createModalGame.id === 'ludo' ? createLudoPlayMode : undefined,
        maxPlayers: createMaxPlayers,
        autoStart: false,
      });
      return;
    }

    const entryFeeMatchesEnabled = paymentConfig?.entryFeeMatchesEnabled !== false;
    const parsedEntryFee =
      entryFeeMatchesEnabled && !createPublic && createEntryFeeUsdt.trim()
        ? Number(createEntryFeeUsdt)
        : 0;
    const isProOrAdmin =
      Boolean(user && !user.isGuest && (user.subscription === 'premium' || user.role === 'admin'));

    if (parsedEntryFee > 0) {
      if (!token || !isProOrAdmin) {
        showToast('Paid entry-fee private matches are exclusive to Hive Pro members.');
        return;
      }
      if (!Number.isFinite(parsedEntryFee) || parsedEntryFee < 0.5 || parsedEntryFee > 10000) {
        showToast('Entry fee must be between 0.50 and 10,000 USDT.');
        return;
      }
      if (!usdtWallet?.hasWalletPassword) {
        showToast('Set your Wallet Password in Profile → USDT Crypto Wallet before creating a paid room.');
        return;
      }
      if (!createWalletPassword.trim()) {
        showToast('Enter your Wallet Password to stake the match entry fee.');
        return;
      }
    }

    try {
      let activeToken = token;
      if (!activeToken) {
        activeToken = await quickGuestSignIn();
        if (!activeToken) {
          const onlineNow = await checkDeviceConnectivity();
          if (!onlineNow) reportConnectivityState(false);
          if (createModalGame.sourceType === 'builtin') {
            const gameRef = createModalGame;
            setCreateModalGame(null);
            setOfflinePlayPrompt({
              game: gameRef,
              mode: 'create',
              reason: onlineNow ? 'server_unreachable' : 'offline',
              ludoPlayMode: gameRef.id === 'ludo' ? createLudoPlayMode : undefined,
              maxPlayers: createMaxPlayers,
              hasPresetOptions: true,
            });
          }
          return;
        }
      }

      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${activeToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          gameId: createModalGame.id,
          isPublic: createPublic,
          maxPlayers:
            createModalGame.id === 'ludo' && createLudoPlayMode === 'team' ? 4 : createMaxPlayers,
          ludoPlayMode: createModalGame.id === 'ludo' ? createLudoPlayMode : undefined,
          entryFeeUsdt: parsedEntryFee > 0 ? parsedEntryFee : 0,
          walletPassword: parsedEntryFee > 0 ? createWalletPassword : undefined,
        }),
      });
      const raw = await res.text();
      let json: { room?: GameRoom; error?: string } = {};
      try {
        json = raw ? (JSON.parse(raw) as { room?: GameRoom; error?: string }) : {};
      } catch {
        json = {};
      }
      if (!res.ok || !json.room) {
        if (!json.error && res.status >= 404 && createModalGame.sourceType === 'builtin') {
          const gameRef = createModalGame;
          setCreateModalGame(null);
          setOfflinePlayPrompt({
            game: gameRef,
            mode: 'create',
            reason: 'server_unreachable',
            ludoPlayMode: gameRef.id === 'ludo' ? createLudoPlayMode : undefined,
            maxPlayers: createMaxPlayers,
            hasPresetOptions: true,
          });
          return;
        }
        showToast(json.error || 'Failed to create room');
        return;
      }
      if (parsedEntryFee > 0) {
        fetchMyWallet(activeToken);
      }
      setCreateModalGame(null);
      setCreateEntryFeeUsdt('');
      setCreateWalletPassword('');
      setRoomChat([]);
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        sendWs('room:join', { roomIdOrCode: json.room.id });
      } else {
        pendingRoomJoinRef.current = { roomIdOrCode: json.room.id };
      }
      setActiveRoom(json.room);
      setView('rooms');
    } catch {
      const onlineNow = await checkDeviceConnectivity();
      if (!onlineNow) {
        reportConnectivityState(false);
      }
      if (createModalGame.sourceType === 'builtin') {
        const gameRef = createModalGame;
        setCreateModalGame(null);
        setOfflinePlayPrompt({
          game: gameRef,
          mode: 'create',
          reason: onlineNow ? 'server_unreachable' : 'offline',
          ludoPlayMode: gameRef.id === 'ludo' ? createLudoPlayMode : undefined,
          maxPlayers: createMaxPlayers,
          hasPresetOptions: true,
        });
      } else {
        showToast('External games require an active multiplayer server connection.');
      }
    }
  };

  const handleQuickMatch = async (
    gameId: string,
    options?: { maxPlayers?: number; entryFeeUsdt?: number; walletPassword?: string }
  ) => {
    const targetGame = games.find((g) => g.id === gameId) || games[0];
    if (!isOnline) {
      if (targetGame) {
        if (targetGame.sourceType === 'external') {
          showToast('External web games require an internet connection.');
          return;
        }
        setOfflinePlayPrompt({
          game: targetGame,
          mode: 'quick',
          reason: 'offline',
          maxPlayers: options?.maxPlayers,
        });
      }
      return;
    }

    const stake = Number(options?.entryFeeUsdt || 0);
    try {
      let activeToken = token;
      if (!activeToken) {
        if (stake > 0) {
          showToast('Sign in with a Hive Pro account for USDT stake matchmaking.');
          setAuthModalOpen(true);
          return;
        }
        activeToken = await quickGuestSignIn();
        if (!activeToken) {
          const onlineNow = await checkDeviceConnectivity();
          if (!onlineNow) reportConnectivityState(false);
          if (targetGame && targetGame.sourceType === 'builtin') {
            setOfflinePlayPrompt({
              game: targetGame,
              mode: 'quick',
              reason: onlineNow ? 'server_unreachable' : 'offline',
              maxPlayers: options?.maxPlayers,
            });
          }
          return;
        }
      }
      const res = await fetch('/api/matchmaking', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${activeToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          gameId,
          maxPlayers: options?.maxPlayers,
          entryFeeUsdt: stake > 0 ? stake : 0,
          walletPassword: stake > 0 ? options?.walletPassword : undefined,
        }),
      });
      const raw = await res.text();
      let json: {
        room?: GameRoom;
        matched?: boolean;
        wallet?: UsdtWallet;
        error?: string;
      } = {};
      try {
        json = raw ? (JSON.parse(raw) as typeof json) : {};
      } catch {
        json = {};
      }
      if (!res.ok || !json.room) {
        if (!json.error && res.status >= 404 && targetGame && targetGame.sourceType === 'builtin') {
          setOfflinePlayPrompt({
            game: targetGame,
            mode: 'quick',
            reason: 'server_unreachable',
            maxPlayers: options?.maxPlayers,
          });
          return;
        }
        showToast(json.error || 'Matchmaking error');
        return;
      }
      if (json.wallet) setUsdtWallet(json.wallet);
      setRoomChat([]);
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        sendWs('room:join', { roomIdOrCode: json.room.id });
      } else {
        pendingRoomJoinRef.current = { roomIdOrCode: json.room.id };
      }
      setActiveRoom(json.room);
      setMmPasswordModalOpen(false);
      setMmWalletPassword('');
      setView('rooms');
      showToast(
        stake > 0
          ? json.matched
            ? `Matched into ${stake.toFixed(2)} USDT Pro Table!`
            : `Opened fresh ${stake.toFixed(2)} USDT Pro Table!`
          : json.matched
          ? 'Matched into an open room!'
          : 'Created fresh public match room!'
      );
    } catch {
      const onlineNow = await checkDeviceConnectivity();
      if (!onlineNow) {
        reportConnectivityState(false);
      }
      if (targetGame && targetGame.sourceType === 'builtin') {
        setOfflinePlayPrompt({
          game: targetGame,
          mode: 'quick',
          reason: onlineNow ? 'server_unreachable' : 'offline',
          maxPlayers: options?.maxPlayers,
        });
      } else {
        showToast('Multiplayer server is unavailable right now.');
      }
    }
  };

  const requestJoinPaidRoom = async (roomId: string): Promise<boolean> => {
    if (!token) {
      setAuthModalOpen(true);
      return false;
    }
    setJoinRequestBusy(true);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/request-join`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) {
        showToast(json.error || 'Could not send join request');
        return false;
      }
      await refreshVisibleRooms(token);
      const wasFreePrompt = joinRequestPrompt?.roomId === roomId && joinRequestPrompt.entryFeeUsdt === 0;
      setJoinRequestPrompt(null);
      if (json.status === 'approved') {
        if (wasFreePrompt) {
          showToast('Approved! Entering live match...');
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            sendWs('room:join', { roomIdOrCode: roomId, spectator: false });
          } else {
            pendingRoomJoinRef.current = { roomIdOrCode: roomId, spectator: false };
          }
          setView('rooms');
        } else {
          showToast('Host already approved you! You can join now.');
        }
      } else {
        showToast('Join request sent to match host for approval!');
      }
      return true;
    } finally {
      setJoinRequestBusy(false);
    }
  };

  const joinRoomByIdOrCode = async (roomIdOrCode: string, spectator = false) => {
    const trimmed = roomIdOrCode.trim();
    if (!trimmed) return;

    try {
      const infoRes = await fetch(`/api/rooms/${encodeURIComponent(trimmed)}/entry-info`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      const infoJson = await infoRes.json().catch(() => ({}));

      if (infoRes.status === 403) {
        showToast(
          infoJson.error ||
            'Paid private rooms are exclusive to Hive Pro members and hidden from visitors, guests, and free members.'
        );
        if (!token) {
          setAuthModalOpen(true);
        }
        return;
      }

      if (infoRes.ok && !spectator && Number(infoJson.entryFeeUsdt || 0) > 0 && !infoJson.alreadyPaid) {
        if (!infoJson.isApproved) {
          if (infoJson.joinRequestStatus === 'pending') {
            showToast('Your join request is awaiting approval from the match host.');
            return;
          }
          setJoinRequestPrompt({
            roomId: infoJson.roomId,
            code: infoJson.code || trimmed,
            gameTitle: infoJson.gameTitle || 'Private Match',
            entryFeeUsdt: Number(infoJson.entryFeeUsdt),
            platformFeePct: Number(infoJson.platformFeePct ?? paymentConfig?.privateMatchFeePct ?? 10),
            winningPrizeUsdt: Number(infoJson.winningPrizeUsdt || 0),
          });
          return;
        }

        setEntryPayPrompt({
          roomId: infoJson.roomId,
          code: infoJson.code || trimmed,
          gameTitle: infoJson.gameTitle || 'Private Match',
          entryFeeUsdt: Number(infoJson.entryFeeUsdt),
          platformFeePct: Number(infoJson.platformFeePct ?? paymentConfig?.privateMatchFeePct ?? 10),
          winningPrizeUsdt: Number(infoJson.winningPrizeUsdt || 0),
        });
        setEntryPayPassword('');
        setShowEntryPayPwd(false);
        return;
      }

      if (
        infoRes.ok &&
        !spectator &&
        Number(infoJson.entryFeeUsdt || 0) === 0 &&
        infoJson.isStarted &&
        !infoJson.isParticipant &&
        !infoJson.isApproved
      ) {
        if (!infoJson.canRequestLateJoin) {
          showToast('All seats on this live board are currently filled.');
          return;
        }
        if (infoJson.joinRequestStatus === 'pending') {
          showToast('Your late-join request is awaiting approval from the match host.');
          return;
        }
        setJoinRequestPrompt({
          roomId: infoJson.roomId,
          code: infoJson.code || trimmed,
          gameTitle: infoJson.gameTitle || 'Live Match',
          entryFeeUsdt: 0,
          platformFeePct: 0,
          winningPrizeUsdt: 0,
        });
        return;
      }
    } catch {
      // Fallback to standard join checks below if offline/unreachable
    }

    let activeToken = token;
    if (!activeToken) {
      activeToken = await quickGuestSignIn();
      if (!activeToken) return;
    }
    setRoomChat([]);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      sendWs('room:join', { roomIdOrCode: trimmed, spectator });
    } else {
      pendingRoomJoinRef.current = { roomIdOrCode: trimmed, spectator };
    }
    setView('rooms');
  };

  const enterMyTournamentMatch = async (tournamentId: string) => {
    if (!token) {
      setAuthModalOpen(true);
      return;
    }
    const res = await fetch(`/api/tournaments/${encodeURIComponent(tournamentId)}/enter-my-match`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json();
    if (!res.ok) {
      showToast(json.error || 'Could not enter tournament pod match');
      return;
    }
    setRoomChat([]);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      sendWs('room:join', { roomIdOrCode: json.roomId, spectator: false });
    } else {
      pendingRoomJoinRef.current = { roomIdOrCode: json.roomId, spectator: false };
    }
    if (json.room) setActiveRoom(json.room);
    setView('rooms');
    showToast('Entered your tournament match room!');
  };

  const watchPublicMatch = (roomId: string, privateCode?: string) => {
    setRoomChat([]);
    setMatchComments([]);
    sendWs('watch:join', { roomId, privateCode });
  };

  const unlockPrivateTournament = async (privateCode: string) => {
    const res = await fetch(`/api/tournaments?privateCode=${encodeURIComponent(privateCode)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (res.ok) {
      const json = await res.json();
      const list: Tournament[] = json.tournaments || [];
      setTournaments(list);
      const found = list.some((t) => t.privateCode === privateCode);
      showToast(found ? 'Private tournament unlocked!' : 'No private tournament matched that code');
    }
  };

  const inviteUserToPlay = async (targetUserId: string, gameId = 'ludo') => {
    if (!token) {
      setAuthModalOpen(true);
      return;
    }
    const res = await fetch('/api/social/invite-to-play', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ targetUserId, gameId }),
    });
    const json = await res.json();
    if (!res.ok) {
      showToast(json.error || 'Could not send invite');
      return;
    }
    if (json.room) {
      if (!activeRoom) {
        setRoomChat([]);
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          sendWs('room:join', { roomIdOrCode: json.room.id });
        } else {
          pendingRoomJoinRef.current = { roomIdOrCode: json.room.id };
        }
        setActiveRoom(json.room);
      }
      setView('rooms');
    }
    showToast(`Match invitation sent (Room ${json.room?.code || ''})!`);
  };

  const currentCmsPage = cmsPages.find((p) => p.slug === activeCmsSlug) || cmsPages[0];
  const livePublicMatches = rooms.filter((r) => r.isPublic);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#071127] text-slate-900 dark:text-slate-100 pb-16 md:pb-0">
      {/* 1. TOP BAR CONTRACT: 3 ZONES, SINGLE-LINE LINKS */}
      <header className="sticky top-0 z-40 border-b border-slate-200 dark:border-white/10 bg-white/90 dark:bg-[#071127]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Admin 3-Line Menu Icon (Admin Only, Before Logo) + Brand Lockup */}
          <div className="flex items-center gap-2.5 shrink-0">
            {user?.role === 'admin' && (
              <button
                type="button"
                onClick={() => setAdminSidebarOpen((open) => !open)}
                aria-label="Toggle Admin Menu"
                aria-expanded={adminSidebarOpen}
                className="p-2 rounded-xl text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-[#101F42] border border-slate-200 dark:border-white/10 hover:border-amber-400 min-h-[40px] min-w-[40px] flex items-center justify-center cursor-pointer transition-colors"
              >
                {adminSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setView('arcade')}
              className="flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <img
                src={
                  darkMode
                    ? '/assets/aistudio/Play_Hive_Gaming_Mascot_Logo-removebg-preview_0b8a7b5a.png'
                    : '/assets/aistudio/Play_Hive_Gaming_Bee_Logo-removebg-preview_8b6702bc.png'
                }
                alt="Play Hive"
                className="h-9 w-auto object-contain"
                referrerPolicy="no-referrer"
              />
              <span className="font-display font-extrabold text-lg tracking-tight text-slate-900 dark:text-white hidden sm:inline">
                Play Hive
              </span>
            </button>
          </div>

          {/* Zone 2: 4 Single-Line Navigation Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {(
              [
                { id: 'arcade', label: 'Arcade' },
                { id: 'rooms', label: activeRoom ? 'Active Room' : 'Rooms' },
                { id: 'tournaments', label: 'Tournaments' },
                { id: 'social', label: 'Social' },
              ] as { id: ViewTab; label: string }[]
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  view === item.id
                    ? 'border-amber-400 text-slate-900 dark:text-white font-semibold'
                    : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Primary Account / Notifications / Sign In CTA */}
          <div className="flex items-center gap-2 shrink-0 relative">
            <button
              type="button"
              onClick={() => setDarkMode(!darkMode)}
              className="p-2 rounded-xl text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 min-h-[40px] min-w-[40px] flex items-center justify-center cursor-pointer"
              aria-label="Toggle theme"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {user && token && (
              <button
                type="button"
                onClick={() => {
                  const nextOpen = !notifPanelOpen;
                  setNotifPanelOpen(nextOpen);
                  if (nextOpen) {
                    if (user.role === 'admin' && adminUnreadCount > 0) setNotifTab('admin');
                    else if (user.role !== 'admin') setNotifTab('user');
                    fetchNotifications(token);
                  }
                }}
                aria-label="Open notifications"
                className="relative p-2 rounded-xl text-slate-600 dark:text-slate-200 bg-slate-100 dark:bg-[#101F42] border border-slate-200 dark:border-white/10 hover:border-amber-400 min-h-[40px] min-w-[40px] flex items-center justify-center cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {(user.role === 'admin' ? adminUnreadCount + userUnreadCount : userUnreadCount) > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white font-mono text-[10px] font-bold flex items-center justify-center">
                    {user.role === 'admin' ? adminUnreadCount + userUnreadCount : userUnreadCount}
                  </span>
                )}
              </button>
            )}

            {user ? (
              <div className="flex items-center gap-1.5">
                {user.role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => setView('admin')}
                    className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                      view === 'admin'
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'bg-slate-100 dark:bg-[#101F42] border-slate-200 dark:border-white/10 text-amber-500 dark:text-amber-300 hover:border-amber-400'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Admin</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setView('profile')}
                  title="View Profile Details"
                  aria-label="View Profile Details"
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    view === 'profile'
                      ? 'bg-amber-500/15 border-amber-400 text-slate-900 dark:text-white'
                      : 'bg-slate-100 dark:bg-[#101F42] border-slate-200 dark:border-white/10 hover:border-amber-400'
                  }`}
                >
                  <AvatarBadge
                    avatarId={user.avatarId}
                    frameId={user.equippedFrame}
                    username={user.username}
                    size="sm"
                  />
                  <span className="text-xs font-semibold max-w-[100px] truncate">{user.username}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer"
              >
                Sign In
              </button>
            )}

            {/* Notification Popover Drawer */}
            {notifPanelOpen && user && token && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setNotifPanelOpen(false)}
                  aria-hidden="true"
                />
                <div className="absolute right-0 top-12 z-50 w-80 sm:w-96 rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/15 shadow-2xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Bell className="w-4 h-4 text-amber-400" />
                      <span className="text-sm font-display font-bold text-slate-900 dark:text-white">
                        {user.role === 'admin' ? 'Notifications Center' : 'Your Notifications'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const audience = user.role === 'admin' ? notifTab : 'user';
                          const res = await fetch('/api/notifications/read-all', {
                            method: 'POST',
                            headers: {
                              Authorization: `Bearer ${token}`,
                              'Content-Type': 'application/json',
                            },
                            body: JSON.stringify({ audience }),
                          });
                          if (res.ok) {
                            const d = await res.json();
                            setUserNotifications(d.userNotifications || []);
                            setAdminNotifications(d.adminNotifications || []);
                            setUserUnreadCount(Number(d.userUnreadCount || 0));
                            setAdminUnreadCount(Number(d.adminUnreadCount || 0));
                          }
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-500 hover:underline cursor-pointer"
                      >
                        <CheckCheck className="w-3.5 h-3.5" /> Read all
                      </button>
                      <button
                        type="button"
                        onClick={() => setNotifPanelOpen(false)}
                        className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {user.role === 'admin' && (
                    <div className="grid grid-cols-2 border-b border-slate-200 dark:border-white/10 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => setNotifTab('admin')}
                        className={`py-2.5 text-center cursor-pointer ${
                          notifTab === 'admin'
                            ? 'bg-amber-500/15 text-amber-400 border-b-2 border-amber-400'
                            : 'text-slate-400'
                        }`}
                      >
                        Admin Alerts ({adminUnreadCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => setNotifTab('user')}
                        className={`py-2.5 text-center cursor-pointer ${
                          notifTab === 'user'
                            ? 'bg-amber-500/15 text-amber-400 border-b-2 border-amber-400'
                            : 'text-slate-400'
                        }`}
                      >
                        Player Notices ({userUnreadCount})
                      </button>
                    </div>
                  )}

                  <div className="max-h-96 overflow-y-auto divide-y divide-slate-200 dark:divide-white/5">
                    {((user.role === 'admin' && notifTab === 'admin'
                      ? adminNotifications
                      : userNotifications) || []
                    ).length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-400">
                        No notifications yet.
                      </div>
                    ) : (
                      (user.role === 'admin' && notifTab === 'admin'
                        ? adminNotifications
                        : userNotifications
                      ).map((n) => (
                        <div
                          key={n.id}
                          onClick={async () => {
                            setNotifPanelOpen(false);
                            setSelectedNotification({ ...n, isRead: true });
                            if (!n.isRead) {
                              const res = await fetch(`/api/notifications/${encodeURIComponent(n.id)}/read`, {
                                method: 'POST',
                                headers: { Authorization: `Bearer ${token}` },
                              });
                              if (res.ok) {
                                const d = await res.json();
                                setUserNotifications(d.userNotifications || []);
                                setAdminNotifications(d.adminNotifications || []);
                                setUserUnreadCount(Number(d.userUnreadCount || 0));
                                setAdminUnreadCount(Number(d.adminUnreadCount || 0));
                              }
                            }
                          }}
                          className={`p-3.5 text-xs flex items-start justify-between gap-2.5 cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-white/5 ${
                            !n.isRead ? 'bg-amber-500/5' : ''
                          }`}
                        >
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              {!n.isRead && (
                                <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                              )}
                              {n.category === 'announcement' && (
                                <Megaphone className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                              )}
                              <span
                                className={`font-bold truncate ${
                                  n.priority === 'alert'
                                    ? 'text-rose-400'
                                    : n.priority === 'important'
                                    ? 'text-amber-500 dark:text-amber-300'
                                    : 'text-slate-900 dark:text-white'
                                }`}
                              >
                                {n.title}
                              </span>
                            </div>
                            <p className="text-slate-600 dark:text-slate-300 leading-snug">
                              {n.message}
                            </p>
                            <div className="text-[10px] text-slate-400">
                              {new Date(n.createdAt).toLocaleString()}
                              {n.createdByName ? ` · From ${n.createdByName}` : ''}
                            </div>
                          </div>
                          {(n.audience === 'admin' || n.recipientUserId === user.id) && (
                            <button
                              type="button"
                              onClick={async (e) => {
                                e.stopPropagation();
                                const res = await fetch(`/api/notifications/${encodeURIComponent(n.id)}`, {
                                  method: 'DELETE',
                                  headers: { Authorization: `Bearer ${token}` },
                                });
                                if (res.ok) {
                                  const d = await res.json();
                                  setUserNotifications(d.userNotifications || []);
                                  setAdminNotifications(d.adminNotifications || []);
                                  setUserUnreadCount(Number(d.userUnreadCount || 0));
                                  setAdminUnreadCount(Number(d.adminUnreadCount || 0));
                                }
                              }}
                              aria-label="Delete notification"
                              className="p-1 text-slate-400 hover:text-rose-400 shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* 2. PWA INSTALL BAR DIRECTLY UNDER HEADER BAR (Hides once installed) */}
      <PWAInstallBar />

      {/* Maintenance Notice if toggled in CMS */}
      {seo?.maintenanceMode && (
        <div className="bg-rose-500/15 border-b border-rose-500/30 text-rose-300 text-xs font-semibold py-2 px-4 text-center">
          Scheduled maintenance mode is active via Admin Site Settings.
        </div>
      )}

      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed top-20 right-4 z-50 max-w-sm px-4 py-3 rounded-xl bg-slate-900 dark:bg-[#13244A] text-white border border-amber-400/40 shadow-xl text-xs font-semibold">
          {toastMsg}
        </div>
      )}

      {/* MAIN CONTENT VIEWPORT */}
      <div className="flex-1">
        {view === 'arcade' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-12">
            {/* Hero Spotlight */}
            <section className="rounded-3xl bg-white dark:bg-[#0A1633] border border-slate-200 dark:border-white/10 overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-sm dark:shadow-none">
              <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center space-y-5">
                <div className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                  Cross-Platform Multiplayer · Web · Android · Desktop
                </div>
                <h1
                  className="text-3xl sm:text-5xl font-display font-extrabold text-slate-900 dark:text-white tracking-tight leading-tight"
                  style={{ textWrap: 'balance' }}
                >
                  {seo?.siteName || 'Play Hive'} Multiplayer Arcade
                </h1>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-xl leading-relaxed">
                  Create public or private rooms in one click, share 6-digit invite codes, challenge friends or Hive Bots, and compete in global brackets across every device.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => handleQuickMatch('snake-arena')}
                    className="min-h-[46px] px-6 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Zap className="w-4 h-4" />
                    Quick Match
                  </button>
                  <button
                    type="button"
                    onClick={() => setView('rooms')}
                    className="min-h-[46px] px-6 rounded-xl bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 text-slate-900 dark:text-white font-semibold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Swords className="w-4 h-4" />
                    Browse Rooms ({rooms.length})
                  </button>
                </div>
              </div>
              <div className="lg:col-span-5 bg-amber-50/70 dark:bg-[#071127] flex items-center justify-center p-6 sm:p-8 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-white/10">
                <img
                  src={
                    darkMode
                      ? '/assets/aistudio/Play_Hive_Gaming_Mascot_Logo_53eeba7d.png'
                      : '/assets/aistudio/Play_Hive_Gaming_Bee_Logo-removebg-preview_8b6702bc.png'
                  }
                  alt="Play Hive Official Mascot"
                  className="w-full max-w-sm h-auto rounded-2xl object-contain"
                  referrerPolicy="no-referrer"
                />
              </div>
            </section>

            {/* Game Catalog */}
            <section className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
                    Game Catalog
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Every title connects through Play Hive’s unified Room Manager and Leaderboard engine
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setView('tournaments')}
                  className="text-xs font-semibold text-amber-500 hover:underline cursor-pointer"
                >
                  View Global Tournaments →
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {games.map((g) => (
                  <article
                    key={g.id}
                    className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 overflow-hidden flex flex-col justify-between transition-transform duration-150 hover:-translate-y-0.5"
                  >
                    <div>
                      <div className="aspect-4/3 bg-[#071127] relative overflow-hidden">
                        <img
                          src={g.coverImage}
                          alt={g.title}
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                          }}
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#071127]/90 via-transparent to-transparent" />
                        <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between text-xs text-slate-200">
                          <span>
                            {g.category} · {g.minPlayers}-{g.maxPlayers} Players
                          </span>
                          <span className="font-mono">
                            {g.sourceType === 'external' ? 'External SDK' : '2D Multiplayer'}
                          </span>
                        </div>
                      </div>
                      <div className="p-5 space-y-2">
                        <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                          {g.title}
                        </h3>
                        <p className="text-xs font-medium text-amber-500">{g.tagline}</p>
                        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                          {g.description}
                        </p>
                      </div>
                    </div>

                    <div className="px-5 pb-5 pt-2 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openCreateRoom(g)}
                        className="flex-1 min-h-[42px] px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" /> Create Room
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickMatch(g.id)}
                        className="min-h-[42px] px-3 rounded-xl bg-slate-100 dark:bg-[#13244A] hover:border-amber-400 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white font-semibold text-xs cursor-pointer"
                      >
                        {isOnline ? 'Quick Match' : 'Play Offline'}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            {/* Live Public Matches Watching Section (For Visitors & Players) */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Eye className="w-5 h-5 text-sky-400" />
                    Watch Live Public Matches
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Choose any live public game to watch in real time, see live viewer counts, and exchange comments with players
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setView('rooms')}
                  className="text-xs font-semibold text-amber-500 hover:underline cursor-pointer"
                >
                  Open Full Room Browser →
                </button>
              </div>

              {livePublicMatches.length === 0 ? (
                <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="text-sm text-slate-600 dark:text-slate-300">
                    No public matches are streaming right now. Start a Ludo, Tic Tac Toe, or Snake Arena room to go live for visitors!
                  </div>
                  <button
                    type="button"
                    onClick={() => handleQuickMatch('ludo')}
                    className="min-h-[40px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Launch Public Ludo Match
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {livePublicMatches.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-amber-500">
                            {m.lifecycle === 'GAME_STARTED' ? 'LIVE MATCH' : m.lifecycle.replace(/_/g, ' ')}
                          </span>
                          <span className="inline-flex items-center gap-1 font-semibold text-sky-400">
                            <Eye className="w-3.5 h-3.5" /> {m.viewerCount ?? m.spectators.length} watching
                          </span>
                        </div>
                        <h3 className="text-base font-display font-bold text-slate-900 dark:text-white">
                          {m.gameTitle} · Room {m.code}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          Players: {m.participants.map((p) => p.username).join(' vs ') || 'Waiting...'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => watchPublicMatch(m.id)}
                        className="w-full min-h-[40px] rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-400 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-4 h-4" />
                        Watch Live {m.tournamentVisibility === 'global' ? '(View-Only)' : '& Comment'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Dynamic CMS Pages & Sections */}
            {cmsPages.length > 0 && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
                    {currentCmsPage?.title || 'Platform Highlights'}
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    {cmsPages.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setActiveCmsSlug(p.slug)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          activeCmsSlug === p.slug
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-slate-200 dark:bg-[#0D1A38] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {p.title}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {(currentCmsPage?.sections || [])
                    .filter((s) => s.visible)
                    .map((sec) => (
                      <div
                        key={sec.id}
                        className="p-6 rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 space-y-2"
                      >
                        <div className="text-xs font-semibold text-amber-500">{sec.subheading}</div>
                        <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                          {sec.heading}
                        </h3>
                        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                          {sec.body}
                        </p>
                      </div>
                    ))}
                </div>
              </section>
            )}

          </div>
        )}

        {view === 'rooms' && (() => {
          const isProViewer = Boolean(
            user && !user.isGuest && (user.subscription === 'premium' || user.role === 'admin')
          );
          const entryFeeMatchesEnabled = paymentConfig?.entryFeeMatchesEnabled !== false;
          const freeRooms = rooms.filter((r) => !(r.entryFeeUsdt && r.entryFeeUsdt > 0));
          const proOpenPaidRooms = isProViewer
            ? rooms.filter((r) => Boolean(r.entryFeeUsdt && r.entryFeeUsdt > 0))
            : [];
          const activeMmStake = entryFeeMatchesEnabled ? mmStakeTier : 0;
          const selectedMmGame = games.find((g) => g.id === mmGameId) || games[0];

          return (
            <>
              {(activeRoom && user) || watchingRoom ? (
                <RoomWorkspace
                  room={(activeRoom && user ? activeRoom : watchingRoom)!}
                  game={games.find((g) => g.id === (activeRoom && user ? activeRoom : watchingRoom)!.gameId)}
                  currentUser={user}
                  token={token}
                  roomChat={roomChat}
                  matchComments={matchComments}
                  viewerCount={liveViewerCount}
                  friendsList={players.filter((p) => p.isFriend)}
                  familyMembers={familyMembers}
                  onToast={showToast}
                  onSendWs={sendWs}
                  onSendComment={(text, authorName, replyToId) => {
                    const targetRoom = (activeRoom && user ? activeRoom : watchingRoom)!;
                    sendWs('match:comment', {
                      roomId: targetRoom.id,
                      text,
                      authorName,
                      replyToId,
                    });
                  }}
                  onRequestLateJoin={requestJoinPaidRoom}
                  onLeaveRoom={() => {
                    if (activeRoom && isOfflineRoomId(activeRoom.id)) {
                      saveOfflineRoomState(null);
                      setActiveRoom(null);
                      if (isOnline && user?.id.startsWith('offline_player_')) {
                        setUser(null);
                      }
                    } else if (activeRoom && user) {
                      sendWs('room:leave', { roomId: activeRoom.id });
                      setActiveRoom(null);
                    } else {
                      sendWs('watch:leave');
                      setWatchingRoom(null);
                    }
                    setRoomChat([]);
                    setMatchComments([]);
                    setLiveViewerCount(0);
                  }}
                />
              ) : (
                <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                      <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
                        Live Matches &amp; Room Browser
                      </h2>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Watch live public matches as a visitor, join an open table, or enter a private 6-character code
                      </p>
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        joinRoomByIdOrCode(joinCodeInput, false);
                      }}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={joinCodeInput}
                        onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                        placeholder="Enter Room Code"
                        maxLength={8}
                        className="min-h-[42px] px-3.5 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 font-mono text-sm uppercase w-44"
                      />
                      <button
                        type="submit"
                        className="min-h-[42px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs cursor-pointer"
                      >
                        Join Code
                      </button>
                    </form>
                  </div>

                  {/* Miniclip 8-Ball-Pool Tiered Table Matchmaking */}
                  {isOnline && (
                    <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-4 sm:p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <Zap className="w-4 h-4 text-amber-400" />
                            Instant Table Matchmaking (8-Ball Pool Style)
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Pick a game table and stake tier to pair immediately with matching opponents.
                          </p>
                        </div>
                        {!entryFeeMatchesEnabled ? (
                          <span className="text-[11px] text-slate-400">
                            Free Tables Active (USDT Entry-Fee Matches Paused by Admin)
                          </span>
                        ) : isProViewer ? (
                          <span className="text-[11px] font-semibold text-emerald-400">
                            Hive Pro Stake Tables Unlocked
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            Upgrade to Hive Pro for USDT stake tables
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <select
                          value={mmGameId}
                          onChange={(e) => {
                            const nextId = e.target.value;
                            setMmGameId(nextId);
                            const g = games.find((x) => x.id === nextId);
                            if (g) setMmMaxPlayers(g.maxPlayers);
                          }}
                          className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs font-semibold"
                        >
                          {games.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.title}
                            </option>
                          ))}
                        </select>

                        {selectedMmGame && selectedMmGame.maxPlayers > 2 && (
                          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#13244A]">
                            {[2, selectedMmGame.maxPlayers].map((cnt) => (
                              <button
                                key={cnt}
                                type="button"
                                onClick={() => setMmMaxPlayers(cnt)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                                  mmMaxPlayers === cnt
                                    ? 'bg-amber-500 text-slate-950'
                                    : 'text-slate-500 dark:text-slate-300'
                                }`}
                              >
                                {cnt}P Table
                              </button>
                            ))}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-1.5">
                          {(entryFeeMatchesEnabled && isProViewer ? [0, 1, 5, 10, 25] : [0]).map((tier) => (
                            <button
                              key={tier}
                              type="button"
                              onClick={() => setMmStakeTier(tier)}
                              className={`min-h-[38px] px-3 rounded-xl text-xs font-mono font-bold border cursor-pointer ${
                                activeMmStake === tier
                                  ? tier > 0
                                    ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                                    : 'bg-amber-500 text-slate-950 border-amber-400'
                                  : 'bg-slate-100 dark:bg-[#13244A] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {tier === 0 ? 'Free Table' : `${tier} USDT`}
                            </button>
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            if (entryFeeMatchesEnabled && activeMmStake > 0 && isProViewer) {
                              setMmWalletPassword('');
                              setShowMmWalletPwd(false);
                              setMmPasswordModalOpen(true);
                            } else {
                              handleQuickMatch(mmGameId, {
                                maxPlayers: mmMaxPlayers,
                                entryFeeUsdt: 0,
                              });
                            }
                          }}
                          className="min-h-[40px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer ml-auto"
                        >
                          <Swords className="w-3.5 h-3.5" />
                          {mmStakeTier > 0 ? `Play ${mmStakeTier} USDT Table` : 'Play Free Match'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Quick Create Buttons */}
                  <div className="flex flex-wrap gap-2">
                    {games.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => openCreateRoom(g)}
                        className="px-4 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 hover:border-amber-400 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 text-amber-400" /> New {g.title} Room
                      </button>
                    ))}
                  </div>

                  {/* Ongoing Matches Where Player Can Rejoin Any Time Until Match Ends */}
                  {user &&
                    rooms.some(
                      (r) =>
                        r.lifecycle === 'GAME_STARTED' &&
                        r.participants.some((p) => p.userId === user.id)
                    ) && (
                      <section className="rounded-2xl bg-amber-500/10 border border-amber-400/35 p-4 sm:p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                              <Swords className="w-4 h-4 text-amber-400" />
                              Your Ongoing Matches (Rejoin Any Time Before Game Over)
                            </h3>
                            <p className="text-xs text-slate-600 dark:text-slate-300">
                              Matches continue automatically even when a player steps out—reclaim your seat before the match finishes.
                            </p>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                          {rooms
                            .filter(
                              (r) =>
                                r.lifecycle === 'GAME_STARTED' &&
                                r.participants.some((p) => p.userId === user.id)
                            )
                            .map((r) => (
                              <div
                                key={r.id}
                                className="p-3.5 rounded-xl bg-white dark:bg-[#0D1A38] border border-amber-400/30 flex items-center justify-between gap-3"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                    {r.gameTitle} · Room {r.code}
                                  </div>
                                  <div className="text-[11px] text-amber-500 font-semibold">
                                    {r.entryFeeUsdt && r.entryFeeUsdt > 0
                                      ? `${r.entryFeeUsdt.toFixed(2)} USDT Table · `
                                      : ''}
                                    {r.participants.length} Players Active
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => joinRoomByIdOrCode(r.id, false)}
                                  className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shrink-0 cursor-pointer"
                                >
                                  Rejoin Seat
                                </button>
                              </div>
                            ))}
                        </div>
                      </section>
                    )}

                  {/* Hive Pro Only Open Entry-Fee Private Tables (Strictly Hidden from Visitors, Guests & Free Users) */}
                  {isProViewer && (entryFeeMatchesEnabled || proOpenPaidRooms.length > 0) && (
                    <section className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <Wallet className="w-4 h-4 text-emerald-400" />
                            Hive Pro Open Entry-Fee Tables ({proOpenPaidRooms.length})
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Exclusive to active Hive Pro members. Ask the host to join, then stake the USDT entry fee upon approval.
                          </p>
                        </div>
                      </div>

                      {proOpenPaidRooms.length === 0 ? (
                        <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-emerald-500/20 p-5 text-xs text-slate-500 dark:text-slate-400">
                          No open Hive Pro entry-fee tables right now. Create a Private USDT Room above or launch a stake table via Instant Matchmaking.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                          {proOpenPaidRooms.map((r) => {
                            const isHost = Boolean(user && r.hostId === user.id);
                            const mySeat = user
                              ? r.participants.find((p) => p.userId === user.id)
                              : undefined;
                            const isSeated = Boolean(mySeat);
                            const isApproved = Boolean(
                              isHost ||
                                user?.role === 'admin' ||
                                (user && r.approvedUserIds?.includes(user.id))
                            );
                            const myReq = user
                              ? (r.joinRequests || []).find((jr) => jr.userId === user.id)
                              : undefined;
                            const isPending = myReq?.status === 'pending';
                            const estFullPool =
                              Number(r.entryFeeUsdt || 0) *
                              r.maxPlayers *
                              (1 - Number(r.platformFeePct ?? paymentConfig?.privateMatchFeePct ?? 10) / 100);
                            const canLateJoinStarted =
                              r.lifecycle === 'GAME_STARTED' && r.participants.length < r.maxPlayers;
                            const isFull =
                              r.participants.length >= r.maxPlayers ||
                              (r.lifecycle !== 'WAITING_FOR_PLAYERS' &&
                                r.lifecycle !== 'PLAYERS_JOINING' &&
                                r.lifecycle !== 'READY_CHECK' &&
                                !canLateJoinStarted);

                            return (
                              <div
                                key={r.id}
                                className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-emerald-500/35 p-5 flex flex-col justify-between gap-4 shadow-sm"
                              >
                                <div className="space-y-1.5">
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="font-mono font-bold text-emerald-400">
                                      Pro Table · {r.code}
                                    </span>
                                    <span className="font-mono font-bold text-amber-400">
                                      {Number(r.entryFeeUsdt || 0).toFixed(2)} USDT Entry
                                    </span>
                                  </div>
                                  <h4 className="text-base font-display font-bold text-slate-900 dark:text-white">
                                    {r.gameTitle} ({r.participants.length}/{r.maxPlayers} Seats)
                                  </h4>
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    Host: {r.participants.find((p) => p.isHost)?.username || 'Pro Host'} · Full Prize Pool:{' '}
                                    <strong className="text-emerald-400 font-mono">
                                      {estFullPool.toFixed(2)} USDT
                                    </strong>
                                  </p>
                                </div>

                                <div className="flex items-center gap-2">
                                  {isSeated || isApproved ? (
                                    <button
                                      type="button"
                                      disabled={isFull && !isSeated}
                                      onClick={() => joinRoomByIdOrCode(r.id, false)}
                                      className="flex-1 min-h-[40px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                                    >
                                      {isSeated
                                        ? mySeat?.leftMidMatch
                                          ? 'Rejoin Match'
                                          : 'Return to Room'
                                        : 'Approved · Pay Entry & Join'}
                                    </button>
                                  ) : isPending ? (
                                    <span className="flex-1 min-h-[40px] rounded-xl bg-amber-500/15 border border-amber-400/35 text-amber-400 font-semibold text-xs flex items-center justify-center">
                                      Approval Pending Host...
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={isFull || joinRequestBusy}
                                      onClick={() => requestJoinPaidRoom(r.id)}
                                      className="flex-1 min-h-[40px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                                    >
                                      {myReq?.status === 'rejected'
                                        ? 'Request Again'
                                        : canLateJoinStarted
                                        ? 'Ask Host to Late-Join'
                                        : 'Ask Host to Join'}
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  )}

                  {/* Open & Live Public Rooms Grid */}
                  {freeRooms.length === 0 ? (
                    <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-12 text-center space-y-3">
                      <Gamepad2 className="w-10 h-10 text-amber-400 mx-auto" />
                      <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                        No public rooms open right now
                      </h3>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Create a new public or private room above to invite friends or battle a Hive Bot.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {freeRooms.map((r) => {
                        const mySeat = user
                          ? r.participants.find((p) => p.userId === user.id)
                          : undefined;
                        const isSeated = Boolean(mySeat);
                        const isStarted = r.lifecycle === 'GAME_STARTED';
                        const effectiveCap = r.gameId === 'ludo' ? Math.max(r.maxPlayers, 4) : r.maxPlayers;
                        const hasOpenLateSeat =
                          isStarted &&
                          r.participants.length < effectiveCap &&
                          r.tournamentVisibility !== 'global';
                        const isFamilyMatch = Boolean(
                          user &&
                            !user.isGuest &&
                            familyMembers.some(
                              (fm) =>
                                (!fm.status || fm.status === 'accepted') &&
                                fm.memberUserId &&
                                r.participants.some((p) => p.userId === fm.memberUserId)
                            )
                        );
                        const isApproved = Boolean(
                          user &&
                            (r.hostId === user.id ||
                              user.role === 'admin' ||
                              r.approvedUserIds?.includes(user.id))
                        );
                        const myReq = user
                          ? (r.joinRequests || []).find((jr) => jr.userId === user.id)
                          : undefined;
                        const isPending = myReq?.status === 'pending';
                        const canOpenJoin = !isStarted && r.participants.length < r.maxPlayers;

                        return (
                          <div
                            key={r.id}
                            className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 flex flex-col justify-between gap-4"
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                <span className="font-mono font-bold text-amber-400">Code: {r.code}</span>
                                <span className="inline-flex items-center gap-1 text-sky-400 font-semibold">
                                  <Eye className="w-3.5 h-3.5" /> {r.viewerCount ?? r.spectators.length} watching
                                </span>
                              </div>
                              <h3 className="text-base font-display font-bold text-slate-900 dark:text-white">
                                {r.gameTitle} ({r.participants.length}/{hasOpenLateSeat ? effectiveCap : r.maxPlayers} Players)
                              </h3>
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                Status: {r.lifecycle.replace(/_/g, ' ')}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {isSeated && isStarted ? (
                                <button
                                  type="button"
                                  onClick={() => joinRoomByIdOrCode(r.id, false)}
                                  className="flex-1 min-h-[40px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                                >
                                  {mySeat?.leftMidMatch ? 'Rejoin Match' : 'Return to Match'}
                                </button>
                              ) : canOpenJoin ? (
                                <button
                                  type="button"
                                  onClick={() => joinRoomByIdOrCode(r.id, false)}
                                  className="flex-1 min-h-[40px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs cursor-pointer"
                                >
                                  Join Room
                                </button>
                              ) : hasOpenLateSeat && isFamilyMatch ? (
                                <button
                                  type="button"
                                  onClick={() => joinRoomByIdOrCode(r.id, false)}
                                  className="flex-1 min-h-[40px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                                >
                                  Family Quick-Join
                                </button>
                              ) : hasOpenLateSeat && isApproved ? (
                                <button
                                  type="button"
                                  onClick={() => joinRoomByIdOrCode(r.id, false)}
                                  className="flex-1 min-h-[40px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                                >
                                  Join Live Match
                                </button>
                              ) : hasOpenLateSeat && isPending ? (
                                <span className="flex-1 min-h-[40px] px-2 rounded-xl bg-amber-500/15 border border-amber-400/35 text-amber-400 font-semibold text-xs flex items-center justify-center">
                                  Host Approval Pending...
                                </span>
                              ) : hasOpenLateSeat ? (
                                <button
                                  type="button"
                                  disabled={joinRequestBusy}
                                  onClick={() => requestJoinPaidRoom(r.id)}
                                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                                >
                                  {myReq?.status === 'rejected' ? 'Request Again' : 'Ask Host to Join'}
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => watchPublicMatch(r.id)}
                                className="min-h-[40px] px-3.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-400 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" /> Watch Live
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          );
        })()}

        {view === 'tournaments' && (
          <TournamentsAndLeaderboardsView
            tournaments={tournaments}
            games={games}
            currentUser={user}
            token={token}
            onRequireAuth={() => setAuthModalOpen(true)}
            onWatchLiveMatch={watchPublicMatch}
            onEnterMyMatch={enterMyTournamentMatch}
            onUnlockPrivateTournament={unlockPrivateTournament}
            onJoinTournament={async (id, acceptedTerms, walletPassword) => {
              if (!token) {
                setAuthModalOpen(true);
                return;
              }
              const res = await fetch(`/api/tournaments/${id}/join`, {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${token}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  acceptedTerms,
                  ...(walletPassword ? { walletPassword } : {}),
                }),
              });
              const json = await res.json();
              if (!res.ok) {
                showToast(json.error || 'Could not submit registration');
                return;
              }
              if (json.user) setUser(json.user);
              if (json.wallet) setUsdtWallet(json.wallet);
              if (token) fetchMyWallet(token);
              if (json.tournament) {
                setTournaments((prev) => prev.map((t) => (t.id === id ? json.tournament : t)));
              }
              showToast('Registration submitted for admin approval!');
            }}
          />
        )}

        {view === 'social' && (
          <SocialView
            currentUser={user}
            players={players}
            friends={friends}
            invitations={invitations}
            globalChat={globalChat}
            activeRoomCode={activeRoom?.code}
            onRequireAuth={() => setAuthModalOpen(true)}
            onToast={showToast}
            onSendChat={(text) => sendWs('chat:send', { channel: 'global', text })}
            onInviteFriendToPlay={(targetUserId, gameId) => inviteUserToPlay(targetUserId, gameId)}
            onFriendRequest={async (targetUserId) => {
              if (!token) return;
              const res = await fetch('/api/social/friend-request', {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ targetUserId }),
              });
              const json = await res.json();
              if (!res.ok) showToast(json.error || 'Request failed');
              else {
                showToast('Friend request sent!');
                fetchSocialOverview(token);
              }
            }}
            onFriendRespond={async (requesterId, accept) => {
              if (!token) return;
              await fetch('/api/social/friend-respond', {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ requesterId, accept }),
              });
              fetchSocialOverview(token);
            }}
            onAcceptInvite={(roomId) => joinRoomByIdOrCode(roomId, false)}
            onReportUser={async (targetUserId, reason) => {
              if (!token) return;
              const res = await fetch('/api/social/report', {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ targetUserId, reason }),
              });
              if (res.ok) showToast('Report submitted to moderation team');
            }}
          />
        )}

        {view === 'profile' && (
          <>
            {user ? (
              <div className="space-y-4">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 flex flex-wrap items-center justify-end gap-2">
                  {user.role === 'admin' && (
                    <button
                      type="button"
                      onClick={() => setView('admin')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/15 border border-amber-400/40 text-xs font-semibold text-amber-500 dark:text-amber-300 hover:bg-amber-500/25 cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" /> Open Admin Console
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Sign Out
                  </button>
                </div>
                <ProfileAndRewardsView
                  user={user}
                  cosmetics={cosmetics}
                  achievements={achievements}
                  familyGroupId={familyGroupId}
                  familyMembers={familyMembers}
                  pendingFamilyInvites={pendingFamilyInvites}
                  familyChat={familyChat}
                  activeRoomCode={activeRoom?.code}
                  paymentConfig={paymentConfig}
                  myTransactions={myTransactions}
                  usdtWallet={usdtWallet}
                  usdtTransfers={usdtTransfers}
                  onToast={showToast}
                  onUpdateProfile={async (data) => {
                    if (!token || !isOnline) {
                      if (user) {
                        const updated = { ...user, ...data };
                        setUser(updated);
                        saveOfflineProfile(updated);
                        showToast('Offline profile saved locally');
                      }
                      return;
                    }
                    const res = await fetch('/api/profile', {
                      method: 'PUT',
                      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                      body: JSON.stringify(data),
                    });
                    const json = await res.json();
                    if (res.ok) {
                      setUser(json.user);
                      showToast('Profile saved');
                    } else {
                      showToast(json.error || 'Could not save profile');
                    }
                  }}
                  onClaimDaily={async () => {
                    if (!token) return;
                    const res = await fetch('/api/rewards/daily', {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${token}` },
                    });
                    const json = await res.json();
                    if (!res.ok) showToast(json.error || 'Already claimed');
                    else {
                      setUser(json.user);
                      showToast(`Claimed +${json.coinsAwarded} Coins & +${json.xpAwarded} XP!`);
                    }
                  }}
                  onBuyCosmetic={async (itemId) => {
                    if (!token) return;
                    const res = await fetch('/api/shop/buy', {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                      body: JSON.stringify({ itemId }),
                    });
                    const json = await res.json();
                    if (!res.ok) showToast(json.error || 'Could not equip');
                    else {
                      setUser(json.user);
                      showToast('Cosmetic updated!');
                    }
                  }}
                  onUpgradePro={async (plan: PaymentPlanId) => {
                    if (!token) return;
                    const res = await fetch('/api/subscription/upgrade', {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                      body: JSON.stringify({ plan }),
                    });
                    const json = await res.json();
                    if (!res.ok) {
                      showToast(json.error || 'Checkout unavailable');
                      return;
                    }
                    setUser(json.user);
                    fetchMyPayments(token);
                    showToast('Purchase completed! Rewards credited.');
                  }}
                  onAutoPurchaseUsdt={async (plan: PaymentPlanId, walletPassword: string) => {
                    if (!token) return false;
                    const res = await fetch('/api/payments/crypto/auto-purchase', {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                      body: JSON.stringify({ plan, walletPassword }),
                    });
                    const json = await res.json();
                    if (!res.ok) {
                      showToast(json.error || 'Could not complete USDT purchase');
                      return false;
                    }
                    if (json.user) setUser(json.user);
                    if (json.wallet) setUsdtWallet(json.wallet);
                    if (Array.isArray(json.transfers)) setUsdtTransfers(json.transfers);
                    fetchMyPayments(token);
                    showToast('Auto-verified USDT transfer to Admin Treasury! Purchase completed.');
                    return true;
                  }}
                  onSendUsdt={async (payload) => {
                    if (!token) return false;
                    const res = await fetch('/api/wallet/send', {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                      body: JSON.stringify(payload),
                    });
                    const json = await res.json();
                    if (!res.ok) {
                      showToast(json.error || 'USDT transfer failed');
                      return false;
                    }
                    if (json.wallet) setUsdtWallet(json.wallet);
                    if (Array.isArray(json.transfers)) setUsdtTransfers(json.transfers);
                    showToast(`Sent ${Number(payload.amountUsdt).toFixed(2)} USDT!`);
                    return true;
                  }}
                  onSetWalletPassword={async (payload) => {
                    if (!token) return false;
                    const res = await fetch('/api/wallet/password', {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                      body: JSON.stringify({ ...payload, scope: 'user' }),
                    });
                    const json = await res.json();
                    if (!res.ok) {
                      showToast(json.error || 'Could not update wallet password');
                      return false;
                    }
                    if (json.wallet) setUsdtWallet(json.wallet);
                    showToast(json.message || 'Wallet password updated!');
                    return true;
                  }}
                  onSubmitDepositUsdt={async (payload) => {
                    if (!token) return false;
                    const res = await fetch('/api/wallet/deposit', {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                      body: JSON.stringify(payload),
                    });
                    const json = await res.json();
                    if (!res.ok) {
                      showToast(json.error || 'Could not submit USDT deposit');
                      return false;
                    }
                    if (json.wallet) setUsdtWallet(json.wallet);
                    if (Array.isArray(json.transfers)) setUsdtTransfers(json.transfers);
                    showToast(
                      json.transfer?.status === 'completed'
                        ? 'On-chain USDT deposit verified & credited to your wallet!'
                        : json.verification?.message || 'USDT deposit submitted for confirmation!'
                    );
                    return true;
                  }}
                  onVerifyDepositOnChain={async (transferId) => {
                    if (!token) return;
                    const res = await fetch(`/api/wallet/deposits/${encodeURIComponent(transferId)}/verify-onchain`, {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                      body: JSON.stringify({}),
                    });
                    const json = await res.json();
                    if (!res.ok) {
                      showToast(json.error || 'On-chain check failed');
                      return;
                    }
                    if (json.wallet) setUsdtWallet(json.wallet);
                    if (Array.isArray(json.transfers)) setUsdtTransfers(json.transfers);
                    showToast(json.verification?.message || 'On-chain deposit status refreshed');
                  }}
                  onSubmitCryptoPayment={async (payload: {
                    plan: PaymentPlanId;
                    currency: CryptoCurrency;
                    txHash: string;
                    senderAddress?: string;
                  }) => {
                    if (!token) return false;
                    const res = await fetch('/api/payments/crypto/submit', {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                      body: JSON.stringify(payload),
                    });
                    const json = await res.json();
                    if (!res.ok) {
                      showToast(json.error || 'Could not submit USDT payment');
                      return false;
                    }
                    if (json.user) setUser(json.user);
                    fetchMyPayments(token);
                    showToast(
                      json.transaction?.status === 'completed'
                        ? 'On-chain USDT payment confirmed & activated!'
                        : json.verification?.message || 'USDT payment submitted for confirmation!'
                    );
                    return true;
                  }}
                  onVerifyCryptoOnChain={async (txId) => {
                    if (!token) return;
                    const res = await fetch(`/api/payments/crypto/${encodeURIComponent(txId)}/verify-onchain`, {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                      body: JSON.stringify({}),
                    });
                    const json = await res.json();
                    if (!res.ok) {
                      showToast(json.error || 'On-chain verification check failed');
                      return;
                    }
                    if (json.user) setUser(json.user);
                    fetchMyPayments(token);
                    showToast(json.verification?.message || 'On-chain payment status refreshed');
                  }}
                  onAddFamilyMember={async (payload) => {
                    if (!token) return;
                    const res = await fetch('/api/family/members', {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                      body: JSON.stringify(payload),
                    });
                    const json = await res.json();
                    if (!res.ok) {
                      showToast(json.error || 'Could not add family member');
                      return;
                    }
                    if (json.familyGroupId) setFamilyGroupId(json.familyGroupId);
                    setFamilyMembers(json.members || []);
                    if (Array.isArray(json.pendingInvites)) setPendingFamilyInvites(json.pendingInvites);
                    showToast(
                      json.pendingAcceptance
                        ? `Family Zone invite sent to ${json.member?.name || 'member'}! Waiting for acceptance.`
                        : `${json.member?.name || 'Family member'} added to Family Zone!`
                    );
                  }}
                  onRespondFamilyInvite={respondToFamilyInvite}
                  onRemoveFamilyMember={async (memberId) => {
                    if (!token) return;
                    const res = await fetch(`/api/family/members/${encodeURIComponent(memberId)}`, {
                      method: 'DELETE',
                      headers: { Authorization: `Bearer ${token}` },
                    });
                    const json = await res.json();
                    if (!res.ok) {
                      showToast(json.error || 'Could not remove family member');
                      return;
                    }
                    setFamilyMembers(json.members || []);
                    if (Array.isArray(json.pendingInvites)) setPendingFamilyInvites(json.pendingInvites);
                    showToast('Removed from Family Zone');
                  }}
                  onSendFamilyChat={(text) => {
                    if (!familyGroupId) return;
                    sendWs('chat:send', { channel: `family:${familyGroupId}`, text });
                  }}
                  onInviteFamilyMember={(member) => {
                    if (member.isRegistered && member.memberUserId) {
                      inviteUserToPlay(member.memberUserId, 'ludo');
                    } else {
                      const url = `${window.location.origin}/?invite=${activeRoom?.code || 'FAMILY'}`;
                      navigator.clipboard?.writeText(url).catch(() => {});
                      showToast(`Invite link copied for ${member.name}! Use WhatsApp, IMO, or Messenger below.`);
                    }
                  }}
                />
              </div>
            ) : (
              <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
                <User className="w-12 h-12 text-amber-400 mx-auto" />
                <h2 className="text-2xl font-display font-bold">Sign In to View Profile</h2>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="px-6 py-3 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm cursor-pointer"
                >
                  Sign In / Guest Play
                </button>
              </div>
            )}
          </>
        )}

        {view === 'admin' && (
          <div className="space-y-2">
            {user && (
              <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 flex justify-end">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-rose-500 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" /> Sign Out
                </button>
              </div>
            )}
            <Suspense
              fallback={
                <div className="max-w-lg mx-auto px-4 py-16 text-center text-sm text-slate-400">
                  Loading Admin Console...
                </div>
              }
            >
              <AdminDashboard
                token={token}
                currentUser={user}
                activeTab={adminTab}
                onTabChange={setAdminTab}
                liveStatsOverride={liveAdminStats}
                onUserUpdated={setUser}
                onGoogleAuthUpdated={setGoogleAuthStatus}
                onPaymentConfigUpdated={setPaymentConfig}
                onOpenProfile={() => setView('profile')}
                onRequireAuth={() => setAuthModalOpen(true)}
                onToast={showToast}
              />
            </Suspense>
          </div>
        )}
      </div>

      {/* Admin-Only Left-Side Collapsible Sidebar Drawer (Opened by 3-line header icon before logo; never shown for players) */}
      {user?.role === 'admin' && adminSidebarOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setAdminSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[82vw] h-full bg-white dark:bg-[#0B1733] border-r border-slate-200 dark:border-white/10 shadow-2xl flex flex-col">
            <div className="px-4 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
              <div>
                <div className="text-xs font-bold text-amber-500 uppercase tracking-wider">
                  Play Hive
                </div>
                <div className="text-sm font-display font-bold text-slate-900 dark:text-white">
                  Admin Console Menu
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdminSidebarOpen(false)}
                aria-label="Close Admin Sidebar"
                className="p-2 rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {(
                [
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
                  { id: 'payments', label: 'Payments & Crypto', icon: <CreditCard className="w-4 h-4" /> },
                ] as { id: AdminTab; label: string; icon: React.ReactNode }[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setView('admin');
                    setAdminTab(item.id);
                    setAdminSidebarOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    view === 'admin' && adminTab === item.id
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>

            <div className="p-3 border-t border-slate-200 dark:border-white/10">
              <button
                type="button"
                onClick={() => setAdminSidebarOpen(false)}
                className="w-full py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-amber-400 border border-slate-200 dark:border-white/10 cursor-pointer"
              >
                Close Sidebar
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Footer */}
      <footer className="border-t border-slate-200 dark:border-white/10 py-6 px-4 sm:px-6 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <span>
            {seo?.siteName || 'Play Hive'} · {seo?.siteTagline || 'Cross-Platform Multiplayer Arcade'}
          </span>
          <div className="flex items-center gap-4">
            <button type="button" onClick={() => setView('arcade')} className="hover:underline cursor-pointer">
              Arcade
            </button>
            <button type="button" onClick={() => setView('rooms')} className="hover:underline cursor-pointer">
              Rooms
            </button>
            <button type="button" onClick={() => setView('tournaments')} className="hover:underline cursor-pointer">
              Tournaments
            </button>
            <button type="button" onClick={() => setView('social')} className="hover:underline cursor-pointer">
              Social
            </button>
          </div>
        </div>
      </footer>

      {/* Mobile Fixed Bottom Thumb Navigation (compact h-14) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#071127]/95 backdrop-blur-md border-t border-slate-200 dark:border-white/10 grid grid-cols-5 h-14 pb-safe">
        {(
          [
            { id: 'arcade', label: 'Arcade', icon: <Gamepad2 className="w-4 h-4" /> },
            { id: 'rooms', label: 'Rooms', icon: <Swords className="w-4 h-4" /> },
            { id: 'tournaments', label: 'Ranks', icon: <Trophy className="w-4 h-4" /> },
            { id: 'social', label: 'Social', icon: <Users className="w-4 h-4" /> },
            {
              id: user?.role === 'admin' ? 'admin' : 'profile',
              label: 'Profile',
              icon: <User className="w-4 h-4" />,
            },
          ] as { id: ViewTab; label: string; icon: React.ReactNode }[]
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setView(item.id)}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              view === item.id ? 'text-amber-400' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      {/* CREATE ROOM MODAL */}
      {createModalGame && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                Create {createModalGame.title} Room
              </h3>
              <button
                type="button"
                onClick={() => setCreateModalGame(null)}
                className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={submitCreateRoom} className="space-y-4">
              {isOnline && (
                <div>
                  <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                    Room Visibility
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCreatePublic(true)}
                      className={`py-2.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                        createPublic
                          ? 'bg-amber-500/15 border-amber-400 text-amber-400'
                          : 'border-slate-200 dark:border-white/10 text-slate-400'
                      }`}
                    >
                      Public (Listed)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreatePublic(false)}
                      className={`py-2.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                        !createPublic
                          ? 'bg-amber-500/15 border-amber-400 text-amber-400'
                          : 'border-slate-200 dark:border-white/10 text-slate-400'
                      }`}
                    >
                      Private (Code Only)
                    </button>
                  </div>
                </div>
              )}

              {createModalGame.id === 'ludo' && (
                <div>
                  <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                    Ludo King Team Play Settings
                  </span>
                  <div className="grid grid-cols-1 gap-2">
                    {(
                      [
                        {
                          id: 'solo',
                          title: 'Classic Solo (Free-for-All)',
                          desc: '2 to 4 players · Every player competes individually',
                        },
                        {
                          id: 'team',
                          title: 'Team Up (2v2 · Ludo King)',
                          desc: '4 seats · Red+Yellow vs Green+Blue · No teammate capture · Partner assist at Home',
                        },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => {
                          setCreateLudoPlayMode(mode.id);
                          if (mode.id === 'team') setCreateMaxPlayers(4);
                        }}
                        className={`p-3 rounded-xl text-left border cursor-pointer transition-colors ${
                          createLudoPlayMode === mode.id
                            ? 'bg-amber-500/15 border-amber-400 text-amber-500 dark:text-amber-300'
                            : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <div className="text-xs font-bold">{mode.title}</div>
                        <div className="text-[11px] opacity-80">{mode.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
                Maximum Players (
                {createModalGame.id === 'ludo' && createLudoPlayMode === 'team'
                  ? '4 Players · 2v2 Teams'
                  : `${createModalGame.minPlayers}–${createModalGame.maxPlayers}`}
                )
                <input
                  type="range"
                  min={createModalGame.minPlayers}
                  max={createModalGame.maxPlayers}
                  disabled={createModalGame.id === 'ludo' && createLudoPlayMode === 'team'}
                  value={
                    createModalGame.id === 'ludo' && createLudoPlayMode === 'team'
                      ? 4
                      : createMaxPlayers
                  }
                  onChange={(e) => setCreateMaxPlayers(Number(e.target.value))}
                  className="mt-2 w-full accent-amber-400 disabled:opacity-50"
                />
                <div className="mt-1 font-mono text-sm font-bold text-slate-900 dark:text-white">
                  {createModalGame.id === 'ludo' && createLudoPlayMode === 'team'
                    ? '4 Players (Team A 2 vs Team B 2)'
                    : `${createMaxPlayers} Players`}
                </div>
              </label>

              {isOnline && !createPublic && (
                <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 space-y-3">
                  {paymentConfig?.entryFeeMatchesEnabled === false ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-300 leading-relaxed">
                      <strong className="text-emerald-500">Private Match Ready (Free):</strong> USDT entry-fee matches are currently turned off by admin. Your private room will launch normally with a 6-character invite code at no entry cost.
                    </p>
                  ) : user && !user.isGuest && (user.subscription === 'premium' || user.role === 'admin') ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-emerald-500 dark:text-emerald-400 flex items-center gap-1.5">
                          <Wallet className="w-3.5 h-3.5" /> Pro Private Match Entry Fee (USDT)
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          Fee: {paymentConfig?.privateMatchFeePct ?? 10}%
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        Set an entry fee (0 = free). Players stake USDT into platform escrow; winner takes the pool minus {paymentConfig?.privateMatchFeePct ?? 10}% platform fee. Hidden from visitors, guests, and free members.
                      </p>
                      <input
                        type="number"
                        min={0}
                        max={10000}
                        step="0.5"
                        value={createEntryFeeUsdt}
                        onChange={(e) => setCreateEntryFeeUsdt(e.target.value)}
                        placeholder="0 (free) or e.g. 5.00 USDT"
                        className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-sm font-mono"
                      />
                      {Number(createEntryFeeUsdt) > 0 && (
                        <>
                          <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-400/30 text-[11px] text-emerald-600 dark:text-emerald-300 flex items-center justify-between">
                            <span>
                              Est. Winner Prize (
                              {createModalGame.id === 'ludo' && createLudoPlayMode === 'team'
                                ? 4
                                : createMaxPlayers}{' '}
                              players):
                            </span>
                            <strong className="font-mono">
                              {(
                                Number(createEntryFeeUsdt) *
                                (createModalGame.id === 'ludo' && createLudoPlayMode === 'team'
                                  ? 4
                                  : createMaxPlayers) *
                                (1 - (paymentConfig?.privateMatchFeePct ?? 10) / 100)
                              ).toFixed(2)}{' '}
                              USDT
                            </strong>
                          </div>
                          {usdtWallet?.hasWalletPassword ? (
                            <div className="relative">
                              <input
                                type={showCreateWalletPwd ? 'text' : 'password'}
                                required
                                value={createWalletPassword}
                                onChange={(e) => setCreateWalletPassword(e.target.value)}
                                placeholder="Wallet Password to stake entry fee"
                                className="w-full px-3.5 py-2 pr-10 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-sm"
                              />
                              <button
                                type="button"
                                onClick={() => setShowCreateWalletPwd((v) => !v)}
                                aria-label={showCreateWalletPwd ? 'Hide wallet password' : 'Show wallet password'}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                              >
                                {showCreateWalletPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                              </button>
                            </div>
                          ) : (
                            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-400/30 text-[11px] text-amber-500 flex items-center justify-between gap-2">
                              <span>Set a Wallet Password first to create paid rooms.</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setCreateModalGame(null);
                                  setView('profile');
                                }}
                                className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-semibold shrink-0 cursor-pointer"
                              >
                                Set Password
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </>
                  ) : (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Paid USDT entry-fee private matches are exclusive to <strong className="text-amber-500">Hive Pro</strong> members and remain hidden from visitors, guests, and free accounts.
                    </p>
                  )}
                </div>
              )}

              <button
                type="submit"
                className="w-full min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer"
              >
                {isOnline ? 'Launch Room & Get Code' : 'Play Offline vs Hive Bots'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* OFFLINE / SERVER-UNREACHABLE PLAY CONFIRMATION MODAL */}
      {offlinePlayPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Gamepad2 className="w-5 h-5 text-amber-400" />
                <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                  {offlinePlayPrompt.reason === 'offline'
                    ? 'Device Is Offline'
                    : 'Online Server Unreachable'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOfflinePlayPrompt(null)}
                className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-300 leading-relaxed">
              {offlinePlayPrompt.reason === 'offline'
                ? `No internet connection is detected on your device. Would you like to play ${offlinePlayPrompt.game.title} offline against Hive Bots? Reconnect to play online as a Guest or Member.`
                : `Your device appears online, but the multiplayer server did not respond. Would you like to play ${offlinePlayPrompt.game.title} offline against Hive Bots instead?`}
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const prompt = offlinePlayPrompt;
                  setOfflinePlayPrompt(null);
                  if (prompt.mode === 'create' && !prompt.hasPresetOptions) {
                    setCreateModalGame(prompt.game);
                    setCreatePublic(false);
                    setCreateMaxPlayers(prompt.game.maxPlayers);
                    setCreateLudoPlayMode('solo');
                    setCreateEntryFeeUsdt('');
                    setCreateWalletPassword('');
                    setShowCreateWalletPwd(false);
                  } else {
                    launchOfflineGame(prompt.game, {
                      ludoPlayMode: prompt.ludoPlayMode,
                      maxPlayers: prompt.maxPlayers,
                      autoStart: prompt.mode === 'quick',
                    });
                  }
                }}
                className="flex-1 min-h-[42px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                Play Offline vs Hive Bots
              </button>
              <button
                type="button"
                disabled={offlinePromptChecking}
                onClick={async () => {
                  const prompt = offlinePlayPrompt;
                  setOfflinePromptChecking(true);
                  try {
                    const onlineNow = await checkDeviceConnectivity();
                    reportConnectivityState(onlineNow);
                    if (onlineNow) {
                      setOfflinePlayPrompt(null);
                      if (prompt.mode === 'create') {
                        setCreateModalGame(prompt.game);
                        setCreatePublic(true);
                        setCreateMaxPlayers(prompt.maxPlayers ?? prompt.game.maxPlayers);
                        setCreateLudoPlayMode(prompt.ludoPlayMode ?? 'solo');
                        setCreateEntryFeeUsdt('');
                        setCreateWalletPassword('');
                        setShowCreateWalletPwd(false);
                      } else {
                        showToast('Back online! Starting online matchmaking...');
                        void handleQuickMatch(prompt.game.id, { maxPlayers: prompt.maxPlayers });
                      }
                    } else {
                      showToast('Still offline. Check your Wi-Fi or mobile data, or play offline.');
                    }
                  } finally {
                    setOfflinePromptChecking(false);
                  }
                }}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-amber-400 cursor-pointer disabled:opacity-60"
              >
                {offlinePromptChecking ? 'Checking...' : 'Retry Online'}
              </button>
              <button
                type="button"
                onClick={() => setOfflinePlayPrompt(null)}
                className="min-h-[42px] px-3 rounded-xl text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ASK HOST TO JOIN LIVE OR PAID PRO ROOM MODAL */}
      {joinRequestPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trophy className="w-5 h-5 text-amber-400" />
                <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                  {joinRequestPrompt.entryFeeUsdt > 0
                    ? 'Request Host Approval'
                    : 'Ask Host to Join Live Match'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setJoinRequestPrompt(null)}
                className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {joinRequestPrompt.entryFeeUsdt > 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                This is an open Hive Pro paid table ({joinRequestPrompt.gameTitle} · Code{' '}
                <strong className="font-mono text-amber-400">{joinRequestPrompt.code}</strong>). Send a join request first—once the host approves, you can pay the{' '}
                <strong className="font-mono text-emerald-400">
                  {joinRequestPrompt.entryFeeUsdt.toFixed(2)} USDT
                </strong>{' '}
                entry fee and take your seat.
              </p>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {joinRequestPrompt.gameTitle} (Room{' '}
                <strong className="font-mono text-amber-400">{joinRequestPrompt.code}</strong>) has already started with an open seat. Send a join request—once the host approves, you can join the live match right away.
              </p>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setJoinRequestPrompt(null)}
                className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-500 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={joinRequestBusy}
                onClick={() => requestJoinPaidRoom(joinRequestPrompt.roomId)}
                className="flex-1 min-h-[42px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-60"
              >
                {joinRequestBusy ? 'Sending Request...' : 'Ask Host to Join'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MINICLIP STAKE MATCHMAKING WALLET PASSWORD MODAL */}
      {mmPasswordModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wallet className="w-5 h-5 text-emerald-400" />
                <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                  Confirm {mmStakeTier.toFixed(2)} USDT Table Matchmaking
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setMmPasswordModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Game &amp; Seats:</span>
                <strong className="text-slate-900 dark:text-white">
                  {games.find((g) => g.id === mmGameId)?.title || mmGameId} · {mmMaxPlayers}P Table
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Stake Tier:</span>
                <strong className="font-mono text-emerald-400">{mmStakeTier.toFixed(2)} USDT</strong>
              </div>
              {usdtWallet && (
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Your USDT Balance:</span>
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {usdtWallet.balanceUsdt.toFixed(2)} USDT
                  </strong>
                </div>
              )}
            </div>

            {!usdtWallet?.hasWalletPassword ? (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-400/30 text-xs text-amber-500 space-y-2">
                <p>Set a Wallet Password in your USDT Wallet before staking match entry fees.</p>
                <button
                  type="button"
                  onClick={() => {
                    setMmPasswordModalOpen(false);
                    setView('profile');
                  }}
                  className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-semibold cursor-pointer"
                >
                  Open Wallet Security
                </button>
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setMmBusy(true);
                  try {
                    await handleQuickMatch(mmGameId, {
                      maxPlayers: mmMaxPlayers,
                      entryFeeUsdt: mmStakeTier,
                      walletPassword: mmWalletPassword,
                    });
                  } finally {
                    setMmBusy(false);
                  }
                }}
                className="space-y-3"
              >
                <div className="relative">
                  <input
                    type={showMmWalletPwd ? 'text' : 'password'}
                    required
                    value={mmWalletPassword}
                    onChange={(e) => setMmWalletPassword(e.target.value)}
                    placeholder="Enter Wallet Password"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowMmWalletPwd((v) => !v)}
                    aria-label={showMmWalletPwd ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white cursor-pointer"
                  >
                    {showMmWalletPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={mmBusy}
                  className="w-full min-h-[42px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-60"
                >
                  {mmBusy ? 'Matching Opponent...' : `Stake ${mmStakeTier.toFixed(2)} USDT & Find Match`}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* PAID PRIVATE ROOM ENTRY FEE MODAL (Pro/Admin Only) */}
      {entryPayPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trophy className="w-5 h-5 text-emerald-400" />
                <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                  Pro Private Match Entry
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEntryPayPrompt(null);
                  setEntryPayPassword('');
                }}
                className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Match &amp; Code:</span>
                <strong className="font-mono text-slate-900 dark:text-white">
                  {entryPayPrompt.gameTitle} · {entryPayPrompt.code}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Entry Fee:</span>
                <strong className="font-mono text-amber-500">
                  {entryPayPrompt.entryFeeUsdt.toFixed(2)} USDT
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">
                  Platform Fee ({entryPayPrompt.platformFeePct}%):
                </span>
                <span className="text-slate-600 dark:text-slate-300">Deducted on payout</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">Current Prize Pool:</span>
                <strong className="font-mono text-emerald-500">
                  {entryPayPrompt.winningPrizeUsdt.toFixed(2)} USDT (grows as seats fill)
                </strong>
              </div>
              {usdtWallet && (
                <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-white/10">
                  <span className="text-slate-500 dark:text-slate-400">Your USDT Balance:</span>
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {usdtWallet.balanceUsdt.toFixed(2)} USDT
                  </strong>
                </div>
              )}
            </div>

            {!usdtWallet?.hasWalletPassword ? (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-400/30 text-xs text-amber-500 space-y-2">
                <p>Set a Wallet Password in your USDT Wallet before staking match entry fees.</p>
                <button
                  type="button"
                  onClick={() => {
                    setEntryPayPrompt(null);
                    setView('profile');
                  }}
                  className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-semibold cursor-pointer"
                >
                  Open Wallet Security
                </button>
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!token || !entryPayPrompt) return;
                  setEntryPayBusy(true);
                  try {
                    const res = await fetch(`/api/rooms/${entryPayPrompt.roomId}/pay-entry`, {
                      method: 'POST',
                      headers: {
                        Authorization: `Bearer ${token}`,
                        'Content-Type': 'application/json',
                      },
                      body: JSON.stringify({ walletPassword: entryPayPassword }),
                    });
                    const json = await res.json();
                    if (!res.ok) {
                      showToast(json.error || 'Could not pay entry fee');
                      return;
                    }
                    if (json.wallet) setUsdtWallet(json.wallet);
                    if (Array.isArray(json.transfers)) setUsdtTransfers(json.transfers);
                    const targetId = entryPayPrompt.roomId;
                    setEntryPayPrompt(null);
                    setEntryPayPassword('');
                    setRoomChat([]);
                    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                      sendWs('room:join', { roomIdOrCode: targetId, spectator: false });
                    } else {
                      pendingRoomJoinRef.current = { roomIdOrCode: targetId, spectator: false };
                    }
                    setView('rooms');
                    showToast(`Paid ${entryPayPrompt.entryFeeUsdt.toFixed(2)} USDT entry fee. Joining room!`);
                  } finally {
                    setEntryPayBusy(false);
                  }
                }}
                className="space-y-3"
              >
                <div className="relative">
                  <input
                    type={showEntryPayPwd ? 'text' : 'password'}
                    required
                    value={entryPayPassword}
                    onChange={(e) => setEntryPayPassword(e.target.value)}
                    placeholder="Enter Wallet Password to confirm"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEntryPayPwd((v) => !v)}
                    aria-label={showEntryPayPwd ? 'Hide wallet password' : 'Show wallet password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                  >
                    {showEntryPayPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEntryPayPrompt(null);
                      setEntryPayPassword('');
                    }}
                    className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-500 dark:text-slate-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={entryPayBusy}
                    className="flex-1 min-h-[42px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-60"
                  >
                    {entryPayBusy
                      ? 'Verifying...'
                      : `Pay ${entryPayPrompt.entryFeeUsdt.toFixed(2)} USDT & Join`}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* AUTH MODAL (Role-Based Login, Google OAuth, Forgot Password & Show/Hide Icons) */}
      {authModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-4 shadow-2xl my-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-amber-400" />
                <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                  {claimAdminMode
                    ? 'Initialize Admin Credentials'
                    : authMode === 'forgot'
                    ? 'Reset Password'
                    : 'Sign In to Play Hive'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAuthModalOpen(false);
                  setClaimAdminMode(false);
                  if (authMode === 'forgot') {
                    setAuthMode('login');
                    setForgotStep('request');
                    setForgotPreviewCode(null);
                    setForgotStatusMsg(null);
                  }
                }}
                className="p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!claimAdminMode && authMode !== 'forgot' && (
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#13244A]">
                {(
                  [
                    { id: 'login', label: 'Sign In' },
                    { id: 'register', label: 'Register' },
                    { id: 'guest', label: 'Guest' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setAuthMode(m.id)}
                    className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                      authMode === m.id
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-500 dark:text-slate-300'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}

            {/* Google Sign-In / Sign-Up Button */}
            {!claimAdminMode && (authMode === 'login' || authMode === 'register') && (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={googleAuthLoading}
                  onClick={() => handleGoogleAuth(authMode === 'register' ? 'register' : 'login')}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-white dark:bg-[#13244A] hover:bg-slate-50 dark:hover:bg-[#1a2f5e] border border-slate-300 dark:border-white/15 text-slate-800 dark:text-white font-semibold text-sm inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  <span>
                    {googleAuthLoading
                      ? 'Connecting to Google...'
                      : authMode === 'register'
                      ? 'Sign up with Google'
                      : 'Continue with Google'}
                  </span>
                </button>
                {(!googleAuthStatus.enabled || !googleAuthStatus.configured) && (
                  <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
                    Admin setup required in Admin Console → Google Auth
                  </p>
                )}
                <div className="relative flex items-center py-1">
                  <div className="flex-1 border-t border-slate-200 dark:border-white/10" />
                  <span className="px-3 text-[11px] text-slate-400 uppercase font-semibold">or</span>
                  <div className="flex-1 border-t border-slate-200 dark:border-white/10" />
                </div>
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="space-y-3">
              {authMode === 'login' && (
                <>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {claimAdminMode
                      ? 'Set your primary Administrator User ID and Password to unlock the Admin Dashboard.'
                      : 'Enter your User ID (or email) and password.'}
                  </p>
                  <input
                    type="text"
                    required
                    value={authIdentifier}
                    onChange={(e) => setAuthIdentifier(e.target.value)}
                    placeholder={claimAdminMode ? 'Choose Admin User ID' : 'User ID or Email'}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm"
                  />
                  <div className="relative">
                    <input
                      type={showAuthPassword ? 'text' : 'password'}
                      required
                      minLength={claimAdminMode ? 6 : undefined}
                      value={authPassword}
                      onChange={(e) => setAuthPassword(e.target.value)}
                      placeholder={claimAdminMode ? 'Password (6+ chars)' : 'Password'}
                      className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAuthPassword((v) => !v)}
                      aria-label={showAuthPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    >
                      {showAuthPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {!claimAdminMode && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('forgot');
                          setForgotStep('request');
                          setForgotIdentifier(authIdentifier);
                          setForgotPreviewCode(null);
                          setForgotStatusMsg(null);
                        }}
                        className="text-xs font-semibold text-amber-500 hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                  )}
                </>
              )}

              {authMode === 'register' && (
                <>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={authUsername}
                    onChange={(e) => setAuthUsername(e.target.value)}
                    placeholder="User ID / Username"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm"
                  />
                  <input
                    type="email"
                    required
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    placeholder="Email address"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm"
                  />
                  <input
                    type="tel"
                    value={authPhone}
                    onChange={(e) => setAuthPhone(e.target.value)}
                    placeholder="Phone Number (optional)"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm"
                  />
                  <select
                    aria-label="Country"
                    value={authCountry}
                    onChange={(e) => setAuthCountry(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="">Select Country (optional)</option>
                    {authCountry && !WORLD_COUNTRIES.includes(authCountry) && (
                      <option value={authCountry}>{authCountry}</option>
                    )}
                    {WORLD_COUNTRIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <div className="relative">
                    <input
                      type={showAuthPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={authPassword}
                      onChange={(e) => setAuthPassword(e.target.value)}
                      placeholder="Password (6+ chars)"
                      className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAuthPassword((v) => !v)}
                      aria-label={showAuthPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    >
                      {showAuthPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </>
              )}

              {authMode === 'guest' && (
                <input
                  type="text"
                  value={authUsername}
                  onChange={(e) => setAuthUsername(e.target.value)}
                  placeholder="Guest Nickname (optional)"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm"
                />
              )}

              {authMode === 'forgot' && (
                <>
                  {forgotStep === 'request' ? (
                    <>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Enter your registered Email or User ID to receive a 6-digit password reset code.
                      </p>
                      <input
                        type="text"
                        required
                        value={forgotIdentifier}
                        onChange={(e) => setForgotIdentifier(e.target.value)}
                        placeholder="Registered Email or User ID"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm"
                      />
                    </>
                  ) : (
                    <>
                      {forgotStatusMsg && (
                        <p className="text-xs text-slate-600 dark:text-slate-300">{forgotStatusMsg}</p>
                      )}
                      {forgotPreviewCode && (
                        <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/40 text-xs text-amber-600 dark:text-amber-300 font-medium">
                          Verification Code: <strong className="font-mono text-sm">{forgotPreviewCode}</strong>
                        </div>
                      )}
                      <input
                        type="text"
                        required
                        value={forgotCode}
                        onChange={(e) => setForgotCode(e.target.value)}
                        placeholder="6-digit verification code"
                        maxLength={6}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm font-mono"
                      />
                      <div className="relative">
                        <input
                          type={showForgotNewPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={forgotNewPassword}
                          onChange={(e) => setForgotNewPassword(e.target.value)}
                          placeholder="New password (6+ chars)"
                          className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowForgotNewPassword((v) => !v)}
                          aria-label={showForgotNewPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                        >
                          {showForgotNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          type={showForgotConfirmPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={forgotConfirmPassword}
                          onChange={(e) => setForgotConfirmPassword(e.target.value)}
                          placeholder="Confirm new password"
                          className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowForgotConfirmPassword((v) => !v)}
                          aria-label={showForgotConfirmPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                        >
                          {showForgotConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}

              <button
                type="submit"
                className="w-full min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer"
              >
                {authMode === 'forgot'
                  ? forgotStep === 'request'
                    ? 'Send Reset Code'
                    : 'Reset Password & Sign In'
                  : claimAdminMode
                  ? 'Claim Admin & Open Dashboard'
                  : authMode === 'guest'
                  ? 'Play Instantly as Guest'
                  : authMode === 'login'
                  ? 'Sign In'
                  : 'Create Player Account'}
              </button>

              {authMode === 'forgot' && (
                <div className="pt-1 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setForgotStep('request');
                      setForgotPreviewCode(null);
                      setForgotStatusMsg(null);
                    }}
                    className="text-xs font-semibold text-amber-500 hover:underline cursor-pointer"
                  >
                    ← Back to Sign In
                  </button>
                </div>
              )}

              {authMode === 'login' && !adminClaimed && (
                <div className="pt-1 text-center">
                  <button
                    type="button"
                    onClick={() => setClaimAdminMode(!claimAdminMode)}
                    className="text-xs font-semibold text-amber-500 hover:underline cursor-pointer"
                  >
                    {claimAdminMode ? '← Back to Standard Sign In' : 'First-run Admin Setup (No Admin claimed yet)'}
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* FULL NOTIFICATION DETAILS MODAL */}
      {selectedNotification && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/15 p-6 space-y-4 shadow-2xl my-auto">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
                  {selectedNotification.category === 'announcement' ? (
                    <Megaphone className="w-5 h-5" />
                  ) : (
                    <Bell className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300">
                      {selectedNotification.category}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        selectedNotification.priority === 'alert'
                          ? 'bg-rose-500/15 text-rose-400'
                          : selectedNotification.priority === 'important'
                          ? 'bg-amber-500/15 text-amber-400'
                          : 'bg-sky-500/15 text-sky-400'
                      }`}
                    >
                      {selectedNotification.priority}
                    </span>
                  </div>
                  <h3 className="text-base font-display font-bold text-slate-900 dark:text-white break-words">
                    {selectedNotification.title}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNotification(null)}
                className="p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                aria-label="Close notification details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
              {selectedNotification.message}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                {new Date(selectedNotification.createdAt).toLocaleString()}
              </span>
              {selectedNotification.createdByName && (
                <span>
                  From: <strong className="text-slate-800 dark:text-white">{selectedNotification.createdByName}</strong>
                </span>
              )}
            </div>

            {selectedNotification.meta && Object.keys(selectedNotification.meta).length > 0 && (
              <div className="p-3 rounded-xl bg-slate-100/70 dark:bg-[#071127] border border-slate-200 dark:border-white/10 space-y-1 text-xs">
                {Boolean(selectedNotification.meta.relationship) && (
                  <div className="text-slate-600 dark:text-slate-300">
                    Relationship: <strong className="text-amber-400">{String(selectedNotification.meta.relationship)}</strong>
                  </div>
                )}
                {Boolean(selectedNotification.meta.fromUsername) && (
                  <div className="text-slate-600 dark:text-slate-300">
                    Invited By: <strong className="text-slate-900 dark:text-white">{String(selectedNotification.meta.fromUsername)}</strong>
                  </div>
                )}
                {Boolean(selectedNotification.meta.chain) && (
                  <div className="text-slate-600 dark:text-slate-300">
                    Chain: <strong className="font-mono">{String(selectedNotification.meta.chain)}</strong>
                  </div>
                )}
              </div>
            )}

            {/* Inline Family Invitation Accept / Decline */}
            {selectedNotification.meta?.kind === 'family_invite' &&
              typeof selectedNotification.meta?.familyMemberId === 'string' && (() => {
                const famId = String(selectedNotification.meta?.familyMemberId);
                const stillPending = pendingFamilyInvites.some((inv) => inv.id === famId);
                return (
                  <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-400/30 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-semibold text-amber-500 dark:text-amber-300">
                      {stillPending
                        ? 'Respond to this Family Zone invitation:'
                        : 'This invitation has been responded to.'}
                    </span>
                    {stillPending && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={notifFamilyBusy}
                          onClick={async () => {
                            setNotifFamilyBusy(true);
                            try {
                              await respondToFamilyInvite(famId, 'accept');
                              setSelectedNotification(null);
                              setView('profile');
                            } finally {
                              setNotifFamilyBusy(false);
                            }
                          }}
                          className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" /> Accept
                        </button>
                        <button
                          type="button"
                          disabled={notifFamilyBusy}
                          onClick={async () => {
                            setNotifFamilyBusy(true);
                            try {
                              await respondToFamilyInvite(famId, 'decline');
                              setSelectedNotification(null);
                            } finally {
                              setNotifFamilyBusy(false);
                            }
                          }}
                          className="px-3.5 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-50 text-rose-400 font-semibold text-xs inline-flex items-center gap-1 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" /> Decline
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-white/10">
              <div className="flex items-center gap-2">
                {token &&
                  user &&
                  (selectedNotification.audience === 'admin' ||
                    selectedNotification.recipientUserId === user.id) && (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await fetch(
                          `/api/notifications/${encodeURIComponent(selectedNotification.id)}`,
                          {
                            method: 'DELETE',
                            headers: { Authorization: `Bearer ${token}` },
                          }
                        );
                        if (res.ok) {
                          const d = await res.json();
                          setUserNotifications(d.userNotifications || []);
                          setAdminNotifications(d.adminNotifications || []);
                          setUserUnreadCount(Number(d.userUnreadCount || 0));
                          setAdminUnreadCount(Number(d.adminUnreadCount || 0));
                          setSelectedNotification(null);
                        }
                      }}
                      className="px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </button>
                  )}
              </div>
              <div className="flex items-center gap-2">
                {selectedNotification.targetView && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedNotification.targetView;
                      setSelectedNotification(null);
                      if (target) setView(target);
                    }}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    Open {selectedNotification.targetView === 'profile' ? 'Profile & Family Zone' : selectedNotification.targetView}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedNotification(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:border-amber-400 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
