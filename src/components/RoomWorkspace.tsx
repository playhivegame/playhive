import React, { useEffect, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  CornerDownRight,
  Crown,
  Eye,
  Lock,
  LogOut,
  Maximize2,
  MessageSquare,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Send,
  Trophy,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import type {
  ChatMessage,
  FamilyMember,
  GameDefinition,
  GameRoom,
  LudoState,
  MatchComment,
  ProPlayerSummary,
  SnakeArenaState,
  SocialPlayerView,
  TicTacToeState,
  UserProfile,
} from '../types/platform';
import { soundFx } from '../utils/sound';
import { AvatarBadge } from './AvatarBadge';
import { InviteShareBar } from './InviteShareBar';
import { ExternalGameFrame } from './games/ExternalGameFrame';
import { LudoBoard } from './games/LudoBoard';
import { SnakeArenaCanvas } from './games/SnakeArenaCanvas';
import { TicTacToeBoard } from './games/TicTacToeBoard';

interface Props {
  room: GameRoom;
  game: GameDefinition | undefined;
  currentUser: UserProfile | null;
  token?: string | null;
  roomChat: ChatMessage[];
  matchComments: MatchComment[];
  viewerCount: number;
  friendsList: SocialPlayerView[];
  familyMembers?: FamilyMember[];
  onToast?: (msg: string) => void;
  onSendWs: (event: string, payload?: Record<string, unknown>) => void;
  onSendComment: (text: string, authorName?: string, replyToId?: string) => void;
  onRequestLateJoin?: (roomId: string) => Promise<boolean> | void;
  onLeaveRoom: () => void;
}

const LIFECYCLE_LABEL: Record<string, string> = {
  WAITING_FOR_PLAYERS: 'Waiting for Players',
  PLAYERS_JOINING: 'Players Joining',
  READY_CHECK: 'Ready Check',
  GAME_STARTED: 'Match In Progress',
  GAME_COMPLETED: 'Match Completed',
  RESULTS_AND_REWARDS: 'Results & Rewards',
};

const LUDO_MODE_LABEL: Record<string, string> = {
  solo: 'Classic Solo',
  team: 'Team Up 2v2',
};

export const RoomWorkspace: React.FC<Props> = ({
  room,
  game,
  currentUser,
  token,
  roomChat,
  matchComments,
  viewerCount,
  friendsList,
  familyMembers = [],
  onToast,
  onSendWs,
  onSendComment,
  onRequestLateJoin,
  onLeaveRoom,
}) => {
  const [copied, setCopied] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [commentInput, setCommentInput] = useState('');
  const [visitorNickname, setVisitorNickname] = useState('');
  const [replyTo, setReplyTo] = useState<MatchComment | null>(null);
  const [muted, setMuted] = useState(soundFx.muted);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [isLudoMaximized, setIsLudoMaximized] = useState(false);
  const [proPlayers, setProPlayers] = useState<ProPlayerSummary[]>([]);
  const [proActionBusyId, setProActionBusyId] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(
    Math.max(0, Math.floor((room.expiresAt - Date.now()) / 1000))
  );

  const isOfflineRoom = room.id.startsWith('offline_room_');
  const isPaidRoom = Boolean(room.entryFeeUsdt && room.entryFeeUsdt > 0);
  const isHostOrAdmin = Boolean(
    currentUser && (room.hostId === currentUser.id || currentUser.role === 'admin')
  );

  const loadProDirectory = async () => {
    if (!token || !isPaidRoom || !isHostOrAdmin || room.id.startsWith('offline_room_')) return;
    try {
      const res = await fetch('/api/rooms/pro-players', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const json = await res.json();
        setProPlayers(json.players || []);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (isPaidRoom && isHostOrAdmin && !room.id.startsWith('offline_room_')) {
      loadProDirectory();
    }
  }, [room.id, isPaidRoom, isHostOrAdmin, token, inviteOpen]);

  const handleRespondJoinRequest = async (targetUserId: string, decision: 'approved' | 'rejected') => {
    if (!token) return;
    setProActionBusyId(targetUserId);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(room.id)}/respond-join-request`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId, decision }),
      });
      const json = await res.json();
      if (!res.ok) {
        onToast?.(json.error || 'Could not update join request');
        return;
      }
      onToast?.(
        decision === 'approved'
          ? isPaidRoom
            ? 'Player approved! They can now pay the USDT entry fee and join.'
            : 'Player approved to join the live match!'
          : 'Join request declined.'
      );
    } finally {
      setProActionBusyId(null);
    }
  };

  const handleInviteProPlayer = async (targetUserId: string) => {
    if (!token) return;
    setProActionBusyId(targetUserId);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(room.id)}/invite-pro`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId }),
      });
      const json = await res.json();
      if (!res.ok) {
        onToast?.(json.error || 'Could not invite Pro player');
        return;
      }
      onToast?.('Paid match invitation sent to Hive Pro player!');
    } finally {
      setProActionBusyId(null);
    }
  };

  useEffect(() => {
    const id = setInterval(() => {
      setSecondsLeft(Math.max(0, Math.floor((room.expiresAt - Date.now()) / 1000)));
    }, 1000);
    return () => clearInterval(id);
  }, [room.expiresAt]);

  useEffect(() => {
    if (room.lifecycle !== 'GAME_STARTED' || room.gameId !== 'ludo') {
      setIsLudoMaximized(false);
    }
  }, [room.id, room.lifecycle, room.gameId]);

  useEffect(() => {
    if (!isLudoMaximized) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsLudoMaximized(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isLudoMaximized]);

  const myParticipant = currentUser
    ? room.participants.find((p) => p.userId === currentUser.id)
    : undefined;
  const isSpectator = !myParticipant || Boolean(myParticipant.leftMidMatch);
  const isHost = Boolean(currentUser && room.hostId === currentUser.id);
  const isAdmin = currentUser?.role === 'admin';
  const commentsDisabledForVisitor =
    room.tournamentVisibility === 'global' && isSpectator && !isAdmin;
  const pendingJoinRequests = (room.joinRequests || []).filter((r) => r.status === 'pending');
  const effectiveBoardCap =
    room.gameId === 'ludo' && !isPaidRoom ? Math.max(room.maxPlayers, 4) : room.maxPlayers;
  const hasOpenLateSeat =
    room.lifecycle === 'GAME_STARTED' && room.participants.length < effectiveBoardCap;
  const myLateJoinRequest = currentUser
    ? (room.joinRequests || []).find((jr) => jr.userId === currentUser.id)
    : undefined;
  const isAcceptedFamily = Boolean(
    currentUser &&
      !currentUser.isGuest &&
      familyMembers.some(
        (m) =>
          m.isRegistered &&
          m.memberUserId &&
          (!m.status || m.status === 'accepted') &&
          room.participants.some((p) => p.userId === m.memberUserId)
      )
  );
  const canLateJoinDirect = Boolean(
    currentUser &&
      hasOpenLateSeat &&
      (isHostOrAdmin ||
        room.approvedUserIds?.includes(currentUser.id) ||
        (!isPaidRoom && isAcceptedFamily))
  );
  const requiredPlayers =
    room.gameId === 'ludo' && room.ludoPlayMode === 'team' ? 4 : game?.minPlayers || 2;
  const canStart =
    isHost &&
    room.lifecycle !== 'GAME_STARTED' &&
    room.lifecycle !== 'RESULTS_AND_REWARDS' &&
    room.participants.length >= requiredPlayers &&
    room.participants.every((p) => p.isReady);

  const copyCode = () => {
    navigator.clipboard?.writeText(room.code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || !currentUser) return;
    onSendWs('chat:send', { channel: room.id, text: chatInput.trim() });
    setChatInput('');
  };

  const handleCommentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentInput.trim() || commentsDisabledForVisitor) return;
    onSendComment(
      commentInput.trim(),
      !currentUser ? visitorNickname.trim() || undefined : undefined,
      replyTo?.id
    );
    setCommentInput('');
    setReplyTo(null);
  };

  const formatExpiry = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Unified Room Header Bar */}
      <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{room.id.startsWith('offline_room_') ? 'Offline Local Mode (Saved on Device)' : room.isPublic ? 'Public Room' : 'Private Room'}</span>
            {room.gameId === 'ludo' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-amber-500">
                  {LUDO_MODE_LABEL[room.ludoPlayMode || 'solo']}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{LIFECYCLE_LABEL[room.lifecycle] || room.lifecycle}</span>
            {!room.id.startsWith('offline_room_') && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">Expires in {formatExpiry(secondsLeft)}</span>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-white">
              {room.gameTitle}
            </h2>
            {!room.id.startsWith('offline_room_') ? (
              <>
                <button
                  type="button"
                  onClick={copyCode}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 font-mono text-xs font-bold text-amber-500 hover:border-amber-400 transition-colors cursor-pointer"
                  title="Copy Room Code"
                >
                  Code: {room.code}
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/10 border border-sky-400/25 text-sky-400 text-xs font-semibold">
                  <Eye className="w-3.5 h-3.5" />
                  {viewerCount} watching live
                </span>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/30 text-amber-500 text-xs font-semibold">
                Saved Offline vs Hive Bots
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              soundFx.muted = !muted;
              setMuted(!muted);
            }}
            className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 flex items-center gap-1.5 text-xs font-medium cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            {muted ? 'Muted' : 'Audio'}
          </button>

          {room.lifecycle === 'GAME_STARTED' && isHost && (
            <button
              type="button"
              onClick={() => onSendWs('room:pause')}
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 flex items-center gap-1.5 text-xs font-medium cursor-pointer"
            >
              {room.paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              {room.paused ? 'Resume' : 'Pause'}
            </button>
          )}

          {!isSpectator && !room.id.startsWith('offline_room_') && (
            <button
              type="button"
              onClick={() => setInviteOpen(!inviteOpen)}
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 flex items-center gap-1.5 text-xs font-medium cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              Invite
            </button>
          )}

          <button
            type="button"
            onClick={onLeaveRoom}
            className="min-h-[40px] px-3.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 border border-rose-500/30 flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            {isSpectator ? 'Exit Watch' : 'Leave'}
          </button>
        </div>
      </div>

      {/* Friend, Family & External Messenger Invite Drawer */}
      {inviteOpen && (
        <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Invite Friends &amp; Family to Room {room.code}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Send an instant in-app invite or share via WhatsApp, IMO, or Messenger with the room link included.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setInviteOpen(false)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>

          <InviteShareBar
            inviteUrl={
              typeof window !== 'undefined'
                ? `${window.location.origin}/?invite=${room.code}`
                : `/?invite=${room.code}`
            }
            title={`Join my Play Hive ${room.gameTitle} room!`}
            message={`Play ${room.gameTitle} with me on Play Hive! Room Code: ${room.code} — Join directly:`}
            onToast={onToast}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-white/10">
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Accepted Friends
              </div>
              {friendsList.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No accepted friends added yet. Add friends in the Social tab!
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {friendsList.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        onSendWs('room:invite', { targetUserId: f.id });
                        setInviteOpen(false);
                      }}
                      className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] hover:border-amber-400 border border-slate-200 dark:border-white/10 text-xs font-medium flex items-center gap-2 cursor-pointer"
                    >
                      <span>{f.username}</span>
                      <span className="text-amber-500 font-semibold">Invite</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Family Zone Members
              </div>
              {familyMembers.filter((m) => m.isRegistered && m.memberUserId).length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Link registered family members in your Profile Dashboard Family Zone for 1-click room invites.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {familyMembers
                    .filter((m) => m.isRegistered && m.memberUserId)
                    .map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          onSendWs('room:invite', { targetUserId: m.memberUserId });
                          setInviteOpen(false);
                        }}
                        className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] hover:border-amber-400 border border-slate-200 dark:border-white/10 text-xs font-medium flex items-center gap-2 cursor-pointer"
                      >
                        <span>
                          {m.name} ({m.relationship})
                        </span>
                        <span className="text-amber-500 font-semibold">Invite</span>
                      </button>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Split: Arena / Lobby + Roster & Chat (Offline active game centered on device) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 8 cols (or Centered 12 cols in Offline Mode): Lobby or Active 2D Game */}
        <div
          className={
            isLudoMaximized && room.gameId === 'ludo' && room.lifecycle === 'GAME_STARTED'
              ? 'fixed inset-0 z-[80] w-screen h-[100dvh] overflow-y-auto bg-white dark:bg-[#0D1A38] px-3 sm:px-6 pt-[env(safe-area-inset-top)] pb-[calc(1rem+env(safe-area-inset-bottom))] flex flex-col items-center justify-start'
              : isOfflineRoom && room.lifecycle === 'GAME_STARTED'
              ? 'lg:col-span-12 w-full max-w-2xl mx-auto rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-3 sm:p-6 flex flex-col items-center justify-center'
              : 'lg:col-span-8 rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-4 sm:p-6'
          }
        >
          {((room.gameId === 'ludo' && room.lifecycle === 'GAME_STARTED') ||
            (Boolean(room.entryFeeUsdt && room.entryFeeUsdt > 0) &&
              room.lifecycle === 'GAME_STARTED')) && (
            <div
              className={
                isLudoMaximized && room.gameId === 'ludo'
                  ? 'sticky top-0 z-30 w-full max-w-3xl px-3 sm:px-4 py-2.5 mb-3 bg-white/95 dark:bg-[#0D1A38]/95 backdrop-blur-md border-b border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-2.5'
                  : 'mb-3 w-full flex flex-wrap items-center justify-between gap-2.5'
              }
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/10 border border-sky-400/25 text-sky-400">
                  <Eye className="w-3.5 h-3.5" />
                  {viewerCount} watching live
                </span>
                {room.tournamentVisibility === 'global' && (
                  <span className="text-amber-400">Global Tournament</span>
                )}
              </div>

              {room.entryFeeUsdt && room.entryFeeUsdt > 0 && (
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-xs">
                  <Trophy className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Winning Prize:
                  </span>
                  <span className="font-mono font-extrabold text-emerald-500 dark:text-emerald-400 tabular-nums">
                    {(room.winningPrizeUsdt ?? 0).toFixed(2)} USDT
                  </span>
                  <span className="hidden sm:inline text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    (Entry {room.entryFeeUsdt.toFixed(2)} · {room.platformFeePct ?? 10}% fee)
                  </span>
                </div>
              )}

              {room.gameId === 'ludo' && (
                <button
                  type="button"
                  onClick={() => setIsLudoMaximized((v) => !v)}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 hover:border-amber-400 text-slate-800 dark:text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ml-auto"
                  aria-label={isLudoMaximized ? 'Minimize Ludo board' : 'Maximize Ludo board'}
                >
                  {isLudoMaximized ? (
                    <>
                      <Minimize2 className="w-4 h-4 text-amber-400" />
                      Minimize
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-4 h-4 text-amber-400" />
                      Maximize
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          {/* Host Live-Match Late-Join Requests Banner (Free & Paid) */}
          {room.lifecycle === 'GAME_STARTED' && isHostOrAdmin && pendingJoinRequests.length > 0 && (
            <div className="mb-3 w-full p-3 rounded-xl bg-amber-500/10 border border-amber-400/35 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-amber-400">
                <span>
                  Live Join Requests ({pendingJoinRequests.length}) · Seats {room.participants.length}/
                  {effectiveBoardCap}
                </span>
              </div>
              <div className="space-y-1.5">
                {pendingJoinRequests.map((jr) => (
                  <div
                    key={jr.id}
                    className="p-2 rounded-lg bg-white dark:bg-[#13244A] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <AvatarBadge
                        avatarId={jr.avatarId}
                        frameId={jr.equippedFrame}
                        username={jr.username}
                        size="sm"
                      />
                      <span className="font-semibold text-slate-900 dark:text-white truncate">
                        {jr.username} wants to join the live board
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={proActionBusyId === jr.userId}
                        onClick={() => handleRespondJoinRequest(jr.userId, 'approved')}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[11px] cursor-pointer"
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        disabled={proActionBusyId === jr.userId}
                        onClick={() => handleRespondJoinRequest(jr.userId, 'rejected')}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 font-bold text-[11px] cursor-pointer"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {isSpectator && (
            <div className="mb-4 w-full px-3.5 py-2.5 rounded-xl bg-sky-500/10 border border-sky-400/30 text-sky-300 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <Eye className="w-4 h-4 shrink-0" />
                Live Spectator Mode — Watching real-time match ({viewerCount} watching)
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {myParticipant?.leftMidMatch && currentUser && (
                  <button
                    type="button"
                    onClick={() => onSendWs('room:join', { roomIdOrCode: room.id, spectator: false })}
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    Rejoin My Seat
                  </button>
                )}
                {!myParticipant &&
                  !isOfflineRoom &&
                  hasOpenLateSeat &&
                  room.tournamentVisibility !== 'global' &&
                  currentUser &&
                  (canLateJoinDirect && !(isPaidRoom && !room.paidEntryUserIds?.includes(currentUser.id)) ? (
                    <button
                      type="button"
                      onClick={() => onSendWs('room:join', { roomIdOrCode: room.id, spectator: false })}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                    >
                      {isAcceptedFamily ? 'Family Quick-Join Live Board' : 'Join Live Match'}
                    </button>
                  ) : myLateJoinRequest?.status === 'pending' ? (
                    <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/30 text-amber-300 text-[11px]">
                      Host Approval Pending...
                    </span>
                  ) : onRequestLateJoin ? (
                    <button
                      type="button"
                      onClick={() => onRequestLateJoin(room.id)}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                    >
                      Ask Host to Join ({room.participants.length}/{effectiveBoardCap})
                    </button>
                  ) : null)}
                {room.tournamentVisibility === 'global' && (
                  <span className="inline-flex items-center gap-1 text-amber-300">
                    <Lock className="w-3.5 h-3.5" /> Global Tournament (View-Only)
                  </span>
                )}
              </div>
            </div>
          )}

          {room.paused && (
            <div className="mb-4 px-3.5 py-2 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-300 text-xs font-semibold">
              Match Paused by Room Host
            </div>
          )}

          {room.lifecycle === 'WAITING_FOR_PLAYERS' ||
          room.lifecycle === 'PLAYERS_JOINING' ||
          room.lifecycle === 'READY_CHECK' ? (
            <div className="py-6 space-y-6">
              <div className="text-center max-w-md mx-auto space-y-2">
                <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                  Room Lobby ({room.participants.length}/{room.maxPlayers} Players)
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {room.entryFeeUsdt && room.entryFeeUsdt > 0
                    ? `Hive Pro Paid Private Room · Share code ${room.code} with other Hive Pro players. Winner gets the prize pool minus ${room.platformFeePct ?? 10}% platform fee.`
                    : room.ludoPlayMode === 'team'
                    ? `Team Up 2v2 (Red+Yellow vs Green+Blue). Share code ${room.code} or add Hive Bots to fill 4 seats.`
                    : `Wait for players to join using code ${room.code}, or add a Hive Bot to start immediately.`}
                </p>
              </div>

              {room.entryFeeUsdt && room.entryFeeUsdt > 0 && (
                <div className="space-y-4 max-w-xl mx-auto">
                  <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-xs">
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Entry Fee</div>
                      <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                        {room.entryFeeUsdt.toFixed(2)} USDT
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Escrow Pool</div>
                      <div className="font-mono font-bold text-amber-500 dark:text-amber-300 mt-0.5 tabular-nums">
                        {(room.escrowPoolUsdt ?? 0).toFixed(2)} USDT
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Platform Fee</div>
                      <div className="font-mono font-bold text-slate-700 dark:text-slate-300 mt-0.5 tabular-nums">
                        {room.platformFeePct ?? 10}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Winning Prize</div>
                      <div className="font-mono font-extrabold text-emerald-500 dark:text-emerald-400 mt-0.5 tabular-nums">
                        {(room.winningPrizeUsdt ?? 0).toFixed(2)} USDT
                      </div>
                    </div>
                  </div>

                  {isHostOrAdmin && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-left">
                      {/* Pending Pro Join Requests */}
                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 space-y-2.5">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-900 dark:text-white">
                          <span>Pro Join Requests</span>
                          <span className="font-mono text-amber-400">
                            {(room.joinRequests || []).filter((r) => r.status === 'pending').length} pending
                          </span>
                        </div>
                        {(room.joinRequests || []).filter((r) => r.status === 'pending').length === 0 ? (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Other Hive Pro members can see your open paid match and ask to join here.
                          </p>
                        ) : (
                          <div className="space-y-2 max-h-44 overflow-y-auto">
                            {(room.joinRequests || [])
                              .filter((r) => r.status === 'pending')
                              .map((jr) => (
                                <div
                                  key={jr.id}
                                  className="p-2 rounded-lg bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <AvatarBadge
                                      avatarId={jr.avatarId}
                                      frameId={jr.equippedFrame}
                                      username={jr.username}
                                      size="sm"
                                    />
                                    <span className="font-semibold text-slate-900 dark:text-white truncate">
                                      {jr.username}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      disabled={proActionBusyId === jr.userId}
                                      onClick={() => handleRespondJoinRequest(jr.userId, 'approved')}
                                      className="px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-500 dark:text-emerald-300 font-bold text-[11px] cursor-pointer"
                                    >
                                      Approve
                                    </button>
                                    <button
                                      type="button"
                                      disabled={proActionBusyId === jr.userId}
                                      onClick={() => handleRespondJoinRequest(jr.userId, 'rejected')}
                                      className="px-2 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 font-bold text-[11px] cursor-pointer"
                                    >
                                      Decline
                                    </button>
                                  </div>
                                </div>
                              ))}
                          </div>
                        )}
                      </div>

                      {/* Host Direct Invite Hive Pro Players */}
                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 space-y-2.5">
                        <div className="flex items-center justify-between text-xs font-bold text-slate-900 dark:text-white">
                          <span>Ask Hive Pro Players to Join</span>
                          <button
                            type="button"
                            onClick={loadProDirectory}
                            className="text-[11px] font-semibold text-amber-400 hover:underline cursor-pointer"
                          >
                            Refresh
                          </button>
                        </div>
                        {proPlayers.length === 0 ? (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            No other active Hive Pro members available right now.
                          </p>
                        ) : (
                          <div className="space-y-2 max-h-44 overflow-y-auto">
                            {proPlayers.slice(0, 12).map((pp) => {
                              const inRoom = room.participants.some((p) => p.userId === pp.userId);
                              const alreadyInvited = Boolean(room.approvedUserIds?.includes(pp.userId));
                              return (
                                <div
                                  key={pp.userId}
                                  className="p-2 rounded-lg bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <AvatarBadge
                                      avatarId={pp.avatarId}
                                      frameId={pp.equippedFrame}
                                      username={pp.username}
                                      size="sm"
                                    />
                                    <div className="min-w-0">
                                      <div className="font-semibold text-slate-900 dark:text-white truncate">
                                        {pp.username}
                                      </div>
                                      <div className="text-[10px] text-slate-400">
                                        {pp.onlineStatus} · Lv.{pp.level} · {pp.winRate}% Win
                                      </div>
                                    </div>
                                  </div>
                                  {inRoom ? (
                                    <span className="text-[11px] font-semibold text-emerald-400 shrink-0">
                                      Seated
                                    </span>
                                  ) : alreadyInvited ? (
                                    <span className="text-[11px] font-semibold text-amber-400 shrink-0">
                                      Invited
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={proActionBusyId === pp.userId}
                                      onClick={() => handleInviteProPlayer(pp.userId)}
                                      className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] shrink-0 cursor-pointer"
                                    >
                                      Ask to Join
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {room.gameId === 'ludo' && room.ludoPlayMode === 'team' && !isSpectator && myParticipant && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSendWs('room:switch_team', { teamId: 'A' })}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                      myParticipant.teamId === 'A'
                        ? 'bg-rose-500/20 border-rose-400 text-rose-400'
                        : 'border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-300'
                    }`}
                  >
                    Team A (Red + Yellow)
                  </button>
                  <button
                    type="button"
                    onClick={() => onSendWs('room:switch_team', { teamId: 'B' })}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                      myParticipant.teamId === 'B'
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-400'
                        : 'border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-300'
                    }`}
                  >
                    Team B (Green + Blue)
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl mx-auto">
                {Array.from({ length: room.maxPlayers }, (_, idx) => {
                  const p = room.participants[idx];
                  if (!p) {
                    return (
                      <div
                        key={idx}
                        className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-white/15 flex items-center justify-between text-xs text-slate-400"
                      >
                        <span>Open Seat #{idx + 1}</span>
                        {isHost && game?.supportsBots && !(room.entryFeeUsdt && room.entryFeeUsdt > 0) && (
                          <button
                            type="button"
                            onClick={() => onSendWs('room:add_bot')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-[#13244A] text-amber-400 hover:bg-amber-500/15 font-semibold cursor-pointer"
                          >
                            <Bot className="w-3.5 h-3.5" />
                            Add Bot
                          </button>
                        )}
                      </div>
                    );
                  }
                  return (
                    <div
                      key={p.userId}
                      className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <AvatarBadge
                          avatarId={p.avatarId}
                          frameId={p.equippedFrame}
                          username={p.username}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {p.username}
                            {p.isHost && <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {p.teamId ? `Team ${p.teamId} · ` : ''}
                            {p.isBot
                              ? 'Hive Bot'
                              : `${p.platform.toUpperCase()} · ${
                                  p.connected
                                    ? 'Connected'
                                    : p.leftMidMatch
                                    ? 'Away · Can Rejoin'
                                    : 'Reconnecting'
                                }`}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-semibold ${
                          p.isReady ? 'text-emerald-400' : 'text-slate-400'
                        }`}
                      >
                        {p.isReady ? 'Ready' : 'Waiting'}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                {!isSpectator && myParticipant && !isHost && (
                  <button
                    type="button"
                    onClick={() => onSendWs('room:ready', { ready: !myParticipant.isReady })}
                    className={`min-h-[44px] px-6 rounded-xl font-semibold text-sm transition-colors cursor-pointer ${
                      myParticipant.isReady
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                        : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    }`}
                  >
                    {myParticipant.isReady ? 'Ready Confirmed' : 'Mark Ready'}
                  </button>
                )}

                {isHost && (
                  <button
                    type="button"
                    disabled={!canStart}
                    onClick={() => onSendWs('room:start')}
                    className={`min-h-[44px] px-8 rounded-xl font-semibold text-sm flex items-center gap-2 transition-colors ${
                      canStart
                        ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                        : 'bg-slate-200 dark:bg-white/10 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <Play className="w-4 h-4" />
                    Start Match
                  </button>
                )}
              </div>
            </div>
          ) : room.lifecycle === 'RESULTS_AND_REWARDS' ? (
            <div className="py-6 space-y-6">
              <div className="text-center space-y-2">
                <h3 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
                  Match Results & Rewards
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {room.winnerIds.length > 0
                    ? `Winner: ${room.participants
                        .filter((p) => room.winnerIds.includes(p.userId))
                        .map((p) => p.username)
                        .join(', ')}`
                    : 'Match finished in a Draw'}
                </p>
                {room.entryFeeUsdt && room.entryFeeUsdt > 0 && (
                  <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-xs font-semibold text-emerald-400">
                    <Wallet className="w-4 h-4" />
                    {room.winnerIds.length > 0
                      ? `Winning Prize Credited: ${(room.winningPrizeUsdt ?? 0).toFixed(2)} USDT (${room.platformFeePct ?? 10}% fee deducted)`
                      : 'Draw Match — Entry Fees Refunded to Player Wallets'}
                  </div>
                )}
              </div>

              <div className="max-w-md mx-auto divide-y divide-slate-200 dark:divide-white/10 rounded-xl border border-slate-200 dark:border-white/10 overflow-hidden">
                {(() => {
                  const ludoFinishOrder =
                    room.gameId === 'ludo' &&
                    room.gameState &&
                    typeof room.gameState === 'object' &&
                    Array.isArray((room.gameState as LudoState).finishedOrder)
                      ? (room.gameState as LudoState).finishedOrder!
                      : [];
                  const sortedParticipants =
                    ludoFinishOrder.length > 0
                      ? [...room.participants].sort((a, b) => {
                          const ia = ludoFinishOrder.indexOf(a.userId);
                          const ib = ludoFinishOrder.indexOf(b.userId);
                          const ra = ia === -1 ? 999 : ia;
                          const rb = ib === -1 ? 999 : ib;
                          return ra - rb;
                        })
                      : room.participants;
                  return sortedParticipants.map((p, idx) => {
                    const won = room.winnerIds.includes(p.userId);
                    const finishIdx = ludoFinishOrder.indexOf(p.userId);
                    const rankNum = finishIdx >= 0 ? finishIdx + 1 : ludoFinishOrder.length > 0 ? idx + 1 : 0;
                    return (
                      <div
                        key={p.userId}
                        className="px-4 py-3 flex items-center justify-between bg-slate-50 dark:bg-[#13244A]"
                      >
                        <div className="flex items-center gap-3">
                          {rankNum > 0 && (
                            <span
                              className={`w-6 h-6 rounded-full flex items-center justify-center font-mono text-xs font-bold shrink-0 ${
                                rankNum === 1
                                  ? 'bg-amber-500 text-slate-950'
                                  : rankNum === 2
                                  ? 'bg-slate-300 text-slate-900'
                                  : rankNum === 3
                                  ? 'bg-amber-700 text-white'
                                  : 'bg-slate-700 text-slate-200'
                              }`}
                            >
                              #{rankNum}
                            </span>
                          )}
                          <AvatarBadge avatarId={p.avatarId} frameId={p.equippedFrame} username={p.username} size="sm" />
                          <div>
                            <div className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                              <span>{p.username}</span>
                              {won && <Crown className="w-3.5 h-3.5 text-amber-400" />}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {won ? '+120 XP · +50 Coins' : '+40 XP · +10 Coins'}
                            </div>
                          </div>
                        </div>
                        <span className="font-mono font-bold text-sm text-amber-400">
                          {p.score} pts
                        </span>
                      </div>
                    );
                  });
                })()}
              </div>

              {isHost && !(room.entryFeeUsdt && room.entryFeeUsdt > 0) && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => onSendWs('room:rematch')}
                    className="min-h-[44px] px-6 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm inline-flex items-center gap-2 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Play Again / Rematch
                  </button>
                </div>
              )}
            </div>
          ) : (
            // GAME_STARTED
            <>
              {room.gameId === 'tictactoe' && room.gameState ? (
                <TicTacToeBoard
                  state={room.gameState as TicTacToeState}
                  participants={room.participants}
                  currentUserId={currentUser?.id || ''}
                  isSpectator={isSpectator}
                  paused={room.paused}
                  onMove={(cellIndex) => onSendWs('game:action', { cellIndex })}
                />
              ) : room.gameId === 'ludo' && room.gameState ? (
                <LudoBoard
                  state={room.gameState as LudoState}
                  participants={room.participants}
                  currentUserId={currentUser?.id || ''}
                  isSpectator={isSpectator}
                  paused={room.paused}
                  maximized={isLudoMaximized}
                  isOffline={room.id.startsWith('offline_room_')}
                  onRoll={() => onSendWs('game:action', { type: 'roll' })}
                  onMovePawn={(pawnId) => onSendWs('game:action', { type: 'move', pawnId })}
                />
              ) : room.gameId === 'snake-arena' && room.gameState ? (
                <SnakeArenaCanvas
                  state={room.gameState as SnakeArenaState}
                  currentUserId={currentUser?.id || ''}
                  isSpectator={isSpectator}
                  paused={room.paused}
                  onDirection={(dir) => onSendWs('game:action', { dir })}
                />
              ) : game?.sourceType === 'external' && currentUser ? (
                <ExternalGameFrame
                  game={game}
                  room={room}
                  currentUserId={currentUser.id}
                  currentUsername={currentUser.username}
                />
              ) : null}
            </>
          )}
        </div>

        {/* Right 4 cols: Roster + Live Visitor Comments & Player Replies + Room Chat (Hidden during active offline gameplay so board stays centered) */}
        {!(isOfflineRoom && room.lifecycle === 'GAME_STARTED') && (
        <div className="lg:col-span-4 space-y-5">
          <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-amber-400" />
                Players ({room.participants.length}/{room.maxPlayers})
              </h3>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-sky-400">
                <Eye className="w-3.5 h-3.5" /> {viewerCount} watching
              </span>
            </div>
            <div className="space-y-2">
              {room.participants.map((p) => (
                <div
                  key={p.userId}
                  className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-white/5 last:border-0"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {p.username}
                    </span>
                    {p.isHost && <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                    {!p.connected && !p.isBot && (
                      <span className="text-[11px] text-amber-400">
                        {p.leftMidMatch ? '(Away · Can Rejoin)' : '(Reconnecting)'}
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-slate-500 dark:text-slate-400">{p.score} pts</span>
                </div>
              ))}
            </div>
          </div>

          {/* Live Visitor Comments & Player Replies */}
          <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-4 flex flex-col h-80">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-amber-400" />
                Live Match Comments ({matchComments.length})
              </h3>
              <span className="text-[11px] text-slate-400">
                {room.tournamentVisibility === 'global' ? 'View-Only' : 'Open'}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 text-xs">
              {matchComments.length === 0 ? (
                <p className="text-slate-500 dark:text-slate-400">
                  {commentsDisabledForVisitor
                    ? 'Global Tournament match — visitors can watch live without commenting.'
                    : 'No visitor comments yet. Watchers can comment and players can reply live!'}
                </p>
              ) : (
                matchComments.map((c) => (
                  <div
                    key={c.id}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200/70 dark:border-white/5 space-y-1"
                  >
                    {c.replyToName && (
                      <div className="flex items-center gap-1 text-[11px] text-amber-400">
                        <CornerDownRight className="w-3 h-3 shrink-0" />
                        <span>
                          Replying to {c.replyToName}
                          {c.replyToText ? `: "${c.replyToText}"` : ''}
                        </span>
                      </div>
                    )}
                    <div className="flex items-start justify-between gap-2">
                      <div className="leading-relaxed">
                        <span
                          className={`font-semibold ${
                            c.authorRole === 'player'
                              ? 'text-emerald-400'
                              : c.authorRole === 'admin'
                              ? 'text-amber-400'
                              : 'text-sky-400'
                          }`}
                        >
                          {c.authorName}
                          {c.authorRole === 'player' ? ' (Player)' : ''}:{' '}
                        </span>
                        <span className="text-slate-800 dark:text-slate-200">{c.text}</span>
                      </div>
                      {!isSpectator && c.authorRole === 'visitor' && (
                        <button
                          type="button"
                          onClick={() => setReplyTo(c)}
                          className="text-[11px] font-semibold text-amber-400 hover:underline shrink-0 cursor-pointer"
                        >
                          Reply
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {commentsDisabledForVisitor ? (
              <div className="mt-3 px-3 py-2.5 rounded-xl bg-amber-500/10 border border-amber-400/25 text-[11px] font-semibold text-amber-400 flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                Global Tournament — View-only mode for visitors (comments disabled).
              </div>
            ) : (
              <form onSubmit={handleCommentSubmit} className="mt-3 space-y-2">
                {replyTo && (
                  <div className="flex items-center justify-between px-2.5 py-1 rounded-lg bg-amber-500/15 text-[11px] text-amber-300">
                    <span>Replying to {replyTo.authorName}</span>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      className="text-amber-200 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                {!currentUser && (
                  <input
                    type="text"
                    value={visitorNickname}
                    onChange={(e) => setVisitorNickname(e.target.value)}
                    placeholder="Your visitor name (optional)"
                    maxLength={24}
                    className="w-full min-h-[34px] px-3 rounded-lg bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-400"
                  />
                )}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={commentInput}
                    onChange={(e) => setCommentInput(e.target.value)}
                    placeholder={
                      replyTo
                        ? `Reply to ${replyTo.authorName}...`
                        : !isSpectator
                        ? 'Reply to viewers...'
                        : 'Comment on this live match...'
                    }
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] min-w-[40px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center justify-center cursor-pointer"
                    aria-label="Post comment"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Room Chat (Authenticated room members) */}
          {currentUser && (
            <div className="rounded-2xl bg-white dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 p-4 flex flex-col h-64">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Room Chat</h3>
              <div className="flex-1 overflow-y-auto space-y-2 pr-1 text-xs">
                {roomChat.length === 0 ? (
                  <p className="text-slate-500 dark:text-slate-400">
                    No messages yet. Say hello to the table!
                  </p>
                ) : (
                  roomChat.map((m) => (
                    <div key={m.id} className="leading-relaxed">
                      <span
                        className={`font-semibold ${
                          m.senderId === 'system' ? 'text-amber-400' : 'text-sky-400'
                        }`}
                      >
                        {m.senderName}:{' '}
                      </span>
                      <span className="text-slate-700 dark:text-slate-200">{m.text}</span>
                    </div>
                  ))
                )}
              </div>
              <form onSubmit={handleChatSubmit} className="mt-3 flex items-center gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Type message..."
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-400"
                />
                <button
                  type="submit"
                  className="min-h-[40px] min-w-[40px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center justify-center cursor-pointer"
                  aria-label="Send message"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          )}
        </div>
        )}
      </div>
    </div>
  );
};
