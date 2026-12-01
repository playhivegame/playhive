export type PlatformType = 'web' | 'android' | 'desktop';
export type UserRole = 'player' | 'moderator' | 'admin';
export type AccountStatus = 'active' | 'deactivated' | 'suspended' | 'banned';
export type SubscriptionTier = 'free' | 'premium';

export type RoomLifecycle =
  | 'WAITING_FOR_PLAYERS'
  | 'PLAYERS_JOINING'
  | 'READY_CHECK'
  | 'GAME_STARTED'
  | 'GAME_COMPLETED'
  | 'RESULTS_AND_REWARDS';

export type GameSourceType = 'builtin' | 'external';
export type LudoPlayMode = 'solo' | 'team';
export type LudoTeamId = 'A' | 'B';
export type LudoTimeMode = 'classic' | 'quick' | 'rush';

export interface RankTierInfo {
  tierId: string;
  title: string;
  minScore: number;
  maxScore: number;
  stars: number;
  primaryColor: string;
  accentColor: string;
}

export interface PerformanceBadge {
  id: string;
  title: string;
  description: string;
  tier: 'bronze' | 'silver' | 'gold' | 'emerald' | 'diamond';
}

export interface PlayerRankingSummary {
  rankScore: number;
  winRate: number;
  tier: RankTierInfo;
  primaryBadge: PerformanceBadge;
  earnedBadges: PerformanceBadge[];
}

export interface GoogleAuthPublicStatus {
  enabled: boolean;
  configured: boolean;
  allowSignup: boolean;
}

export interface GoogleAuthAdminSettings {
  enabled: boolean;
  clientId: string;
  hasClientSecret: boolean;
  maskedClientSecret: string;
  allowSignup: boolean;
  envOverride: boolean;
}

export interface UserProfile {
  id: string;
  username: string;
  email?: string;
  phone?: string;
  neverLoseProtected?: boolean;
  authProvider?: 'local' | 'google';
  googleId?: string;
  isGuest: boolean;
  role: UserRole;
  status: AccountStatus;
  avatarId: string;
  bio: string;
  platform: PlatformType;
  xp: number;
  level: number;
  coins: number;
  subscription: SubscriptionTier;
  cosmeticsOwned: string[];
  equippedFrame: string;
  stats: {
    matchesPlayed: number;
    wins: number;
    losses: number;
    draws: number;
    winStreak: number;
    bestStreak: number;
  };
  achievements: string[];
  lastDailyClaimAt: number | null;
  createdAt: number;
  onlineStatus: 'online' | 'in_lobby' | 'in_match' | 'offline';
  familyGroupId?: string;
  country?: string;
  totalPlayTimeSec?: number;
  lastActiveAt?: number;
  sessionCount?: number;
  activeDates?: string[];
  isRetained?: boolean;
}

export type NotificationAudience = 'user' | 'admin';
export type NotificationCategory =
  | 'announcement'
  | 'invite'
  | 'friend'
  | 'tournament'
  | 'match'
  | 'moderation'
  | 'system';
export type AnnouncementPriority = 'info' | 'important' | 'alert';

export interface AppNotification {
  id: string;
  audience: NotificationAudience;
  recipientUserId: string; // specific userId, 'all', or 'admin'
  category: NotificationCategory;
  priority?: AnnouncementPriority;
  title: string;
  message: string;
  readBy: string[];
  createdAt: number;
  createdByName?: string;
  targetView?: 'arcade' | 'rooms' | 'tournaments' | 'social' | 'profile' | 'admin';
  meta?: Record<string, unknown>;
}

export interface UserNotificationItem extends AppNotification {
  isRead: boolean;
}

export interface AdminAnnouncement {
  id: string;
  title: string;
  message: string;
  targetType: 'global' | 'personal';
  targetUserIds: string[];
  targetUsernames: string[];
  priority: AnnouncementPriority;
  createdAt: number;
  createdById: string;
  createdByName: string;
}

export interface AdminTeamMember {
  id: string;
  userId?: string;
  email?: string;
  phone?: string;
  label?: string;
  neverLose: boolean;
  createdAt: number;
  updatedAt: number;
  createdById?: string;
}

export interface AdminTeamMemberView extends AdminTeamMember {
  matchedUser?: {
    id: string;
    username: string;
    email?: string;
    phone?: string;
    avatarId: string;
    status: AccountStatus;
  } | null;
}

export interface GameDefinition {
  id: string;
  slug: string;
  title: string;
  tagline: string;
  description: string;
  category: 'Strategy' | 'Board' | 'Arcade' | 'Action' | 'Puzzle';
  minPlayers: number;
  maxPlayers: number;
  coverImage: string;
  published: boolean;
  featured: boolean;
  sourceType: GameSourceType;
  supportsSpectators: boolean;
  supportsBots: boolean;
  externalConfig?: {
    launchUrl: string;
    webhookSecret: string;
    allowedOrigin: string;
    sdkVersion: string;
  };
  stats: {
    activeRooms: number;
    totalMatches: number;
  };
}

