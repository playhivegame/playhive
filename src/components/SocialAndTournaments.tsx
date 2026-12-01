import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  CreditCard,
  Crown,
  ExternalLink,
  Eye,
  EyeOff,
  Flame,
  Gamepad2,
  Gift,
  HeartHandshake,
  KeyRound,
  Lock,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Swords,
  Trash2,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type {
  ChatMessage,
  CryptoCurrency,
  FamilyMember,
  FamilyRelationship,
  FriendRelation,
  GameDefinition,
  LeaderboardEntry,
  MatchHistoryRecord,
  PaymentPlanId,
  PaymentTransaction,
  PublicPaymentConfig,
  RoomInvitation,
  SocialPlayerView,
  Tournament,
  UsdtTransferRecord,
  UsdtWallet,
  UserProfile,
} from '../types/platform';
import { computePlayerRanking, PERFORMANCE_BADGE_CATALOG } from '../utils/ranking';
import { WORLD_COUNTRIES } from '../utils/countries';
import { AVATAR_OPTIONS, AvatarBadge } from './AvatarBadge';
import { InviteShareBar } from './InviteShareBar';
import { PerformanceBadgeList, RankBadge } from './RankBadge';
import { TournamentBracketTree } from './TournamentBracketTree';

function getSafeHttpUrl(raw?: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

interface SocialProps {
  currentUser: UserProfile | null;
  players: SocialPlayerView[];
  friends: FriendRelation[];
  invitations: RoomInvitation[];
  globalChat: ChatMessage[];
  activeRoomCode?: string;
  onSendChat: (text: string) => void;
  onFriendRequest: (targetUserId: string) => void;
  onFriendRespond: (requesterId: string, accept: boolean) => void;
  onInviteFriendToPlay: (targetUserId: string, gameId?: string) => void;
  onAcceptInvite: (roomId: string) => void;
  onReportUser: (targetUserId: string, reason: string) => void;
  onRequireAuth: () => void;
  onToast?: (msg: string) => void;
}

export const SocialView: React.FC<SocialProps> = ({
  currentUser,
  players,
  friends,
  invitations,
  globalChat,
  activeRoomCode,
  onSendChat,
  onFriendRequest,
  onFriendRespond,
  onInviteFriendToPlay,
  onAcceptInvite,
  onReportUser,
  onRequireAuth,
  onToast,
}) => {
  const [chatText, setChatText] = useState('');

  if (!currentUser) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <Users className="w-12 h-12 text-amber-400 mx-auto" />
        <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
          Sign in to access Friend Zone &amp; Invitations
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Add friends, view accepted friend credentials, invite people on WhatsApp/IMO/Messenger, and check player rankings &amp; win rates.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer"
        >
          Sign In / Guest Play
        </button>
      </div>
    );
  }

  const pendingIncoming = friends.filter(
    (f) => f.status === 'pending' && f.requesterId !== currentUser.id
  );
  const acceptedFriends = players.filter((p) => p.isFriend);
  const nonFriendPlayers = players.filter((p) => !p.isFriend);

  const shareUrl =
    typeof window !== 'undefined'
      ? activeRoomCode
        ? `${window.location.origin}/?invite=${activeRoomCode}`
        : `${window.location.origin}/?invite=PLAYHIVE`
      : '/';
  const shareMsg = activeRoomCode
    ? `${currentUser.username} invited you to play on Play Hive! Join Room ${activeRoomCode}:`
    : `${currentUser.username} invited you to join Play Hive Multiplayer Arcade (Ludo King style, Snake Arena & more):`;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Invitations, Friend Zone (Accepted Credentials vs Non-Friend Privacy) */}
      <div className="lg:col-span-7 space-y-6">
        {invitations.length > 0 && (
          <div className="rounded-2xl bg-amber-500/10 border border-amber-400/30 p-5 space-y-3">
            <h3 className="text-sm font-bold text-amber-500 dark:text-amber-300">
              Incoming Match Invitations
            </h3>
            <div className="space-y-2">
              {invitations.map((inv) => (
                <div
                  key={inv.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10"
                >
                  <div className="text-xs">
                    <span className="font-bold text-slate-900 dark:text-white">{inv.fromUsername}</span>{' '}
                    invited you to <span className="font-semibold text-amber-500">{inv.gameTitle}</span> (Code:{' '}
                    <span className="font-mono font-bold">{inv.roomCode}</span>)
                  </div>
                  <button
                    type="button"
                    onClick={() => onAcceptInvite(inv.roomId)}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs shrink-0 cursor-pointer"
                  >
                    Join Room
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Quick External Invite Share (WhatsApp, IMO, Messenger) */}
        <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-3">
          <div>
            <h3 className="text-base font-display font-bold text-slate-900 dark:text-white">
              Invite People to Play
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Share your Play Hive invitation link directly on WhatsApp, IMO, or Messenger — the invite link is automatically included.
            </p>
          </div>
          <InviteShareBar
            inviteUrl={shareUrl}
            title="Join me on Play Hive!"
            message={shareMsg}
            onToast={onToast}
          />
        </div>

        {pendingIncoming.length > 0 && (
          <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Pending Friend Requests ({pendingIncoming.length})
            </h3>
            <div className="space-y-2">
              {pendingIncoming.map((req) => {
                const sender = players.find((p) => p.id === req.requesterId);
                return (
                  <div
                    key={req.requesterId}
                    className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-[#13244A]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {sender && (
                        <AvatarBadge
                          avatarId={sender.avatarId}
                          frameId={sender.equippedFrame}
                          username={sender.username}
                          size="sm"
                        />
                      )}
                      <div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-white">
                          {sender?.username || req.requesterId}
                        </div>
                        {sender && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {sender.ranking.tier.title} · {sender.winRate}% Win Rate
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onFriendRespond(req.requesterId, true)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer"
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => onFriendRespond(req.requesterId, false)}
                        className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-white/10 text-xs font-medium cursor-pointer"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Accepted Friends Zone (Full Credentials + Invite to Play) */}
        <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-emerald-400" />
                Friend Zone ({acceptedFriends.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Accepted friends unlock full player credentials and 1-click match invitations.
              </p>
            </div>
          </div>

          {acceptedFriends.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No accepted friends yet. Send a friend request below to unlock friend credentials and invite them to Ludo or Arena rooms!
            </p>
          ) : (
            <div className="space-y-3">
              {acceptedFriends.map((f) => {
                const creds = f.credentials;
                return (
                  <div
                    key={f.id}
                    className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <AvatarBadge
                          avatarId={f.avatarId}
                          frameId={f.equippedFrame}
                          username={f.username}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {f.username}
                          </div>
                          <RankBadge ranking={f.ranking} compact />
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onInviteFriendToPlay(f.id, 'ludo')}
                          className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Gamepad2 className="w-3.5 h-3.5" />
                          Invite to Play
                        </button>
                        <button
                          type="button"
                          onClick={() => onReportUser(f.id, 'Conduct report from Friend Zone')}
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-400 cursor-pointer"
                          title="Report Player"
                        >
                          <ShieldAlert className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {creds && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200 dark:border-white/10 text-[11px]">
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">User ID</div>
                          <div className="font-mono font-semibold text-slate-800 dark:text-slate-200 truncate">
                            {creds.userId}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">Email / Account</div>
                          <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                            {creds.email || 'Guest Profile'}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">Platform &amp; Status</div>
                          <div className="font-semibold text-emerald-500 dark:text-emerald-400">
                            {creds.platform.toUpperCase()} · {creds.onlineStatus.replace('_', ' ')}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">Record</div>
                          <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                            Lv.{creds.level} · {creds.wins}/{creds.matchesPlayed}W ({f.winRate}%)
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Community Players (Non-Friends: ONLY Ranking, Win Rate & Badge) */}
        <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-4">
          <div>
            <h3 className="text-base font-display font-bold text-slate-900 dark:text-white">
              Community Players ({nonFriendPlayers.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Non-friends display only competitive ranking, win rate, and earned badge. Become friends to unlock full credentials.
            </p>
          </div>

          {nonFriendPlayers.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No other players found yet. Connect a second browser tab or mobile device to add new friends!
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-white/10">
              {nonFriendPlayers.map((p) => (
                <div key={p.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <AvatarBadge
                      avatarId={p.avatarId}
                      frameId={p.equippedFrame}
                      username={p.username}
                      size="sm"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {p.username}
                        </span>
                        <span className="font-mono text-xs font-bold text-emerald-500 dark:text-emerald-400">
                          {p.winRate}% Win Rate
                        </span>
                      </div>
                      <RankBadge ranking={p.ranking} compact />
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {p.relationStatus === 'pending_sent' ? (
                      <span className="text-xs font-semibold text-slate-400">Request Sent</span>
                    ) : p.relationStatus === 'pending_received' ? (
                      <button
                        type="button"
                        onClick={() => onFriendRespond(p.id, true)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-semibold cursor-pointer"
                      >
                        Accept Friend
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onFriendRequest(p.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#13244A] hover:border-amber-400 border border-slate-200 dark:border-white/10 text-xs font-medium cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" /> Add Friend
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onReportUser(p.id, 'Conduct report from Community')}
                      className="p-2 rounded-lg text-slate-400 hover:text-rose-400 cursor-pointer"
                      title="Report Player"
                    >
                      <ShieldAlert className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right: Global Chat */}
      <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 flex flex-col h-[560px]">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-amber-400" />
            Global Hive Chat
          </h3>
          <span className="text-xs text-slate-400">Live WebSocket</span>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 text-sm">
          {globalChat.map((m) => (
            <div key={m.id} className="leading-relaxed">
              <span
                className={`font-semibold ${
                  m.senderRole === 'admin' ? 'text-amber-400' : 'text-sky-400'
                }`}
              >
                {m.senderName}:{' '}
              </span>
              <span className="text-slate-700 dark:text-slate-200">{m.text}</span>
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!chatText.trim()) return;
            onSendChat(chatText.trim());
            setChatText('');
          }}
          className="mt-4 flex items-center gap-2"
        >
          <input
            type="text"
            value={chatText}
            onChange={(e) => setChatText(e.target.value)}
            placeholder="Message the Play Hive community..."
            className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-400"
          />
          <button
            type="submit"
            className="min-h-[42px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm flex items-center gap-1.5 cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};

interface TournamentsAndRankProps {
  tournaments: Tournament[];
  games: GameDefinition[];
  currentUser: UserProfile | null;
  token?: string | null;
  onJoinTournament: (id: string, acceptedTerms: boolean, walletPassword?: string) => void;
  onWatchLiveMatch: (roomId: string, privateCode?: string) => void;
  onEnterMyMatch?: (tournamentId: string) => void;
  onUnlockPrivateTournament: (privateCode: string) => void;
  onRequireAuth: () => void;
}

export const TournamentsAndLeaderboardsView: React.FC<TournamentsAndRankProps> = ({
  tournaments,
  games,
  currentUser,
  token,
  onJoinTournament,
  onWatchLiveMatch,
  onEnterMyMatch,
  onUnlockPrivateTournament,
  onRequireAuth,
}) => {
  const [lbGame, setLbGame] = useState('global');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [history, setHistory] = useState<MatchHistoryRecord[]>([]);
  const [termsTournament, setTermsTournament] = useState<Tournament | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [tourWalletPassword, setTourWalletPassword] = useState('');
  const [showTourWalletPwd, setShowTourWalletPwd] = useState(false);
  const [privateCodeInput, setPrivateCodeInput] = useState('');

  useEffect(() => {
    fetch(`/api/leaderboards?gameId=${encodeURIComponent(lbGame)}`)
      .then((r) => r.json())
      .then((d) => {
        setEntries(d.entries || []);
        setHistory(d.matchHistory || []);
      })
      .catch(() => {});
  }, [lbGame]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-10">
      {/* Global & Private Tournaments */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
              Tournaments &amp; Live Brackets
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Global tournaments are view-only for visitors. Ludo runs in 4-player pods (1 winner advances per match) up to 100,000 players.
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!privateCodeInput.trim()) return;
              onUnlockPrivateTournament(privateCodeInput.trim().toUpperCase());
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={privateCodeInput}
              onChange={(e) => setPrivateCodeInput(e.target.value.toUpperCase())}
              placeholder="Private Watch Code"
              className="min-h-[38px] px-3 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 font-mono text-xs uppercase w-40"
            />
            <button
              type="submit"
              className="min-h-[38px] px-3.5 rounded-xl bg-slate-200 dark:bg-[#13244A] hover:border-amber-400 border border-slate-300 dark:border-white/10 text-xs font-semibold cursor-pointer"
            >
              Unlock Private
            </button>
          </form>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {tournaments.map((t) => {
            const myEntry = currentUser
              ? t.participants.find((p) => p.userId === currentUser.id)
              : undefined;
            const approvedCount =
              t.approvedCount ??
              t.participants.filter((p) => p.approvalStatus === 'approved').length;
            const pendingCount =
              t.pendingCount ??
              t.participants.filter((p) => p.approvalStatus === 'pending').length;
            const podSize = t.playersPerMatch || (t.gameId === 'ludo' ? 4 : 2);
            const champion = t.championId
              ? t.participants.find((p) => p.userId === t.championId)?.username
              : null;

            return (
              <div
                key={t.id}
                className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {t.gameTitle} · {podSize}P/Match (1 Winner) ·{' '}
                      {t.entryType === 'premium' ? 'Hive Pro Pass' : 'Open Entry'}
                      {t.entryFeeUsdt && t.entryFeeUsdt > 0
                        ? ` · ${t.entryFeeUsdt.toFixed(2)} USDT Entry`
                        : ''}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-400">
                        {t.visibility === 'private' ? (
                          <>
                            <Lock className="w-3 h-3" /> Private
                          </>
                        ) : (
                          <>
                            <Eye className="w-3 h-3" /> Global · View-Only
                          </>
                        )}
                      </span>
                      <span className="font-semibold text-amber-400">
                        {t.status.replace('_', ' ')}
                      </span>
                    </div>
                  </div>
                  <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                    {t.title}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300">{t.description}</p>
                </div>

                <div className="grid grid-cols-3 gap-3 py-3 border-y border-slate-200 dark:border-white/10 text-xs">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Prize Pool</div>
                    <div className="font-mono font-bold text-amber-400 mt-0.5">
                      {t.prizeCoins.toLocaleString()} Coins
                    </div>
                    {t.entryFeeUsdt && t.entryFeeUsdt > 0 && (
                      <div className="font-mono text-[11px] text-emerald-400 mt-0.5">
                        Pool: {(t.escrowPoolUsdt || 0).toFixed(2)} USDT
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Format &amp; Round</div>
                    <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                      {podSize}P Pod · R{t.currentRound || 1}/{t.totalRounds || 1}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Approved Roster</div>
                    <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                      {approvedCount.toLocaleString()}/{t.maxParticipants.toLocaleString()}
                      {pendingCount > 0 ? ` (${pendingCount.toLocaleString()} pending)` : ''}
                    </div>
                  </div>
                </div>

                <TournamentBracketTree
                  tournament={t}
                  currentUserId={currentUser?.id}
                  token={token}
                  privateCode={t.privateCode}
                  onWatchLive={onWatchLiveMatch}
                />

                {champion && (
                  <div className="px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-400/30 text-xs font-semibold text-amber-300 flex items-center gap-2">
                    <Trophy className="w-4 h-4" /> Champion: {champion}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t.visibility === 'global'
                      ? 'View-only for visitors · Admin approval required to compete'
                      : 'Private tournament · Admin approval required'}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {t.status === 'IN_PROGRESS' &&
                      myEntry?.approvalStatus === 'approved' &&
                      !myEntry.eliminated &&
                      onEnterMyMatch && (
                        <button
                          type="button"
                          onClick={() => onEnterMyMatch(t.id)}
                          className="min-h-[42px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Swords className="w-3.5 h-3.5" />
                          Enter My Pod Match
                        </button>
                      )}
                    {t.activeRoomId && (
                      <button
                        type="button"
                        onClick={() => onWatchLiveMatch(t.activeRoomId!, t.privateCode)}
                        className="min-h-[42px] px-4 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-400 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Watch Live {t.visibility === 'global' ? '(View-Only)' : ''}
                      </button>
                    )}
                    {t.status === 'REGISTRATION' && (
                      <>
                        {myEntry ? (
                          <span
                            className={`px-4 py-2 rounded-xl text-xs font-semibold border ${
                              myEntry.approvalStatus === 'approved'
                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
                                : myEntry.approvalStatus === 'rejected'
                                ? 'bg-rose-500/15 text-rose-300 border-rose-400/30'
                                : 'bg-amber-500/15 text-amber-300 border-amber-400/30'
                            }`}
                          >
                            {myEntry.approvalStatus === 'approved'
                              ? 'Approved · In Roster'
                              : myEntry.approvalStatus === 'rejected'
                              ? 'Registration Declined'
                              : 'Pending Admin Approval'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              if (!currentUser) {
                                onRequireAuth();
                                return;
                              }
                              setTermsAccepted(false);
                              setTourWalletPassword('');
                              setShowTourWalletPwd(false);
                              setTermsTournament(t);
                            }}
                            className="min-h-[42px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
                          >
                            {t.entryFeeUsdt && t.entryFeeUsdt > 0
                              ? `Enter (${t.entryFeeUsdt.toFixed(2)} USDT)`
                              : 'Apply to Enter'}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Tournament Registration Terms & Conditions Modal */}
      {termsTournament && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-4 shadow-2xl">
            <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white">
              {termsTournament.title} — Registration Terms
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Review and accept the official tournament terms before submitting your entry for admin approval.
            </p>

            {termsTournament.entryFeeUsdt && termsTournament.entryFeeUsdt > 0 && (
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30 space-y-2.5 text-xs">
                <div className="flex items-center justify-between font-semibold text-emerald-300">
                  <span>Tournament USDT Entry Fee</span>
                  <span className="font-mono text-sm">
                    {termsTournament.entryFeeUsdt.toFixed(2)} USDT
                  </span>
                </div>
                <p className="text-[11px] text-slate-300">
                  Held in tournament escrow and refunded automatically if declined or cancelled. Enter your Wallet Password if you have one set.
                </p>
                <div className="relative">
                  <input
                    type={showTourWalletPwd ? 'text' : 'password'}
                    value={tourWalletPassword}
                    onChange={(e) => setTourWalletPassword(e.target.value)}
                    placeholder="Wallet Password (if configured)"
                    className="w-full px-3 py-2 pr-9 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/15 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowTourWalletPwd((v) => !v)}
                    aria-label={showTourWalletPwd ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white cursor-pointer"
                  >
                    {showTourWalletPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            )}

            <div className="p-4 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs text-slate-700 dark:text-slate-200 leading-relaxed max-h-48 overflow-y-auto whitespace-pre-line">
              {termsTournament.termsAndConditions}
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={termsAccepted}
                onChange={(e) => setTermsAccepted(e.target.checked)}
                className="mt-0.5 accent-amber-400 w-4 h-4"
              />
              <span>
                I have read and accept the Tournament Terms &amp; Conditions and understand that my registration is subject to administrator approval.
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setTermsTournament(null);
                  setTourWalletPassword('');
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!termsAccepted}
                onClick={() => {
                  onJoinTournament(
                    termsTournament.id,
                    true,
                    tourWalletPassword.trim() ? tourWalletPassword.trim() : undefined
                  );
                  setTermsTournament(null);
                  setTourWalletPassword('');
                }}
                className={`px-5 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                  termsAccepted
                    ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                    : 'bg-slate-200 dark:bg-white/10 text-slate-500 cursor-not-allowed'
                }`}
              >
                {termsTournament.entryFeeUsdt && termsTournament.entryFeeUsdt > 0
                  ? `Pay ${termsTournament.entryFeeUsdt.toFixed(2)} USDT & Submit`
                  : 'Submit Registration'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Leaderboards */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
              Leaderboards &amp; Match History
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Miniclip-style competitive rank shields, performance badges, and verified match results
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-200 dark:bg-[#0D1A38] border border-slate-300 dark:border-white/10">
            <button
              type="button"
              onClick={() => setLbGame('global')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                lbGame === 'global'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Global XP
            </button>
            {games.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setLbGame(g.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  lbGame === g.id
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {g.title}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 overflow-x-auto">
            {entries.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No completed matches recorded for this filter yet. Play a match to claim #1!
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 dark:border-white/10 text-xs text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-3 px-4">Rank</th>
                    <th className="py-3 px-4">Player &amp; Tier Badge</th>
                    <th className="py-3 px-4 text-right">Wins</th>
                    <th className="py-3 px-4 text-right">Win Rate</th>
                    <th className="py-3 px-4 text-right">XP / Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-white/5">
                  {entries.map((e) => (
                    <tr key={e.userId} className="hover:bg-slate-50 dark:hover:bg-white/5">
                      <td className="py-3 px-4 font-mono font-bold text-amber-400">#{e.rank}</td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <AvatarBadge avatarId={e.avatarId} frameId={e.equippedFrame} username={e.username} size="sm" />
                          <div className="space-y-0.5 min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-white truncate">
                              {e.username}
                            </div>
                            {e.ranking && <RankBadge ranking={e.ranking} compact />}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono">{e.wins}</td>
                      <td className="py-3 px-4 text-right font-mono">{e.winRate}%</td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-amber-400">{e.xp}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Recent Match History</h3>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Completed match logs will appear here.
              </p>
            ) : (
              <div className="space-y-2.5">
                {history.slice(0, 8).map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-white">
                      <span>{m.gameTitle}</span>
                      <span className="font-mono text-slate-400">{m.durationSec}s</span>
                    </div>
                    <div className="text-slate-500 dark:text-slate-300">
                      {m.players
                        .map((p) => `${p.username}${p.isWinner ? ' (W)' : ''}: ${p.score}`)
                        .join(' · ')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};

interface ProfileViewProps {
  user: UserProfile;
  cosmetics: {
    id: string;
    name: string;
    category: string;
    priceCoins: number;
    premiumOnly: boolean;
    description: string;
  }[];
  achievements: Record<string, { title: string; description: string; xpReward: number }>;
  familyGroupId: string | null;
  familyMembers: FamilyMember[];
  pendingFamilyInvites?: FamilyMember[];
  familyChat: ChatMessage[];
  activeRoomCode?: string;
  paymentConfig?: PublicPaymentConfig | null;
  myTransactions?: PaymentTransaction[];
  usdtWallet?: UsdtWallet | null;
  usdtTransfers?: UsdtTransferRecord[];
  onUpdateProfile: (data: {
    username: string;
    bio: string;
    avatarId: string;
    equippedFrame: string;
    country?: string;
    phone?: string;
  }) => void;
  onClaimDaily: () => void;
  onBuyCosmetic: (itemId: string) => void;
  onUpgradePro: (plan: PaymentPlanId) => void;
  onAutoPurchaseUsdt?: (plan: PaymentPlanId, walletPassword: string) => Promise<boolean>;
  onSendUsdt?: (payload: {
    recipient: string;
    amountUsdt: number;
    note?: string;
    walletPassword: string;
  }) => Promise<boolean>;
  onSetWalletPassword?: (payload: {
    newPassword: string;
    currentPassword?: string;
  }) => Promise<boolean>;
  onSubmitDepositUsdt?: (payload: { amountUsdt: number; txHash: string; senderAddress?: string }) => Promise<boolean>;
  onVerifyDepositOnChain?: (transferId: string) => Promise<void>;
  onSubmitCryptoPayment?: (payload: {
    plan: PaymentPlanId;
    currency: CryptoCurrency;
    txHash: string;
    senderAddress?: string;
  }) => Promise<boolean>;
  onVerifyCryptoOnChain?: (txId: string) => Promise<void>;
  onAddFamilyMember: (payload: {
    identifier: string;
    name: string;
    relationship: FamilyRelationship;
  }) => Promise<void>;
  onRespondFamilyInvite?: (memberId: string, action: 'accept' | 'decline') => Promise<void>;
  onRemoveFamilyMember: (memberId: string) => Promise<void>;
  onSendFamilyChat: (text: string) => void;
  onInviteFamilyMember: (member: FamilyMember) => void;
  onToast?: (msg: string) => void;
}

const RELATIONSHIPS: FamilyRelationship[] = [
  'Parent',
  'Spouse',
  'Sibling',
  'Child',
  'Cousin',
  'Relative',
];

const CRYPTO_RATES: Record<CryptoCurrency, number> = {
  USDT: 1,
};

export const ProfileAndRewardsView: React.FC<ProfileViewProps> = ({
  user,
  cosmetics,
  achievements,
  familyGroupId,
  familyMembers,
  pendingFamilyInvites = [],
  familyChat,
  activeRoomCode,
  paymentConfig,
  myTransactions = [],
  usdtWallet,
  usdtTransfers = [],
  onUpdateProfile,
  onClaimDaily,
  onBuyCosmetic,
  onUpgradePro,
  onAutoPurchaseUsdt,
  onSendUsdt,
  onSetWalletPassword,
  onSubmitDepositUsdt,
  onVerifyDepositOnChain,
  onSubmitCryptoPayment,
  onVerifyCryptoOnChain,
  onAddFamilyMember,
  onRespondFamilyInvite,
  onRemoveFamilyMember,
  onSendFamilyChat,
  onInviteFamilyMember,
  onToast,
}) => {
  const [username, setUsername] = useState(user.username);
  const [bio, setBio] = useState(user.bio);
  const [avatarId, setAvatarId] = useState(user.avatarId);
  const [country, setCountry] = useState(user.country || '');
  const [phone, setPhone] = useState(user.phone || '');

  useEffect(() => {
    setUsername(user.username);
    setBio(user.bio);
    setAvatarId(user.avatarId);
    setCountry(user.country || '');
    setPhone(user.phone || '');
  }, [user.id, user.username, user.bio, user.avatarId, user.country, user.phone]);

  // Payment Method Drawer & USDT Checkout states
  const [showPaymentDrawer, setShowPaymentDrawer] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<PaymentPlanId>('premium_monthly');
  const [payMethodTab, setPayMethodTab] = useState<'crypto' | 'standard'>('crypto');
  const [cryptoTxHash, setCryptoTxHash] = useState('');
  const [cryptoSender, setCryptoSender] = useState('');
  const [cryptoBusy, setCryptoBusy] = useState(false);
  const [autoBuyBusy, setAutoBuyBusy] = useState(false);
  const [autoBuyWalletPassword, setAutoBuyWalletPassword] = useState('');
  const [showAutoBuyPwd, setShowAutoBuyPwd] = useState(false);
  const [showExternalTxForm, setShowExternalTxForm] = useState(false);

  // User USDT Multi-Chain Wallet states
  const [walletTab, setWalletTab] = useState<'receive' | 'send' | 'deposit' | 'security' | 'history'>('receive');
  const [sendRecipient, setSendRecipient] = useState('');
  const [sendAmount, setSendAmount] = useState('');
  const [sendNote, setSendNote] = useState('');
  const [sendWalletPassword, setSendWalletPassword] = useState('');
  const [showSendWalletPwd, setShowSendWalletPwd] = useState(false);
  const [sendBusy, setSendBusy] = useState(false);
  const [depAmount, setDepAmount] = useState('');
  const [depTxHash, setDepTxHash] = useState('');
  const [depSender, setDepSender] = useState('');
  const [depBusy, setDepBusy] = useState(false);
  const [pwdCurrent, setPwdCurrent] = useState('');
  const [pwdNew, setPwdNew] = useState('');
  const [pwdConfirm, setPwdConfirm] = useState('');
  const [showPwdCurrent, setShowPwdCurrent] = useState(false);
  const [showPwdNew, setShowPwdNew] = useState(false);
  const [pwdBusy, setPwdBusy] = useState(false);
  const walletSectionRef = useRef<HTMLDivElement | null>(null);

  // Family Zone states
  const [famIdentifier, setFamIdentifier] = useState('');
  const [famName, setFamName] = useState('');
  const [famRel, setFamRel] = useState<FamilyRelationship>('Sibling');
  const [famChatText, setFamChatText] = useState('');
  const [famBusy, setFamBusy] = useState(false);
  const [famRespondBusyId, setFamRespondBusyId] = useState<string | null>(null);

  const xpIntoLevel = user.xp % 250;
  const pct = Math.min(100, Math.round((xpIntoLevel / 250) * 100));
  const myRanking = computePlayerRanking(user);

  const activeChainId = usdtWallet?.activeChain || paymentConfig?.activeChain || 'TRC20';
  const activeChainName =
    usdtWallet?.networkLabel || paymentConfig?.activeChainName || 'Tron (TRC20)';
  const treasuryAddress =
    paymentConfig?.activeChainAddress || paymentConfig?.wallets?.[0]?.address || '';

  const activePlanObj =
    paymentConfig?.plans.find((p) => p.id === selectedPlan) || {
      id: 'premium_monthly' as PaymentPlanId,
      label: 'Hive Pro Monthly',
      description: '2x daily coins, Royal cosmetics, Pro tournaments + 500 bonus coins.',
      amountUsd: 5.99,
      coinsBonus: 500,
      grantsPro: true,
    };
  const estimatedUsdtAmount = (activePlanObj.amountUsd / (CRYPTO_RATES.USDT || 1)).toFixed(2);
  const walletBalanceUsdt = usdtWallet?.balanceUsdt ?? 0;
  const hasEnoughUsdtForPlan = walletBalanceUsdt >= activePlanObj.amountUsd;

  const familyInviteUrl =
    typeof window !== 'undefined'
      ? activeRoomCode
        ? `${window.location.origin}/?invite=${activeRoomCode}`
        : `${window.location.origin}/?invite=FAMILY`
      : '/';
  const familyInviteMsg = activeRoomCode
    ? `${user.username} invited you to our Play Hive Family game room (${activeRoomCode}):`
    : `${user.username} invited you to join our Play Hive Family Zone and play Ludo together:`;

  const handleAddFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!famIdentifier.trim() && !famName.trim()) return;
    setFamBusy(true);
    try {
      await onAddFamilyMember({
        identifier: famIdentifier.trim(),
        name: famName.trim(),
        relationship: famRel,
      });
      setFamIdentifier('');
      setFamName('');
    } finally {
      setFamBusy(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Profile Card + Miniclip Rank Shield */}
        <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-5">
          <div className="flex items-center gap-4">
            <AvatarBadge avatarId={avatarId} frameId={user.equippedFrame} username={username} size="lg" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white truncate">
                  {user.username}
                </h2>
                {user.subscription === 'premium' && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 shrink-0">
                    <Crown className="w-3.5 h-3.5" /> Hive Pro
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Level {user.level} · {user.xp} XP · {user.coins} Hive Coins
              </p>
              <p className="text-[11px] font-mono text-slate-400 mt-0.5 truncate">
                ID: {user.id}
              </p>
            </div>
          </div>

          <RankBadge ranking={myRanking} />

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Level {user.level} Progress</span>
              <span className="font-mono">{xpIntoLevel}/250 XP</span>
            </div>
            <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
              <div className="h-full bg-amber-400 rounded-full" style={{ width: `${pct}%` }} />
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2 py-3 border-y border-slate-200 dark:border-white/10 text-center">
            <div>
              <div className="font-mono text-base font-bold text-slate-900 dark:text-white">
                {user.stats.matchesPlayed}
              </div>
              <div className="text-[11px] text-slate-500">Matches</div>
            </div>
            <div>
              <div className="font-mono text-base font-bold text-emerald-400">{user.stats.wins}</div>
              <div className="text-[11px] text-slate-500">Wins</div>
            </div>
            <div>
              <div className="font-mono text-base font-bold text-sky-400">{myRanking.winRate}%</div>
              <div className="text-[11px] text-slate-500">Win Rate</div>
            </div>
            <div>
              <div className="font-mono text-base font-bold text-amber-400">{user.stats.bestStreak}</div>
              <div className="text-[11px] text-slate-500">Best Streak</div>
            </div>
          </div>

          <div className="space-y-3">
            {user.authProvider === 'google' && (!user.phone || !user.country || user.country === 'Global') && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-400/30 text-xs text-amber-500 dark:text-amber-300">
                Signed in with Google — add your <strong>Phone Number</strong> and select your <strong>Country</strong> below to complete your profile.
              </div>
            )}
            <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
              Display Username
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
              Player Bio
              <input
                type="text"
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
              Country
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
              >
                <option value="">Select Country</option>
                {country && !WORLD_COUNTRIES.includes(country) && (
                  <option value={country}>{country}</option>
                )}
                {WORLD_COUNTRIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
              Phone Number
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. +1 555 234 5678"
                className="mt-1 w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-sm text-slate-900 dark:text-white"
              />
            </label>
            <div>
              <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                Select Avatar
              </span>
              <div className="flex flex-wrap gap-2">
                {AVATAR_OPTIONS.filter((a) => a !== 'bee_bot').map((av) => (
                  <button
                    key={av}
                    type="button"
                    onClick={() => setAvatarId(av)}
                    className={`p-1 rounded-xl border cursor-pointer ${
                      avatarId === av ? 'border-amber-400 bg-amber-500/15' : 'border-transparent'
                    }`}
                  >
                    <AvatarBadge avatarId={av} frameId={user.equippedFrame} username={username} size="sm" />
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                onUpdateProfile({
                  username,
                  bio,
                  avatarId,
                  equippedFrame: user.equippedFrame,
                  country: country.trim() || undefined,
                  phone: phone.trim(),
                })
              }
              className="w-full min-h-[42px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer"
            >
              Save Profile
            </button>
          </div>
        </div>

        {/* Right: Daily Rewards, Performance Badges, Cosmetics Shop, Achievements */}
        <div className="lg:col-span-7 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-amber-400 font-bold text-sm">
                  <Gift className="w-4 h-4" /> Daily Hive Reward
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Claim +60 XP and +{user.subscription === 'premium' ? 150 : 75} Hive Coins every 24 hours.
                </p>
              </div>
              <button
                type="button"
                onClick={onClaimDaily}
                className="min-h-[42px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs cursor-pointer"
              >
                Claim Daily Reward
              </button>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-amber-400 font-bold text-sm">
                    <Crown className="w-4 h-4" /> Hive Pro &amp; Coin Store
                  </div>
                  {user.subscription === 'premium' && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                      <Check className="w-3.5 h-3.5" /> Pro Active
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {user.subscription === 'premium'
                    ? 'Hive Pro active: 2x daily coins, Royal cosmetics, Pro tournaments. You can also buy Coin Packs.'
                    : 'Unlock 2x daily coins, Royal cosmetics, and Pro tournaments or buy Hive Coins.'}
                </p>
              </div>

              {paymentConfig && !paymentConfig.showPaymentMethods ? (
                <div className="px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <EyeOff className="w-4 h-4 shrink-0" />
                  <span>Payment methods are currently hidden by administrator.</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowPaymentDrawer((v) => !v)}
                  className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {showPaymentDrawer ? (
                    <>
                      <EyeOff className="w-4 h-4" /> Hide Payment Method
                    </>
                  ) : (
                    <>
                      <Wallet className="w-4 h-4" /> Show Payment Method
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Collapsible Crypto & Standard Payment Drawer */}
          {showPaymentDrawer && (!paymentConfig || paymentConfig.showPaymentMethods) && (
            <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-amber-400/30 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-amber-400" />
                  Select Plan &amp; Payment Method
                </h3>
                <div className="flex items-center gap-2">
                  {(!paymentConfig || paymentConfig.cryptoEnabled) && (
                    <button
                      type="button"
                      onClick={() => setPayMethodTab('crypto')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                        payMethodTab === 'crypto'
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-100 dark:bg-[#13244A] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Wallet className="w-3.5 h-3.5" /> Crypto Payment
                    </button>
                  )}
                  {(!paymentConfig || paymentConfig.standardEnabled) && (
                    <button
                      type="button"
                      onClick={() => setPayMethodTab('standard')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                        payMethodTab === 'standard'
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-100 dark:bg-[#13244A] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <CreditCard className="w-3.5 h-3.5" /> Standard Checkout
                    </button>
                  )}
                </div>
              </div>

              {/* Plan Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(paymentConfig?.plans || [activePlanObj]).map((plan) => (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setSelectedPlan(plan.id)}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      selectedPlan === plan.id
                        ? 'border-amber-400 bg-amber-500/10'
                        : 'border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#13244A]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-bold text-slate-900 dark:text-white">
                      <span>{plan.label}</span>
                      <span className="font-mono text-amber-400">${plan.amountUsd.toFixed(2)}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      {plan.description}
                    </p>
                  </button>
                ))}
              </div>

              {payMethodTab === 'crypto' && (!paymentConfig || paymentConfig.cryptoEnabled) ? (
                <div className="space-y-3 p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-400 font-bold">
                        USDT ONLY
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-400 font-semibold">
                        Chain: {activeChainName} ({activeChainId})
                      </span>
                    </div>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      Your Wallet: {walletBalanceUsdt.toFixed(2)} USDT
                    </span>
                  </div>

                  {/* Primary: Player USDT Wallet -> Admin Wallet Auto-Verified Purchase */}
                  <div className="p-3.5 rounded-xl bg-white dark:bg-[#0D1A38] border border-emerald-400/30 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          Instant Auto-Verified Wallet Transfer
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Transfers {estimatedUsdtAmount} USDT from your Play Hive USDT Wallet to Admin Treasury on {activeChainId} and activates immediately.
                        </p>
                      </div>
                      <span className="font-mono font-bold text-base text-amber-400">
                        {estimatedUsdtAmount} USDT
                      </span>
                    </div>

                    {!usdtWallet?.hasWalletPassword ? (
                      <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/30 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="text-amber-500 dark:text-amber-300 font-semibold">
                          Set your USDT Wallet Password before paying with your wallet.
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setWalletTab('security');
                            walletSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
                          }}
                          className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold cursor-pointer"
                        >
                          Set Wallet Password
                        </button>
                      </div>
                    ) : (
                      <div className="relative">
                        <input
                          type={showAutoBuyPwd ? 'text' : 'password'}
                          value={autoBuyWalletPassword}
                          onChange={(e) => setAutoBuyWalletPassword(e.target.value)}
                          placeholder="Enter USDT Wallet Password to authorize payment *"
                          className="w-full px-3 py-2 pr-9 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAutoBuyPwd((v) => !v)}
                          aria-label={showAutoBuyPwd ? 'Hide wallet password' : 'Show wallet password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                        >
                          {showAutoBuyPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={
                        autoBuyBusy ||
                        !hasEnoughUsdtForPlan ||
                        !onAutoPurchaseUsdt ||
                        !usdtWallet?.hasWalletPassword
                      }
                      onClick={async () => {
                        if (!onAutoPurchaseUsdt) return;
                        if (!autoBuyWalletPassword.trim()) {
                          onToast?.('Enter your USDT Wallet Password to confirm payment');
                          return;
                        }
                        setAutoBuyBusy(true);
                        try {
                          const ok = await onAutoPurchaseUsdt(
                            activePlanObj.id,
                            autoBuyWalletPassword
                          );
                          if (ok) setAutoBuyWalletPassword('');
                        } finally {
                          setAutoBuyBusy(false);
                        }
                      }}
                      className="w-full min-h-[42px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-xs cursor-pointer"
                    >
                      {autoBuyBusy
                        ? 'Validating & Completing USDT Transfer...'
                        : hasEnoughUsdtForPlan
                        ? `Pay ${estimatedUsdtAmount} USDT from My Wallet (Auto-Complete)`
                        : `Insufficient USDT Balance (${walletBalanceUsdt.toFixed(2)} / ${estimatedUsdtAmount} USDT)`}
                    </button>
                  </div>

                  {/* Secondary: External Chain Deposit TxHash Submission */}
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setShowExternalTxForm((v) => !v)}
                      className="text-[11px] font-semibold text-amber-500 hover:underline cursor-pointer"
                    >
                      {showExternalTxForm
                        ? 'Hide external USDT TxHash submission ▲'
                        : `Or send ${estimatedUsdtAmount} USDT externally on ${activeChainId} & submit TxHash ▼`}
                    </button>
                  </div>

                  {showExternalTxForm && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!onSubmitCryptoPayment) return;
                        setCryptoBusy(true);
                        try {
                          const ok = await onSubmitCryptoPayment({
                            plan: activePlanObj.id,
                            currency: 'USDT',
                            txHash: cryptoTxHash.trim(),
                            senderAddress: cryptoSender.trim() || undefined,
                          });
                          if (ok) {
                            setCryptoTxHash('');
                            setCryptoSender('');
                          }
                        } finally {
                          setCryptoBusy(false);
                        }
                      }}
                      className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-white/10"
                    >
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {paymentConfig?.cryptoInstructions}
                      </p>

                      <div className="p-3 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 flex flex-col sm:flex-row items-center gap-3">
                        {treasuryAddress && (
                          <div className="p-1.5 rounded-lg bg-white border border-slate-200 shrink-0">
                            <QRCodeSVG value={treasuryAddress} size={88} />
                          </div>
                        )}
                        <div className="flex-1 min-w-0 space-y-1.5 w-full">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-400">Treasury Address ({activeChainName})</span>
                            <span className="font-mono font-bold text-amber-400">
                              {estimatedUsdtAmount} USDT
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200 dark:border-white/10">
                            <span className="font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all">
                              {treasuryAddress || 'Treasury address configuring...'}
                            </span>
                            {treasuryAddress && (
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard?.writeText(treasuryAddress);
                                  onToast?.(`USDT (${activeChainId}) treasury address copied!`);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#13244A] text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                              >
                                <Copy className="w-3 h-3" /> Copy
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          required
                          minLength={16}
                          maxLength={128}
                          value={cryptoTxHash}
                          onChange={(e) => setCryptoTxHash(e.target.value)}
                          placeholder="Paste USDT Transaction Hash / TxID *"
                          className="px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 font-mono text-xs"
                        />
                        <input
                          maxLength={128}
                          value={cryptoSender}
                          onChange={(e) => setCryptoSender(e.target.value)}
                          placeholder="Your External Wallet Address (optional)"
                          className="px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 font-mono text-xs"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={cryptoBusy}
                        className="w-full min-h-[40px] rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-xs cursor-pointer"
                      >
                        {cryptoBusy
                          ? 'Submitting USDT Payment...'
                          : `Submit External ${estimatedUsdtAmount} USDT Payment`}
                      </button>
                    </form>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {activePlanObj.label} — ${activePlanObj.amountUsd.toFixed(2)}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Instant checkout with +{activePlanObj.coinsBonus} Hive Coins.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onUpgradePro(activePlanObj.id)}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold cursor-pointer"
                  >
                    Pay ${activePlanObj.amountUsd.toFixed(2)} Now
                  </button>
                </div>
              )}

              {myTransactions.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-white/10">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Your Recent Purchases
                  </div>
                  {myTransactions.slice(0, 5).map((tx) => (
                    <div
                      key={tx.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#13244A] text-[11px]"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <span className="font-semibold text-slate-800 dark:text-slate-200 block">
                          {tx.plan} · ${tx.amountUsd.toFixed(2)}{' '}
                          {tx.paymentMethod === 'crypto' ? `(${tx.cryptoAmount} USDT · ${tx.cryptoNetwork || activeChainId})` : '(Standard)'}
                        </span>
                        {tx.verificationMessage && (
                          <span className="text-[10px] text-slate-400 block truncate max-w-md">
                            {tx.verificationMessage}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {tx.explorerUrl && (
                          <a
                            href={tx.explorerUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 text-sky-400 hover:underline font-semibold"
                          >
                            Explorer <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {tx.status === 'pending' && tx.paymentMethod === 'crypto' && onVerifyCryptoOnChain && (
                          <button
                            type="button"
                            onClick={() => onVerifyCryptoOnChain(tx.id)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/15 text-sky-400 font-semibold cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" /> Check
                          </button>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${
                            tx.status === 'completed'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : tx.status === 'pending'
                              ? 'bg-amber-500/15 text-amber-400'
                              : 'bg-rose-500/15 text-rose-400'
                          }`}
                        >
                          {tx.onChainVerified && tx.status === 'pending' ? 'verified' : tx.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Player Multi-Chain USDT Wallet (USDT-Only: Receive + QR, Send + Password, Deposit, Security & Ledger) */}
          {paymentConfig?.showCryptoWallet !== false && usdtWallet && (
            <>
            <div
              ref={walletSectionRef}
              className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-emerald-400" />
                    My USDT Crypto Wallet
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Platform-wide active chain: <strong className="text-amber-400">{activeChainName} ({activeChainId})</strong> · USDT only ·{' '}
                    <span className={usdtWallet.hasWalletPassword ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold'}>
                      {usdtWallet.hasWalletPassword ? 'Password Protected' : 'Wallet Password Not Set'}
                    </span>
                  </p>
                </div>
                <div className="text-right">
                  <div className="font-mono text-xl font-extrabold text-emerald-400">
                    {usdtWallet.balanceUsdt.toFixed(2)} <span className="text-xs">USDT</span>
                  </div>
                  <div className="text-[10px] text-slate-400">
                    In: {usdtWallet.totalReceivedUsdt.toFixed(2)} · Out: {usdtWallet.totalSentUsdt.toFixed(2)} USDT
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-white/10 pb-2.5 text-xs font-semibold">
                {(
                  [
                    { id: 'receive', label: 'Receive USDT', icon: <ArrowDownLeft className="w-3.5 h-3.5" /> },
                    { id: 'send', label: 'Send USDT', icon: <ArrowUpRight className="w-3.5 h-3.5" /> },
                    { id: 'deposit', label: 'External Deposit', icon: <Wallet className="w-3.5 h-3.5" /> },
                    {
                      id: 'security',
                      label: usdtWallet.hasWalletPassword ? 'Wallet Password' : 'Set Password *',
                      icon: <KeyRound className="w-3.5 h-3.5" />,
                    },
                    { id: 'history', label: `History (${usdtTransfers.length})`, icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setWalletTab(t.id)}
                    className={`px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 cursor-pointer ${
                      walletTab === t.id
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-100 dark:bg-[#13244A] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {t.icon}
                    {t.label}
                  </button>
                ))}
              </div>

              {walletTab === 'receive' && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      Your USDT Receive Address &amp; QR ({activeChainName})
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 text-[10px] font-bold">
                      {activeChainId}
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row items-center gap-4">
                    <div className="p-2 rounded-xl bg-white border border-slate-200 shrink-0">
                      <QRCodeSVG value={usdtWallet.address} size={124} />
                    </div>
                    <div className="flex-1 min-w-0 w-full space-y-2.5">
                      <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10">
                        <span className="font-mono text-[11px] text-slate-900 dark:text-white break-all">
                          {usdtWallet.address}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(usdtWallet.address);
                            onToast?.(`Your ${activeChainId} USDT address copied!`);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" /> Copy
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Scan the QR code or share this {activeChainId} address (or username <strong>{user.username}</strong>) to receive USDT from friends or match payouts.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {walletTab === 'send' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!onSendUsdt) return;
                    if (!usdtWallet.hasWalletPassword) {
                      onToast?.('Set your Wallet Password first under Wallet Password.');
                      setWalletTab('security');
                      return;
                    }
                    const amt = Number(sendAmount);
                    if (!Number.isFinite(amt) || amt < 0.01) {
                      onToast?.('Enter a valid USDT amount (min 0.01)');
                      return;
                    }
                    if (!sendWalletPassword.trim()) {
                      onToast?.('Enter your USDT Wallet Password to confirm transfer');
                      return;
                    }
                    setSendBusy(true);
                    try {
                      const ok = await onSendUsdt({
                        recipient: sendRecipient.trim(),
                        amountUsdt: amt,
                        note: sendNote.trim() || undefined,
                        walletPassword: sendWalletPassword,
                      });
                      if (ok) {
                        setSendRecipient('');
                        setSendAmount('');
                        setSendNote('');
                        setSendWalletPassword('');
                      }
                    } finally {
                      setSendBusy(false);
                    }
                  }}
                  className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 space-y-3 text-xs"
                >
                  {!usdtWallet.hasWalletPassword && (
                    <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/30 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-amber-500 dark:text-amber-300 font-semibold">
                        You must set a USDT Wallet Password before sending USDT.
                      </span>
                      <button
                        type="button"
                        onClick={() => setWalletTab('security')}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold cursor-pointer"
                      >
                        Set Password Now
                      </button>
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      required
                      value={sendRecipient}
                      onChange={(e) => setSendRecipient(e.target.value)}
                      placeholder="Recipient Username, User ID, or USDT Address *"
                      className="px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 font-mono text-xs"
                    />
                    <input
                      required
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={sendAmount}
                      onChange={(e) => setSendAmount(e.target.value)}
                      placeholder="Amount (USDT) *"
                      className="px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 font-mono text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="relative">
                      <input
                        required
                        type={showSendWalletPwd ? 'text' : 'password'}
                        value={sendWalletPassword}
                        onChange={(e) => setSendWalletPassword(e.target.value)}
                        placeholder="USDT Wallet Password *"
                        className="w-full px-3 py-2 pr-9 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSendWalletPwd((v) => !v)}
                        aria-label={showSendWalletPwd ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                      >
                        {showSendWalletPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        value={sendNote}
                        onChange={(e) => setSendNote(e.target.value)}
                        placeholder="Optional memo / note"
                        maxLength={120}
                        className="flex-1 min-w-[120px] px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setSendRecipient('admin_treasury')}
                        className="px-2.5 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-[11px] font-semibold text-amber-400 shrink-0 cursor-pointer"
                      >
                        Treasury
                      </button>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={sendBusy || !usdtWallet.hasWalletPassword}
                    className="w-full min-h-[40px] rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    {sendBusy ? 'Verifying & Sending USDT...' : `Verify Password & Send USDT on ${activeChainId}`}
                  </button>
                </form>
              )}

              {walletTab === 'deposit' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!onSubmitDepositUsdt) return;
                    const amt = Number(depAmount);
                    if (!Number.isFinite(amt) || amt < 1) {
                      onToast?.('Minimum external USDT deposit is 1.00 USDT');
                      return;
                    }
                    setDepBusy(true);
                    try {
                      const ok = await onSubmitDepositUsdt({
                        amountUsdt: amt,
                        txHash: depTxHash.trim(),
                        senderAddress: depSender.trim() || undefined,
                      });
                      if (ok) {
                        setDepAmount('');
                        setDepTxHash('');
                        setDepSender('');
                      }
                    } finally {
                      setDepBusy(false);
                    }
                  }}
                  className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 space-y-2.5 text-xs"
                >
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Send USDT on <strong>{activeChainName} ({activeChainId})</strong> to the Play Hive Treasury Deposit Address below, then submit your TxHash for live on-chain verification.
                  </p>
                  {treasuryAddress && (
                    <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10">
                      <span className="font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all">
                        {treasuryAddress}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(treasuryAddress);
                          onToast?.(`Treasury ${activeChainId} deposit address copied!`);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold text-[11px] shrink-0 cursor-pointer"
                      >
                        Copy
                      </button>
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      required
                      type="number"
                      step="0.01"
                      min="1"
                      value={depAmount}
                      onChange={(e) => setDepAmount(e.target.value)}
                      placeholder="Amount (USDT) *"
                      className="px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 font-mono text-xs"
                    />
                    <input
                      required
                      minLength={16}
                      maxLength={128}
                      value={depTxHash}
                      onChange={(e) => setDepTxHash(e.target.value)}
                      placeholder="External TxHash *"
                      className="px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 font-mono text-xs"
                    />
                    <input
                      maxLength={128}
                      value={depSender}
                      onChange={(e) => setDepSender(e.target.value)}
                      placeholder="Sender Address (optional)"
                      className="px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 font-mono text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={depBusy}
                    className="w-full min-h-[40px] rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    {depBusy ? 'Verifying On-Chain...' : `Verify & Submit ${activeChainId} USDT Deposit`}
                  </button>
                </form>
              )}

              {walletTab === 'security' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!onSetWalletPassword) return;
                    if (pwdNew.trim().length < 4 || pwdNew.trim().length > 32) {
                      onToast?.('Wallet Password must be 4 to 32 characters');
                      return;
                    }
                    if (pwdNew !== pwdConfirm) {
                      onToast?.('Wallet Password and confirmation do not match');
                      return;
                    }
                    setPwdBusy(true);
                    try {
                      const ok = await onSetWalletPassword({
                        newPassword: pwdNew.trim(),
                        currentPassword: usdtWallet.hasWalletPassword ? pwdCurrent : undefined,
                      });
                      if (ok) {
                        setPwdCurrent('');
                        setPwdNew('');
                        setPwdConfirm('');
                      }
                    } finally {
                      setPwdBusy(false);
                    }
                  }}
                  className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <KeyRound className="w-4 h-4 text-amber-400" />
                      {usdtWallet.hasWalletPassword ? 'Change USDT Wallet Password' : 'Set USDT Wallet Password'}
                    </div>
                    <span
                      className={`text-[11px] font-semibold ${
                        usdtWallet.hasWalletPassword ? 'text-emerald-400' : 'text-amber-400'
                      }`}
                    >
                      {usdtWallet.hasWalletPassword ? 'Active' : 'Required for Sending & Paid Rooms'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Your Wallet Password is required whenever you send USDT, auto-buy packages, or enter paid private matches.
                  </p>

                  {usdtWallet.hasWalletPassword && (
                    <div className="relative">
                      <input
                        required
                        type={showPwdCurrent ? 'text' : 'password'}
                        value={pwdCurrent}
                        onChange={(e) => setPwdCurrent(e.target.value)}
                        placeholder="Current Wallet Password (or account login password) *"
                        className="w-full px-3 py-2 pr-9 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPwdCurrent((v) => !v)}
                        aria-label={showPwdCurrent ? 'Hide current password' : 'Show current password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                      >
                        {showPwdCurrent ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="relative">
                      <input
                        required
                        minLength={4}
                        maxLength={32}
                        type={showPwdNew ? 'text' : 'password'}
                        value={pwdNew}
                        onChange={(e) => setPwdNew(e.target.value)}
                        placeholder="New Wallet Password (4-32 chars) *"
                        className="w-full px-3 py-2 pr-9 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPwdNew((v) => !v)}
                        aria-label={showPwdNew ? 'Hide new password' : 'Show new password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                      >
                        {showPwdNew ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <input
                      required
                      minLength={4}
                      maxLength={32}
                      type={showPwdNew ? 'text' : 'password'}
                      value={pwdConfirm}
                      onChange={(e) => setPwdConfirm(e.target.value)}
                      placeholder="Confirm Wallet Password *"
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={pwdBusy}
                    className="w-full min-h-[40px] rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    {pwdBusy
                      ? 'Saving Wallet Password...'
                      : usdtWallet.hasWalletPassword
                      ? 'Update Wallet Password'
                      : 'Save Wallet Password'}
                  </button>
                </form>
              )}

              {walletTab === 'history' && (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {usdtTransfers.length === 0 ? (
                    <p className="text-xs text-slate-400">No USDT wallet transfers recorded yet.</p>
                  ) : (
                    usdtTransfers.map((tr) => {
                      const isIncoming = tr.toOwnerId === usdtWallet.ownerId;
                      const typeLabel =
                        tr.type === 'match_entry'
                          ? 'Match Entry Escrow'
                          : tr.type === 'match_prize'
                          ? 'Winning Prize'
                          : tr.type === 'match_refund'
                          ? 'Escrow Refund'
                          : tr.type === 'purchase_auto'
                          ? 'Auto Store Buy'
                          : tr.type === 'deposit_external'
                          ? 'External Deposit'
                          : tr.type === 'admin_send'
                          ? 'Admin Transfer'
                          : tr.type === 'treasury_topup'
                          ? 'Treasury Mint'
                          : 'P2P Transfer';
                      return (
                        <div
                          key={tr.id}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/5 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                              {isIncoming ? (
                                <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              ) : (
                                <ArrowUpRight className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                              )}
                              <span>
                                {isIncoming
                                  ? `From ${tr.fromUsername}`
                                  : `To ${tr.toUsername}`}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400">
                                ({typeLabel} · {tr.chain})
                              </span>
                            </div>
                            <div className="text-[11px] font-mono text-slate-400 truncate flex items-center gap-2">
                              <span className="truncate">
                                {tr.note ? `${tr.note} · ` : ''}Tx: {tr.txHash}
                              </span>
                              {tr.explorerUrl && (
                                <a
                                  href={tr.explorerUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-0.5 text-sky-400 hover:underline shrink-0"
                                >
                                  Explorer <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                            {tr.verificationMessage && (
                              <div className="text-[10px] text-slate-400 truncate">
                                {tr.verificationMessage}
                              </div>
                            )}
                          </div>
                          <div className="text-right space-y-1">
                            <div
                              className={`font-mono font-bold ${
                                isIncoming ? 'text-emerald-400' : 'text-amber-400'
                              }`}
                            >
                              {isIncoming ? '+' : '-'}
                              {tr.amountUsdt.toFixed(2)} USDT
                            </div>
                            <div className="flex items-center justify-end gap-1.5">
                              {tr.type === 'deposit_external' &&
                                tr.status === 'pending' &&
                                onVerifyDepositOnChain && (
                                  <button
                                    type="button"
                                    onClick={() => onVerifyDepositOnChain(tr.id)}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 text-[10px] font-semibold cursor-pointer"
                                  >
                                    <RefreshCw className="w-2.5 h-2.5" /> Re-check
                                  </button>
                                )}
                              <span
                                className={`text-[10px] font-bold uppercase ${
                                  tr.status === 'completed'
                                    ? 'text-emerald-400'
                                    : tr.status === 'pending'
                                    ? 'text-amber-400'
                                    : 'text-rose-400'
                                }`}
                              >
                                {tr.onChainVerified && tr.status === 'pending' ? 'on-chain verified' : tr.status}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Admin-Controlled Promotion Area under Crypto Wallet (Buy USDT via Partner Exchange / Wallet) */}
            {(() => {
              const promo = paymentConfig?.walletPromo;
              if (!promo || !promo.published) return null;
              const safeUrl = getSafeHttpUrl(promo.buttonUrl);
              const hasTitle = Boolean(promo.title?.trim());
              const hasText = Boolean(promo.text?.trim());
              if (!hasTitle && !hasText && !safeUrl) return null;

              return (
                <div className="rounded-2xl bg-gradient-to-r from-emerald-500/12 via-amber-500/10 to-sky-500/12 border border-emerald-500/30 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-display font-bold text-slate-900 dark:text-white">
                        <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                        <span>{hasTitle ? promo.title : 'Get USDT'}</span>
                      </span>
                      {usdtWallet.balanceUsdt <= 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-500 dark:text-amber-300 text-[10px] font-bold">
                          0.00 USDT Balance
                        </span>
                      )}
                    </div>
                    {hasText && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {promo.text}
                      </p>
                    )}
                  </div>
                  {safeUrl && (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[42px] px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs inline-flex items-center justify-center gap-2 shrink-0 shadow-sm transition-colors"
                    >
                      <span>{promo.buttonLabel?.trim() || 'Buy USDT'}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              );
            })()}
            </>
          )}

          {/* Miniclip-Style Performance Badges */}
          <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-400" />
                Competitive Performance Badges ({myRanking.earnedBadges.length}/
                {PERFORMANCE_BADGE_CATALOG.length})
              </h3>
              <span className="font-mono text-xs font-bold text-amber-500">
                {myRanking.rankScore} Rank Score
              </span>
            </div>
            <PerformanceBadgeList badges={myRanking.earnedBadges} />
          </div>

          {/* Cosmetic Inventory & Store */}
          <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400" />
                Cosmetic Frames &amp; Inventory
              </h3>
              <span className="font-mono text-xs font-bold text-amber-400 flex items-center gap-1">
                <Coins className="w-3.5 h-3.5" /> {user.coins} Coins
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {cosmetics.map((item) => {
                const owned = user.cosmeticsOwned.includes(item.id);
                const equipped = user.equippedFrame === item.id;
                return (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">
                        {item.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {item.premiumOnly ? 'Pro · ' : ''}
                        {item.priceCoins === 0 ? 'Starter' : `${item.priceCoins} Coins`}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onBuyCosmetic(item.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
                        equipped
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                          : owned
                          ? 'bg-slate-200 dark:bg-white/10 text-slate-900 dark:text-white'
                          : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                      }`}
                    >
                      {equipped ? 'Equipped' : owned ? 'Equip' : 'Unlock'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Achievements */}
          <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-5 space-y-3">
            <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-400" />
              Achievements ({user.achievements.length}/{Object.keys(achievements).length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {Object.entries(achievements).map(([id, def]) => {
                const unlocked = user.achievements.includes(id);
                return (
                  <div
                    key={id}
                    className={`p-3 rounded-xl border text-xs ${
                      unlocked
                        ? 'border-amber-400/40 bg-amber-500/10'
                        : 'border-slate-200 dark:border-white/10 opacity-60'
                    }`}
                  >
                    <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-white">
                      <span className="flex items-center gap-1.5">
                        <Flame className="w-3.5 h-3.5 text-amber-400" />
                        {def.title}
                      </span>
                      <span className="font-mono text-amber-400">+{def.xpReward} XP</span>
                    </div>
                    <p className="mt-1 text-slate-500 dark:text-slate-400">{def.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* FAMILY ZONE INSIDE PROFILE DASHBOARD */}
      <section className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <HeartHandshake className="w-5 h-5 text-amber-400" />
              Family Zone ({familyMembers.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Add or remove family members, send game invites via WhatsApp / IMO / Messenger, and chat live in your private Family Circle.
            </p>
          </div>
          {familyGroupId && (
            <span className="font-mono text-[11px] text-slate-400">
              Circle: {familyGroupId}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left 7 cols: Pending Invites, Add Member, Members Roster, External Share */}
          <div className="lg:col-span-7 space-y-5">
            {pendingFamilyInvites.length > 0 && (
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-400/35 space-y-3">
                <div className="text-xs font-bold text-amber-500 dark:text-amber-300 flex items-center gap-1.5">
                  <Clock className="w-4 h-4" />
                  Incoming Family Zone Invitations ({pendingFamilyInvites.length})
                </div>
                <div className="space-y-2">
                  {pendingFamilyInvites.map((inv) => {
                    const isBusy = famRespondBusyId === inv.id;
                    return (
                      <div
                        key={inv.id}
                        className="p-3 rounded-xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <AvatarBadge
                            avatarId={inv.avatarId}
                            frameId="frame_honeycomb"
                            username={inv.name}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              {inv.name}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Invited you as <span className="text-amber-400 font-semibold">{inv.relationship}</span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy || !onRespondFamilyInvite}
                            onClick={async () => {
                              if (!onRespondFamilyInvite) return;
                              setFamRespondBusyId(inv.id);
                              try {
                                await onRespondFamilyInvite(inv.id, 'accept');
                              } finally {
                                setFamRespondBusyId(null);
                              }
                            }}
                            className="min-h-[34px] px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Accept
                          </button>
                          <button
                            type="button"
                            disabled={isBusy || !onRespondFamilyInvite}
                            onClick={async () => {
                              if (!onRespondFamilyInvite) return;
                              setFamRespondBusyId(inv.id);
                              try {
                                await onRespondFamilyInvite(inv.id, 'decline');
                              } finally {
                                setFamRespondBusyId(null);
                              }
                            }}
                            className="min-h-[34px] px-3 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-50 text-rose-400 font-semibold text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                            Decline
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <form
              onSubmit={handleAddFamily}
              className="p-4 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 space-y-3"
            >
              <div>
                <div className="text-xs font-bold text-slate-800 dark:text-white">
                  Invite / Add Family Member
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Registered Play Hive members receive a real-time notification and join your circle once they accept.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={famIdentifier}
                  onChange={(e) => setFamIdentifier(e.target.value)}
                  placeholder="Play Hive User ID / Email / Phone"
                  className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#071127] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  value={famName}
                  onChange={(e) => setFamName(e.target.value)}
                  placeholder="Display Name (optional)"
                  className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#071127] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                />
                <select
                  value={famRel}
                  onChange={(e) => setFamRel(e.target.value as FamilyRelationship)}
                  className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#071127] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white"
                >
                  {RELATIONSHIPS.map((rel) => (
                    <option key={rel} value={rel}>
                      {rel}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={famBusy || (!famIdentifier.trim() && !famName.trim())}
                className="min-h-[40px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                {famBusy
                  ? 'Sending...'
                  : famIdentifier.trim()
                  ? 'Send Family Invite'
                  : 'Add to Family Zone'}
              </button>
            </form>

            {/* Family Members Roster */}
            <div className="space-y-2.5">
              {familyMembers.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                  No family members connected yet. Send a Family Zone invite above!
                </p>
              ) : (
                familyMembers.map((m) => {
                  const isPending = m.status === 'pending';
                  return (
                    <div
                      key={m.id}
                      className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <AvatarBadge
                          avatarId={m.avatarId}
                          frameId="frame_honeycomb"
                          username={m.name}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 dark:text-white truncate flex flex-wrap items-center gap-1.5">
                            <span>{m.name}</span>
                            <span className="text-xs font-semibold text-amber-500">
                              ({m.relationship})
                            </span>
                            {isPending && (
                              <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/30 text-[10px] font-bold text-amber-400 uppercase">
                                Pending Acceptance
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {isPending
                              ? 'Invitation sent · waiting for acceptance'
                              : m.isRegistered
                              ? `Connected · ${m.onlineStatus?.replace('_', ' ') || 'online'}`
                              : `Contact: ${m.contactOrHandle}`}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {!isPending && (
                          <button
                            type="button"
                            onClick={() => onInviteFamilyMember(m)}
                            className="min-h-[34px] px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Gamepad2 className="w-3.5 h-3.5" />
                            Invite
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onRemoveFamilyMember(m.id)}
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-400 cursor-pointer"
                          title={isPending ? `Cancel invite to ${m.name}` : `Remove ${m.name}`}
                          aria-label={isPending ? `Cancel invite to ${m.name}` : `Remove ${m.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-white/10 space-y-2">
              <div className="text-xs font-bold text-slate-800 dark:text-white">
                Invite Family via WhatsApp, IMO or Messenger
              </div>
              <InviteShareBar
                inviteUrl={familyInviteUrl}
                title="Join our Play Hive Family Circle!"
                message={familyInviteMsg}
                onToast={onToast}
              />
            </div>
          </div>

          {/* Right 5 cols: Live Family Chat */}
          <div className="lg:col-span-5 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 p-4 flex flex-col h-[420px]">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-amber-400" />
                Family Chat
              </h3>
              <span className="text-[11px] text-slate-400">Private Circle</span>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1 text-xs">
              {familyChat.length === 0 ? (
                <p className="text-slate-500 dark:text-slate-400">
                  No family messages yet. Say hello or coordinate your next Ludo match!
                </p>
              ) : (
                familyChat.map((m) => (
                  <div key={m.id} className="leading-relaxed">
                    <span className="font-semibold text-amber-500 dark:text-amber-400">
                      {m.senderName}:{' '}
                    </span>
                    <span className="text-slate-800 dark:text-slate-200">{m.text}</span>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!famChatText.trim()) return;
                onSendFamilyChat(famChatText.trim());
                setFamChatText('');
              }}
              className="mt-3 flex items-center gap-2"
            >
              <input
                type="text"
                value={famChatText}
                onChange={(e) => setFamChatText(e.target.value)}
                placeholder="Message your family..."
                className="flex-1 min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#071127] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center justify-center cursor-pointer"
                aria-label="Send family message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </section>
    </div>
  );
};