export interface RoomParticipant {
  userId: string;
  username: string;
  avatarId: string;
  equippedFrame: string;
  platform: PlatformType;
  isHost: boolean;
  isReady: boolean;
  isBot: boolean;
  isSpectator: boolean;
  connected: boolean;
  disconnectedAt: number | null;
  leftMidMatch?: boolean;
  seatIndex: number;
  teamId?: LudoTeamId;
  score: number;
}

export interface MatchComment {
  id: string;
  roomId: string;
  authorId: string;
  authorName: string;
  authorRole: 'visitor' | 'player' | 'admin';
  text: string;
  timestamp: number;
  replyToId?: string;
  replyToName?: string;
  replyToText?: string;
}

export interface RoomJoinRequest {
  id: string;
  userId: string;
  username: string;
  avatarId: string;
  equippedFrame: string;
  status: 'pending' | 'approved' | 'rejected';
  requestedAt: number;
  respondedAt?: number;
}

export interface ProPlayerSummary {
  userId: string;
  username: string;
  avatarId: string;
  equippedFrame: string;
  onlineStatus: UserProfile['onlineStatus'];
  subscription: SubscriptionTier;
  winRate: number;
  level: number;
}

export interface GameRoom {
  id: string;
  code: string;
  gameId: string;
  gameTitle: string;
  isPublic: boolean;
  maxPlayers: number;
  ludoPlayMode?: LudoPlayMode;
  ludoTimeMode?: LudoTimeMode;
  lifecycle: RoomLifecycle;
  hostId: string;
  participants: RoomParticipant[];
  spectators: RoomParticipant[];
  viewerCount?: number;
  tournamentId?: string;
  tournamentMatchId?: string;
  tournamentVisibility?: 'global' | 'private';
  entryFeeUsdt?: number;
  platformFeePct?: number;
  escrowPoolUsdt?: number;
  winningPrizeUsdt?: number;
  paidEntryUserIds?: string[];
  approvedUserIds?: string[];
  joinRequests?: RoomJoinRequest[];
  escrowSettled?: boolean;
  createdAt: number;
  expiresAt: number;
  startedAt: number | null;
  completedAt: number | null;
  paused: boolean;
  winnerIds: string[];
  gameState: unknown;
}

export interface ChatMessage {
  id: string;
  channel: 'global' | string; // 'global', roomId, or 'family:<groupId>'
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  text: string;
  timestamp: number;
  flagged?: boolean;
}

export interface RoomInvitation {
  id: string;
  roomId: string;
  roomCode: string;
  gameId: string;
  gameTitle: string;
  fromUserId: string;
  fromUsername: string;
  toUserId: string;
  createdAt: number;
}

export interface FriendRelation {
  userId: string;
  friendId: string;
  status: 'pending' | 'accepted';
  requesterId: string;
  createdAt: number;
}

export interface SocialPlayerView {
  id: string;
  username: string;
  avatarId: string;
  equippedFrame: string;
  isFriend: boolean;
  relationStatus: 'none' | 'pending_sent' | 'pending_received' | 'accepted';
  // Always visible performance metrics (Miniclip-style)
  ranking: PlayerRankingSummary;
  winRate: number;
  // Credentials & private details visible ONLY when accepted friend
  credentials?: {
    userId: string;
    username: string;
    email?: string;
    platform: PlatformType;
    onlineStatus: 'online' | 'in_lobby' | 'in_match' | 'offline';
    bio: string;
    level: number;
    xp: number;
    subscription: SubscriptionTier;
    matchesPlayed: number;
    wins: number;
    bestStreak: number;
  };
}

export type FamilyRelationship = 'Parent' | 'Spouse' | 'Sibling' | 'Child' | 'Cousin' | 'Relative';

export interface FamilyMember {
  id: string;
  familyGroupId: string;
  ownerUserId: string;
  memberUserId?: string;
  name: string;
  relationship: FamilyRelationship;
  contactOrHandle: string;
  avatarId: string;
  isRegistered: boolean;
  status?: 'pending' | 'accepted';
  onlineStatus?: 'online' | 'in_lobby' | 'in_match' | 'offline';
  addedAt: number;
}

export interface MatchHistoryRecord {
  id: string;
  roomId: string;
  gameId: string;
  gameTitle: string;
  players: { userId: string; username: string; score: number; isWinner: boolean }[];
  durationSec: number;
  completedAt: number;
  flaggedSuspicious?: boolean;
}

export interface TournamentParticipant {
  userId: string;
  username: string;
  avatarId: string;
  seed: number;
  eliminated: boolean;
  points: number;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  acceptedTermsAt: number;
}

export interface TournamentMatch {
  id: string;
  round: number;
  podIndex?: number;
  playerIds?: string[];
  playerAId: string | null;
  playerBId: string | null;
  winnerId: string | null;
  status: 'pending' | 'active' | 'completed';
  roomId?: string;
}

export interface TournamentRoundSummary {
  round: number;
  totalPods: number;
  completedPods: number;
  activePods: number;
  pendingPods: number;
}

export interface Tournament {
  id: string;
  title: string;
  gameId: string;
  gameTitle: string;
  description: string;
  termsAndConditions: string;
  visibility: 'global' | 'private';
  privateCode?: string;
  activeRoomId?: string;
  status: 'REGISTRATION' | 'IN_PROGRESS' | 'COMPLETED';
  maxParticipants: number;
  playersPerMatch?: number;
  totalRounds?: number;
  currentRound?: number;
  participantCount?: number;
  approvedCount?: number;
  pendingCount?: number;
  roundSummary?: TournamentRoundSummary[];
  prizeCoins: number;
  prizeXp: number;
  entryType: 'free' | 'premium';
  entryFeeUsdt?: number;
  escrowPoolUsdt?: number;
  paidEntryUserIds?: string[];
  escrowSettled?: boolean;
  startsAt: number;
  participants: TournamentParticipant[];
  matches: TournamentMatch[];
  championId: string | null;
}

export interface CmsSection {
  id: string;
  type: 'hero' | 'features' | 'announcement' | 'faq' | 'custom';
  heading: string;
  subheading: string;
  body: string;
  ctaLabel?: string;
  ctaTarget?: string;
  order: number;
  visible: boolean;
}

export interface CmsPage {
  id: string;
  slug: string;
  title: string;
  metaTitle: string;
  metaDescription: string;
  published: boolean;
  sections: CmsSection[];
  updatedAt: number;
}

export interface SiteSeoSettings {
  siteName: string;
  siteTagline: string;
  metaTitle: string;
  metaDescription: string;
  canonicalUrl: string;
  googleSearchConsoleCode: string;
  domainVerificationMeta: string;
  metaPixelId: string;
  googleAnalyticsId: string;
  maintenanceMode: boolean;
  allowRegistration: boolean;
  allowGuestPlay: boolean;
  roomExpirationMinutes: number;
  reconnectGraceSeconds: number;
}

export interface ModerationReport {
  id: string;
  reporterId: string;
  reporterName: string;
  targetUserId: string;
  targetUsername: string;
  reason: string;
  context: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt: number;
}

export type CryptoCurrency = 'USDT';

export type UsdtChainId =
  | 'TRC20'
  | 'ERC20'
  | 'BEP20'
  | 'POLYGON'
  | 'ARBITRUM'
  | 'SOL'
  | 'TON';

export interface UsdtChainMeta {
  id: UsdtChainId;
  name: string;
  networkLabel: string;
  addressHint: string;
  confirmTime: string;
}

export type PaymentPlanId = 'premium_monthly' | 'premium_annual' | 'coin_pack_500' | 'coin_pack_1500' | 'coin_pack';

export interface CryptoWalletConfig {
  currency: CryptoCurrency;
  network: string;
  address: string;
  enabled: boolean;
}

export interface UsdtWallet {
  ownerId: string; // userId or 'admin_treasury'
  ownerUsername: string;
  currency: 'USDT';
  activeChain: UsdtChainId;
  networkLabel: string;
  address: string;
  chainAddresses: Record<UsdtChainId, string>;
  balanceUsdt: number;
  totalReceivedUsdt: number;
  totalSentUsdt: number;
  hasWalletPassword?: boolean;
  updatedAt: number;
}

export type UsdtTransferType =
  | 'p2p_send'
  | 'purchase_auto'
  | 'deposit_external'
  | 'admin_send'
  | 'admin_withdraw'
  | 'treasury_topup'
  | 'match_entry'
  | 'match_prize'
  | 'match_refund';

export interface UsdtTransferRecord {
  id: string;
  type: UsdtTransferType;
  chain: UsdtChainId;
  networkLabel: string;
  currency: 'USDT';
  amountUsdt: number;
  fromOwnerId: string;
  fromUsername: string;
  fromAddress: string;
  toOwnerId: string;
  toUsername: string;
  toAddress: string;
  txHash: string;
  note?: string;
  planId?: PaymentPlanId;
  status: 'pending' | 'completed' | 'rejected';
  createdAt: number;
  reviewedBy?: string;
  reviewedAt?: number;
  onChainVerified?: boolean;
  confirmations?: number;
  blockNumber?: number;
  explorerUrl?: string;
  verificationMessage?: string;
}

export interface WalletPromotionConfig {
  published: boolean;
  title: string;
  text: string;
  buttonLabel: string;
  buttonUrl: string;
}

export interface PaymentSettings {
  showPaymentMethods: boolean;
  showCryptoWallet?: boolean;
  entryFeeMatchesEnabled?: boolean;
  cryptoEnabled: boolean;
  standardEnabled: boolean;
  autoApproveCrypto: boolean;
  autoValidateWalletPurchase: boolean;
  privateMatchFeePct: number;
  matchWinnerPct?: number;
  adminTeamMatchWinnerPct?: number;
  tournamentWinnerPct?: number;
  tournamentAdminTeamWinnerPct?: number;
  activeChain: UsdtChainId;
  chainAddresses: Record<UsdtChainId, string>;
  cryptoInstructions: string;
  wallets: CryptoWalletConfig[];
  walletPromo?: WalletPromotionConfig;
}

export interface PublicPaymentConfig {
  showPaymentMethods: boolean;
  showCryptoWallet?: boolean;
  entryFeeMatchesEnabled?: boolean;
  cryptoEnabled: boolean;
  standardEnabled: boolean;
  autoValidateWalletPurchase: boolean;
  privateMatchFeePct: number;
  matchWinnerPct?: number;
  adminTeamMatchWinnerPct?: number;
  tournamentWinnerPct?: number;
  tournamentAdminTeamWinnerPct?: number;
  activeChain: UsdtChainId;
  activeChainName: string;
  activeChainAddress: string;
  supportedChains: UsdtChainMeta[];
  cryptoInstructions: string;
  wallets: CryptoWalletConfig[];
  walletPromo?: WalletPromotionConfig;
  plans: {
    id: PaymentPlanId;
    label: string;
    description: string;
    amountUsd: number;
    coinsBonus: number;
    grantsPro: boolean;
  }[];
}

export interface PaymentTransaction {
  id: string;
  userId: string;
  username: string;
  plan: PaymentPlanId;
  amountUsd: number;
  paymentMethod: 'card' | 'crypto';
  cryptoCurrency?: CryptoCurrency;
  cryptoNetwork?: string;
  cryptoAmount?: string;
  walletAddress?: string;
  senderAddress?: string;
  txHash?: string;
  adminNote?: string;
  reviewedBy?: string;
  reviewedAt?: number;
  status: 'pending' | 'completed' | 'rejected' | 'refunded';
  createdAt: number;
  onChainVerified?: boolean;
  confirmations?: number;
  blockNumber?: number;
  explorerUrl?: string;
  verificationMessage?: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  avatarId: string;
  equippedFrame: string;
  xp: number;
  level: number;
  wins: number;
  matchesPlayed: number;
  winRate: number;
  ranking?: PlayerRankingSummary;
  flaggedSuspicious?: boolean;
}

// Game-specific authoritative state shapes
export interface TicTacToeState {
  boardSize: 3 | 4;
  board: (string | null)[]; // 'X' | 'O' | null
  turnUserId: string;
  symbols: Record<string, 'X' | 'O'>;
  winningLine: number[] | null;
  isDraw: boolean;
  winnerUserId: string | null;
  moveCount: number;
}

export interface LudoPawn {
  id: number; // 0..3
  progress: number; // -1 in yard, 0..56 on track+home stretch (56 = home goal)
}

export interface LudoState {
  playerOrder: string[]; // up to 4 userIds
  colors: Record<string, 'red' | 'green' | 'yellow' | 'blue'>;
  pawns: Record<string, LudoPawn[]>;
  currentTurnIndex: number;
  diceValue: number | null;
  hasRolled: boolean;
  consecutiveSixes: number;
  lastEvent: string;
  lastEventType?: 'roll' | 'move' | 'capture' | 'home' | 'deploy' | 'timeout' | 'info';
  winnerUserId: string | null;
  // Ludo King Team Play Settings & Turn Pacing
  playMode: LudoPlayMode;
  teams?: Record<string, LudoTeamId>;
  winningTeam?: LudoTeamId | null;
  timeMode: LudoTimeMode;
  turnSeconds: number;
  turnDeadline: number;
  matchDeadline: number | null;
  scores: Record<string, number>;
  missedTurns: Record<string, number>;
  finishedOrder?: string[];
}

export interface SnakeEntity {
  userId: string;
  username: string;
  color: string;
  body: { x: number; y: number }[];
  dir: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
  nextDir: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
  alive: boolean;
  score: number;
  boostEnergy: number;
}

export interface SnakeFood {
  id: string;
  x: number;
  y: number;
  value: number;
  kind: 'nectar' | 'golden';
}

export interface SnakeArenaState {
  gridWidth: number;
  gridHeight: number;
  snakes: Record<string, SnakeEntity>;
  foods: SnakeFood[];
  tick: number;
  timeLeftSec: number;
  winnerUserId: string | null;
}
