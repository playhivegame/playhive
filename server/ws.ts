import type { Server as HttpServer } from 'http';
import crypto from 'crypto';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  ChatMessage,
  GameRoom,
  LudoPlayMode,
  LudoState,
  LudoTeamId,
  LudoTimeMode,
  MatchComment,
  RoomParticipant,
  SnakeArenaState,
  TicTacToeState,
} from '../src/types/platform.ts';
import {
  addPlayerToStartedLudoState,
  addPlayerToStartedSnakeState,
  addPlayerToStartedTicTacToeState,
  applyTicTacToeMove,
  createLudoState,
  createSnakeArenaState,
  createTicTacToeState,
  getNextActiveLudoTurnIndex,
  moveLudoPawn,
  pickLudoBotAction,
  pickSnakeBotDirection,
  pickTicTacToeBotMove,
  rollLudoDice,
  setSnakeDirection,
  stepSnakeArenaTick,
} from './games/engines.ts';
import {
  ADMIN_TREASURY_ID,
  canUserSeeRoom,
  roundUsdt,
  sanitizeRoomForViewer,
  store,
} from './store.ts';

function emitWsWalletUpdate(ownerId: string) {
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

interface ClientMeta {
  ws: WebSocket;
  userId: string;
  isVisitor: boolean;
  visitorName: string;
  roomId: string | null;
  watchingRoomId: string | null;
  connectedAt: number;
}

const clients = new Map<WebSocket, ClientMeta>();
const userSockets = new Map<string, Set<WebSocket>>();
const activeUserSessionStart = new Map<string, number>();

function send(ws: WebSocket, event: string, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ event, payload }));
  }
}

export function broadcastToAll(event: string, payload: unknown) {
  for (const ws of clients.keys()) {
    send(ws, event, payload);
  }
}

export function broadcastToUser(userId: string, event: string, payload: unknown) {
  const sockets = userSockets.get(userId);
  if (!sockets) return;
  for (const ws of sockets) {
    send(ws, event, payload);
  }
}

export function broadcastToAdmins(event: string, payload: unknown) {
  for (const meta of clients.values()) {
    if (meta.isVisitor) continue;
    const u = store.users.get(meta.userId);
    if (u && u.role === 'admin' && u.status === 'active') {
      send(meta.ws, event, payload);
    }
  }
}

export function broadcastToPlayers(event: string, payload: unknown) {
  for (const meta of clients.values()) {
    if (meta.isVisitor) continue;
    const u = store.users.get(meta.userId);
    if (u && u.status === 'active') {
      send(meta.ws, event, payload);
    }
  }
}

export function getLiveActiveStats(): {
  liveActiveUsers: number;
  liveConnectedUserIds: string[];
  liveVisitors: number;
} {
  const liveIds = Array.from(userSockets.keys()).filter((uid) => {
    const u = store.users.get(uid);
    return Boolean(u && u.status === 'active');
  });
  let liveVisitors = 0;
  for (const meta of clients.values()) {
    if (meta.isVisitor) liveVisitors += 1;
  }
  return {
    liveActiveUsers: liveIds.length,
    liveConnectedUserIds: liveIds,
    liveVisitors,
  };
}

export function getEffectivePlayTimeSec(userId: string): number {
  const u = store.users.get(userId);
  const stored = u?.totalPlayTimeSec || 0;
  const activeStart = activeUserSessionStart.get(userId);
  if (!activeStart) return stored;
  const elapsed = Math.max(0, Math.round((Date.now() - activeStart) / 1000));
  return stored + elapsed;
}

export function getRoomViewerCount(roomId: string): number {
  const room = store.rooms.get(roomId);
  const viewerIds = new Set<string>();
  if (room) {
    for (const s of room.spectators) {
      if (s.connected) viewerIds.add(s.userId);
    }
  }
  for (const meta of clients.values()) {
    if (meta.watchingRoomId === roomId || (meta.roomId === roomId && room?.spectators.some((s) => s.userId === meta.userId))) {
      viewerIds.add(meta.userId);
    }
  }
  return viewerIds.size;
}

export function broadcastToRoom(roomId: string, event: string, payload: unknown) {
  for (const meta of clients.values()) {
    if (meta.roomId === roomId || meta.watchingRoomId === roomId) {
      send(meta.ws, event, payload);
    }
  }
}

function broadcastRoomViewers(roomId: string) {
  const room = store.rooms.get(roomId);
  const viewerCount = getRoomViewerCount(roomId);
  if (room) room.viewerCount = viewerCount;
  broadcastToRoom(roomId, 'room:viewers', { roomId, viewerCount });
  broadcastRoomsSnapshot();
}

export function emitRoomsSnapshotToSocket(ws: WebSocket, user: ReturnType<typeof store.users.get> | null) {
  const allRooms = Array.from(store.rooms.values());
  const visibleRooms = allRooms
    .filter((r) => canUserSeeRoom(r, user || null))
    .map((r) => sanitizeRoomForViewer(r, user || null, getRoomViewerCount(r.id)));
  send(ws, 'rooms:list', visibleRooms);
}

export function broadcastRoomsSnapshot() {
  const allRooms = Array.from(store.rooms.values());
  const viewerCounts = new Map<string, number>();
  for (const r of allRooms) {
    viewerCounts.set(r.id, getRoomViewerCount(r.id));
  }
  for (const meta of clients.values()) {
    const user = meta.isVisitor ? null : store.users.get(meta.userId) || null;
    const visibleRooms = allRooms
      .filter((r) => canUserSeeRoom(r, user))
      .map((r) => sanitizeRoomForViewer(r, user, viewerCounts.get(r.id) || 0));
    send(meta.ws, 'rooms:list', visibleRooms);
  }
}

export function broadcastTournamentsSnapshot() {
  const all = Array.from(store.tournaments.values());
  for (const meta of clients.values()) {
    const user = meta.isVisitor ? null : store.users.get(meta.userId);
    const visible = all
      .filter(
        (t) =>
          t.visibility === 'global' ||
          user?.role === 'admin' ||
          (user && t.participants.some((p) => p.userId === user.id))
      )
      .map((t) => store.serializeTournamentForUser(t, user?.id));
    send(meta.ws, 'tournaments:updated', visible);
  }
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return store.rooms.has(code) ? generateRoomCode() : code;
}

function nextBalancedTeamId(room: GameRoom): LudoTeamId {
  const countA = room.participants.filter((p) => p.teamId === 'A').length;
  const countB = room.participants.filter((p) => p.teamId === 'B').length;
  return countA <= countB ? 'A' : 'B';
}

function getLudoWinnerIds(state: LudoState): string[] {
  if (state.playMode === 'team' && state.teams && state.winningTeam) {
    return state.playerOrder.filter((uid) => state.teams?.[uid] === state.winningTeam);
  }
  return state.winnerUserId ? [state.winnerUserId] : [];
}

export function createRoomOnServer(
  hostId: string,
  gameId: string,
  isPublic: boolean,
  maxPlayers: number,
  ludoTimeMode?: LudoTimeMode,
  ludoPlayMode?: LudoPlayMode,
  options?: { entryFeeUsdt?: number }
): { ok: boolean; error?: string; room?: GameRoom } {
  const host = store.users.get(hostId);
  if (!host) return { ok: false, error: 'Authenticated user required' };
  const game = store.games.get(gameId);
  if (!game || !game.published) return { ok: false, error: 'Game not available' };

  const requestedFee = Number(options?.entryFeeUsdt || 0);
  const entryFeeUsdt = Number.isFinite(requestedFee) && requestedFee > 0 ? roundUsdt(requestedFee) : 0;
  if (entryFeeUsdt > 0) {
    if (store.paymentSettings.entryFeeMatchesEnabled === false) {
      return {
        ok: false,
        error: 'USDT entry-fee matches are currently turned off by admin. Free private matches still work normally.',
      };
    }
    if (isPublic) {
      return { ok: false, error: 'Paid USDT entry-fee games must be Private rooms.' };
    }
    if (host.isGuest || (host.subscription !== 'premium' && host.role !== 'admin')) {
      return { ok: false, error: 'Hive Pro membership is required to host paid private rooms.' };
    }
    if (entryFeeUsdt < 0.5 || entryFeeUsdt > 10000) {
      return { ok: false, error: 'Entry fee must be between 0.50 and 10,000 USDT.' };
    }
  }

  const resolvedPlayMode: LudoPlayMode | undefined =
    gameId === 'ludo' ? (ludoPlayMode === 'team' ? 'team' : 'solo') : undefined;
  const clampedMax =
    resolvedPlayMode === 'team'
      ? 4
      : Math.max(game.minPlayers, Math.min(game.maxPlayers, maxPlayers || game.maxPlayers));
  const resolvedLudoMode: LudoTimeMode | undefined =
    gameId === 'ludo'
      ? ludoTimeMode && ['classic', 'quick', 'rush'].includes(ludoTimeMode)
        ? ludoTimeMode
        : 'classic'
      : undefined;
  const code = generateRoomCode();
  const now = Date.now();
  const room: GameRoom = {
    id: `room_${crypto.randomBytes(6).toString('hex')}`,
    code,
    gameId: game.id,
    gameTitle: game.title,
    isPublic: entryFeeUsdt > 0 ? false : isPublic,
    maxPlayers: clampedMax,
    ludoPlayMode: resolvedPlayMode,
    ludoTimeMode: resolvedLudoMode,
    entryFeeUsdt: entryFeeUsdt > 0 ? entryFeeUsdt : undefined,
    platformFeePct: entryFeeUsdt > 0 ? store.paymentSettings.privateMatchFeePct : undefined,
    escrowPoolUsdt: entryFeeUsdt > 0 ? 0 : undefined,
    winningPrizeUsdt: entryFeeUsdt > 0 ? 0 : undefined,
    paidEntryUserIds: entryFeeUsdt > 0 ? [] : undefined,
    approvedUserIds: entryFeeUsdt > 0 ? [host.id] : undefined,
    joinRequests: entryFeeUsdt > 0 ? [] : undefined,
    escrowSettled: entryFeeUsdt > 0 ? false : undefined,
    lifecycle: 'WAITING_FOR_PLAYERS',
    hostId: host.id,
    participants: [
      {
        userId: host.id,
        username: host.username,
        avatarId: host.avatarId,
        equippedFrame: host.equippedFrame,
        platform: host.platform,
        isHost: true,
        isReady: true,
        isBot: false,
        isSpectator: false,
        connected: true,
        disconnectedAt: null,
        seatIndex: 0,
        teamId: resolvedPlayMode === 'team' ? 'A' : undefined,
        score: 0,
      },
    ],
    spectators: [],
    createdAt: now,
    expiresAt: now + store.seoSettings.roomExpirationMinutes * 60 * 1000,
    startedAt: null,
    completedAt: null,
    paused: false,
    winnerIds: [],
    gameState: null,
  };

  if (entryFeeUsdt > 0) {
    const charged = store.chargeMatchEntryFee(room, host.id);
    if (!charged.ok) {
      return { ok: false, error: charged.error || 'Could not lock USDT entry fee' };
    }
    emitWsWalletUpdate(host.id);
    emitWsWalletUpdate(ADMIN_TREASURY_ID);
  }

  store.rooms.set(room.id, room);
  game.stats.activeRooms += 1;
  host.onlineStatus = 'in_lobby';
  broadcastRoomsSnapshot();
  return { ok: true, room };
}

function updateLifecycleAfterRosterChange(room: GameRoom) {
  if (room.lifecycle === 'GAME_STARTED' || room.lifecycle === 'GAME_COMPLETED' || room.lifecycle === 'RESULTS_AND_REWARDS') {
    return;
  }
  const game = store.games.get(room.gameId);
  const minRequired = game?.minPlayers || 2;
  if (room.participants.length < minRequired) {
    room.lifecycle = 'WAITING_FOR_PLAYERS';
  } else if (room.participants.every((p) => p.isReady)) {
    room.lifecycle = 'READY_CHECK';
  } else {
    room.lifecycle = 'PLAYERS_JOINING';
  }
}

function migrateHostIfNeeded(room: GameRoom) {
  const currentHost = room.participants.find((p) => p.userId === room.hostId && p.connected && !p.isBot);
  if (currentHost) return;
  const nextHuman = room.participants.find((p) => !p.isBot && p.connected) || room.participants.find((p) => !p.isBot);
  if (nextHuman) {
    room.participants.forEach((p) => {
      p.isHost = p.userId === nextHuman.userId;
    });
    room.hostId = nextHuman.userId;
    nextHuman.isReady = true;
    emitSystemRoomChat(room.id, `Host migrated to ${nextHuman.username}.`);
  }
}

function emitSystemRoomChat(roomId: string, text: string) {
  const msg: ChatMessage = {
    id: `sys_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    channel: roomId,
    senderId: 'system',
    senderName: 'Room Manager',
    senderRole: 'admin',
    text,
    timestamp: Date.now(),
  };
  store.chatMessages.push(msg);
  if (store.chatMessages.length > 300) store.chatMessages.shift();
  broadcastToRoom(roomId, 'chat:message', msg);
}

export function closeRoomOnServer(roomId: string, reason = 'Room closed') {
  const room = store.rooms.get(roomId);
  if (!room) return;
  if (
    room.entryFeeUsdt &&
    room.entryFeeUsdt > 0 &&
    !room.escrowSettled &&
    room.lifecycle !== 'GAME_STARTED' &&
    room.lifecycle !== 'GAME_COMPLETED' &&
    room.lifecycle !== 'RESULTS_AND_REWARDS'
  ) {
    const refunds = store.refundAllMatchEntries(room, reason);
    if (refunds.length > 0) {
      emitWsWalletUpdate(ADMIN_TREASURY_ID);
      for (const r of refunds) {
        emitWsWalletUpdate(r.userId);
        const notif = store.createNotification({
          audience: 'user',
          recipientUserId: r.userId,
          category: 'match',
          priority: 'important',
          title: `Entry Fee Refunded (+${r.amountUsdt.toFixed(2)} USDT)`,
          message: `Private room ${room.code} closed before match start. Your ${r.amountUsdt.toFixed(2)} USDT entry fee was returned.`,
          targetView: 'profile',
        });
        broadcastToUser(r.userId, 'notification:new', { ...notif, isRead: false });
      }
    }
  }
  const game = store.games.get(room.gameId);
  if (game && game.stats.activeRooms > 0) {
    game.stats.activeRooms -= 1;
  }
  for (const p of [...room.participants, ...room.spectators]) {
    const u = store.users.get(p.userId);
    if (u && u.onlineStatus !== 'offline') {
      u.onlineStatus = 'online';
    }
  }
  broadcastToRoom(roomId, 'room:closed', { roomId, reason });
  for (const meta of clients.values()) {
    if (meta.roomId === roomId) {
      meta.roomId = null;
    }
    if (meta.watchingRoomId === roomId) {
      meta.watchingRoomId = null;
    }
  }
  store.roomComments.delete(roomId);
  store.rooms.delete(roomId);
  broadcastRoomsSnapshot();
}

function initializeGameStateForRoom(room: GameRoom) {
  const playerIds = room.participants.map((p) => p.userId);
  if (room.gameId === 'tictactoe') {
    room.gameState = createTicTacToeState(playerIds, 3);
  } else if (room.gameId === 'ludo') {
    const teamMap: Record<string, LudoTeamId> = {};
    room.participants.forEach((p, idx) => {
      teamMap[p.userId] = p.teamId || (idx % 2 === 0 ? 'A' : 'B');
    });
    room.gameState = createLudoState(
      playerIds,
      room.ludoPlayMode === 'team' ? 'team' : 'solo',
      teamMap,
      room.ludoTimeMode || 'classic'
    );
  } else if (room.gameId === 'snake-arena') {
    room.gameState = createSnakeArenaState(
      room.participants.map((p) => ({ userId: p.userId, username: p.username }))
    );
  } else {
    // External connected game session state
    room.gameState = {
      externalSessionId: `ext_${room.id}_${Date.now()}`,
      scores: Object.fromEntries(playerIds.map((id) => [id, 0])),
      startedAt: Date.now(),
    };
  }
}

function getActiveLudoCandidateUserIds(room: GameRoom): Set<string> {
  return new Set(
    room.participants.filter((p) => p.isBot || p.connected).map((p) => p.userId)
  );
}

function advanceTurnPastDisconnectedPlayers(room: GameRoom) {
  if (room.lifecycle !== 'GAME_STARTED' || room.paused || !room.gameState) return;
  const hasAnyActive = room.participants.some((p) => p.isBot || p.connected);
  if (!hasAnyActive) return;

  if (room.gameId === 'ludo') {
    const state = room.gameState as LudoState;
    if (state.winnerUserId || state.playerOrder.length === 0) return;
    for (let step = 0; step < state.playerOrder.length; step++) {
      const curUid = state.playerOrder[state.currentTurnIndex];
      const curParticipant = room.participants.find((p) => p.userId === curUid);
      const isFinished =
        state.playMode !== 'team' &&
        ((state.finishedOrder || []).includes(curUid) ||
          (state.pawns[curUid] || []).every((p) => p.progress === 56));
      if (curParticipant && (curParticipant.isBot || curParticipant.connected) && !isFinished) {
        break;
      }
      const nextIdx =
        state.playMode === 'team'
          ? (state.currentTurnIndex + 1) % state.playerOrder.length
          : getNextActiveLudoTurnIndex(
              state.playerOrder,
              state.pawns,
              state.finishedOrder || [],
              state.currentTurnIndex
            );
      if (nextIdx === state.currentTurnIndex) break;
      state.hasRolled = false;
      state.diceValue = null;
      state.consecutiveSixes = 0;
      state.currentTurnIndex = nextIdx;
      state.lastEvent = `${curParticipant?.username || 'Player'} is away — turn passed.`;
      state.lastEventType = 'info';
    }
  }
}

export function finalizeRoomMatch(room: GameRoom, winnerIds: string[], scoresByUser?: Record<string, number>) {
  if (room.lifecycle === 'GAME_COMPLETED' || room.lifecycle === 'RESULTS_AND_REWARDS') return;

  const protectedIds = store.getProtectedUserIdsForParticipants(room.participants);
  let effectiveWinnerIds = [...winnerIds];

  if (protectedIds.size > 0) {
    const allProtectedAlreadyWinning = Array.from(protectedIds).every((pid) =>
      effectiveWinnerIds.includes(pid)
    );
    if (!allProtectedAlreadyWinning || effectiveWinnerIds.length === 0) {
      if (room.gameId === 'ludo' && room.ludoPlayMode === 'team') {
        const protectedTeams = new Set(
          room.participants
            .filter((p) => protectedIds.has(p.userId) && p.teamId)
            .map((p) => p.teamId!)
        );
        effectiveWinnerIds = room.participants
          .filter((p) => protectedIds.has(p.userId) || (p.teamId && protectedTeams.has(p.teamId)))
          .map((p) => p.userId);
        if (room.gameState && typeof room.gameState === 'object') {
          const st = room.gameState as LudoState;
          const leadTeam = room.participants.find((p) => protectedIds.has(p.userId))?.teamId || st.winningTeam || 'A';
          st.winnerUserId = effectiveWinnerIds[0] || st.winnerUserId;
          st.winningTeam = leadTeam;
        }
      } else {
        effectiveWinnerIds = Array.from(protectedIds);
        if (room.gameState && typeof room.gameState === 'object') {
          const st = room.gameState as Record<string, unknown>;
          if ('winnerUserId' in st) st.winnerUserId = effectiveWinnerIds[0] || null;
          if ('isDraw' in st) st.isDraw = false;
        }
      }
    }
  }

  room.lifecycle = 'RESULTS_AND_REWARDS';
  room.completedAt = Date.now();
  room.winnerIds = effectiveWinnerIds;

  const isDraw = effectiveWinnerIds.length === 0;
  const durationSec = room.startedAt ? Math.max(1, Math.round((room.completedAt - room.startedAt) / 1000)) : 10;

  const game = store.games.get(room.gameId);
  if (game) game.stats.totalMatches += 1;

  const topScore = room.participants.reduce((max, p) => {
    const s = scoresByUser && typeof scoresByUser[p.userId] === 'number' ? scoresByUser[p.userId] : p.score;
    return Math.max(max, s);
  }, 0);

  for (const p of room.participants) {
    if (scoresByUser && typeof scoresByUser[p.userId] === 'number') {
      p.score = scoresByUser[p.userId];
    } else if (effectiveWinnerIds.includes(p.userId)) {
      p.score += 100;
    }
    if (protectedIds.has(p.userId) && effectiveWinnerIds.includes(p.userId) && p.score < topScore) {
      p.score = topScore + 10;
    }

    if (!p.isBot) {
      const won = effectiveWinnerIds.includes(p.userId);
      const xpGain = won ? 120 : isDraw ? 60 : 40;
      const coinGain = won ? 50 : isDraw ? 20 : 10;
      store.awardMatchOutcome(p.userId, won, isDraw, xpGain, coinGain);
      const u = store.users.get(p.userId);
      if (u) {
        u.onlineStatus = 'in_lobby';
        broadcastToUser(u.id, 'user:updated', store.serializeUserWithProtection(u));
        const notif = store.createNotification({
          audience: 'user',
          recipientUserId: u.id,
          category: 'match',
          priority: won ? 'important' : 'info',
          title: won ? `Victory in ${room.gameTitle}!` : isDraw ? `${room.gameTitle} Draw` : `${room.gameTitle} Match Finished`,
          message: `You earned +${xpGain} XP and +${coinGain} Hive Coins.`,
          targetView: 'profile',
        });
        broadcastToUser(u.id, 'notification:new', { ...notif, isRead: false });
      }
    }
  }

  store.matchHistory.unshift({
    id: `match_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    roomId: room.id,
    gameId: room.gameId,
    gameTitle: room.gameTitle,
    players: room.participants.map((p) => ({
      userId: p.userId,
      username: p.username,
      score: p.score,
      isWinner: effectiveWinnerIds.includes(p.userId),
    })),
    durationSec,
    completedAt: room.completedAt,
  });
  if (store.matchHistory.length > 200) store.matchHistory.pop();
  store.scheduleSave();

  // Settle Paid Private Match Escrow ("Winner Gets All" minus Admin Platform Fee)
  const settlement = store.settlePaidMatchPayout(room, effectiveWinnerIds);
  if (settlement.settled) {
    emitWsWalletUpdate(ADMIN_TREASURY_ID);
    for (const p of settlement.payouts) {
      emitWsWalletUpdate(p.userId);
      const prizeNotif = store.createNotification({
        audience: 'user',
        recipientUserId: p.userId,
        category: 'match',
        priority: 'important',
        title: `Won +${p.amountUsdt.toFixed(2)} USDT Prize!`,
        message: `You won Private Room ${room.code} (${room.gameTitle}) and received ${p.amountUsdt.toFixed(2)} USDT!`,
        targetView: 'profile',
      });
      broadcastToUser(p.userId, 'notification:new', { ...prizeNotif, isRead: false });
    }
    for (const r of settlement.refunds) {
      emitWsWalletUpdate(r.userId);
      const refundNotif = store.createNotification({
        audience: 'user',
        recipientUserId: r.userId,
        category: 'match',
        priority: 'info',
        title: `Entry Refunded (+${r.amountUsdt.toFixed(2)} USDT)`,
        message: `Private Room ${room.code} settled with refund of ${r.amountUsdt.toFixed(2)} USDT.`,
        targetView: 'profile',
      });
      broadcastToUser(r.userId, 'notification:new', { ...refundNotif, isRead: false });
    }
    if (settlement.platformFeeUsdt > 0) {
      const admNotif = store.createNotification({
        audience: 'admin',
        recipientUserId: 'admin',
        category: 'system',
        priority: 'info',
        title: `Private Match Fee +${settlement.platformFeeUsdt.toFixed(2)} USDT`,
        message: `Room ${room.code} (${room.gameTitle}) settled ${settlement.winningPrizeUsdt.toFixed(2)} USDT prize from ${settlement.totalPoolUsdt.toFixed(2)} USDT pool.`,
        targetView: 'admin',
      });
      broadcastToAdmins('notification:new', { ...admNotif, isRead: false });
    }
  }

  // Advance Tournament Bracket automatically if room is linked to a tournament match
  if (room.tournamentId && room.tournamentMatchId && effectiveWinnerIds.length > 0) {
    const resolved = store.resolveTournamentBracketMatch(
      room.tournamentId,
      room.tournamentMatchId,
      effectiveWinnerIds[0]
    );
    if (resolved.ok) {
      if (resolved.usdtSettlement?.settled && resolved.usdtSettlement.prizeUsdt > 0) {
        emitWsWalletUpdate(resolved.usdtSettlement.championUserId);
        emitWsWalletUpdate(ADMIN_TREASURY_ID);
      }
      if (resolved.champion) {
        broadcastToUser(resolved.champion.id, 'user:updated', store.serializeUserWithProtection(resolved.champion));
        const usdtBonusText =
          resolved.usdtSettlement?.settled && resolved.usdtSettlement.prizeUsdt > 0
            ? ` + ${resolved.usdtSettlement.prizeUsdt.toFixed(2)} USDT`
            : '';
        const champNotif = store.createNotification({
          audience: 'user',
          recipientUserId: resolved.champion.id,
          category: 'tournament',
          priority: 'important',
          title: `Tournament Champion: ${resolved.tournament?.title}!`,
          message: `You won the championship and received +${resolved.tournament?.prizeCoins || 0} Coins, +${resolved.tournament?.prizeXp || 0} XP${usdtBonusText}!`,
          targetView: 'tournaments',
        });
        broadcastToUser(resolved.champion.id, 'notification:new', { ...champNotif, isRead: false });
      }
      broadcastTournamentsSnapshot();
    }
  }

  store.scheduleSave();
  broadcastToRoom(room.id, 'room:state', room);
  broadcastRoomsSnapshot();
}

function scheduleBotTurnIfNeeded(room: GameRoom) {
  if (room.lifecycle !== 'GAME_STARTED' || room.paused) return;

  if (room.gameId === 'tictactoe') {
    const state = room.gameState as TicTacToeState;
    const currentPlayer = room.participants.find((p) => p.userId === state.turnUserId);
    if (currentPlayer?.isBot) {
      setTimeout(() => {
        const latestRoom = store.rooms.get(room.id);
        if (!latestRoom || latestRoom.lifecycle !== 'GAME_STARTED' || latestRoom.paused) return;
        const latestState = latestRoom.gameState as TicTacToeState;
        if (latestState.turnUserId !== currentPlayer.userId) return;
        const protectedIds = store.getProtectedUserIdsForParticipants(latestRoom.participants);
        const cell = pickTicTacToeBotMove(latestState, currentPlayer.userId, protectedIds);
        if (cell === -1) return;
        const res = applyTicTacToeMove(
          latestState,
          currentPlayer.userId,
          cell,
          latestRoom.participants.map((p) => p.userId)
        );
        if (res.ok) {
          latestRoom.gameState = res.state;
          if (res.finished) {
            finalizeRoomMatch(latestRoom, res.state.winnerUserId ? [res.state.winnerUserId] : []);
          } else {
            broadcastToRoom(latestRoom.id, 'room:state', latestRoom);
          }
        }
      }, 550);
    }
  } else if (room.gameId === 'ludo') {
    const state = room.gameState as LudoState;
    const currentId = state.playerOrder[state.currentTurnIndex];
    const currentPlayer = room.participants.find((p) => p.userId === currentId);
    if (currentPlayer?.isBot && !state.winnerUserId) {
      const delayMs = state.hasRolled ? 920 : 620;
      setTimeout(() => {
        const latestRoom = store.rooms.get(room.id);
        if (!latestRoom || latestRoom.lifecycle !== 'GAME_STARTED' || latestRoom.paused) return;
        const latestState = latestRoom.gameState as LudoState;
        if (latestState.playerOrder[latestState.currentTurnIndex] !== currentPlayer.userId) return;
        const protectedIds = store.getProtectedUserIdsForParticipants(latestRoom.participants);
        const action = pickLudoBotAction(latestState, currentPlayer.userId, protectedIds);
        if (action.type === 'roll') {
          const res = rollLudoDice(latestState, currentPlayer.userId, { protectedUserIds: protectedIds });
          if (res.ok) {
            latestRoom.gameState = res.state;
            latestRoom.viewerCount = getRoomViewerCount(latestRoom.id);
            broadcastToRoom(latestRoom.id, 'room:state', latestRoom);
            scheduleBotTurnIfNeeded(latestRoom);
          }
        } else {
          const res = moveLudoPawn(latestState, currentPlayer.userId, action.pawnId, {
            protectedUserIds: protectedIds,
            activeCandidateUserIds: getActiveLudoCandidateUserIds(latestRoom),
          });
          if (res.ok) {
            latestRoom.gameState = res.state;
            latestRoom.viewerCount = getRoomViewerCount(latestRoom.id);
            if (res.finished && res.state.winnerUserId) {
              finalizeRoomMatch(latestRoom, getLudoWinnerIds(res.state), res.state.scores);
            } else {
              advanceTurnPastDisconnectedPlayers(latestRoom);
              broadcastToRoom(latestRoom.id, 'room:state', latestRoom);
              scheduleBotTurnIfNeeded(latestRoom);
            }
          }
        }
      }, delayMs);
    }
  }
}

export function attachWebSocketServer(httpServer: HttpServer) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const token = url.searchParams.get('token');
    const user = token ? store.getUserByToken(token) : null;

    if (token && !user) {
      send(ws, 'error', { message: 'Authentication required' });
      ws.close();
      return;
    }

    if (user && user.status !== 'active') {
      send(ws, 'error', { message: `Account is ${user.status}` });
      ws.close();
      return;
    }

    const isVisitor = !user;
    const visitorId = user ? user.id : `vis_${crypto.randomBytes(4).toString('hex')}`;
    const visitorName = user ? user.username : `Visitor-${visitorId.slice(-4).toUpperCase()}`;
    const connectedAt = Date.now();

    const meta: ClientMeta = {
      ws,
      userId: visitorId,
      isVisitor,
      visitorName,
      roomId: null,
      watchingRoomId: null,
      connectedAt,
    };
    clients.set(ws, meta);

    if (!isVisitor && user) {
      if (!userSockets.has(user.id)) userSockets.set(user.id, new Set());
      const wasEmpty = userSockets.get(user.id)!.size === 0;
      userSockets.get(user.id)!.add(ws);
      if (wasEmpty) {
        activeUserSessionStart.set(user.id, connectedAt);
      }
      user.lastActiveAt = connectedAt;
      if (user.onlineStatus === 'offline') user.onlineStatus = 'online';

      // Check if user has an accidentally disconnected seat (did not explicitly click Leave)
      for (const room of store.rooms.values()) {
        const seat = room.participants.find((p) => p.userId === user.id && !p.connected && !p.leftMidMatch);
        if (seat) {
          seat.connected = true;
          seat.disconnectedAt = null;
          seat.leftMidMatch = false;
          meta.roomId = room.id;
          user.onlineStatus = room.lifecycle === 'GAME_STARTED' ? 'in_match' : 'in_lobby';
          room.viewerCount = getRoomViewerCount(room.id);
          emitSystemRoomChat(room.id, `${user.username} reconnected.`);
          send(ws, 'room:state', room);
          broadcastToRoom(room.id, 'room:state', room);
          break;
        }
      }
      broadcastToAdmins('admin:live_stats', getLiveActiveStats());
    }

    send(ws, 'ws:ready', { userId: visitorId, isVisitor });
    emitRoomsSnapshotToSocket(ws, user || null);

    ws.on('message', (raw) => {
      let parsed: { event?: string; payload?: Record<string, unknown> };
      try {
        parsed = JSON.parse(raw.toString());
      } catch {
        return;
      }
      const event = parsed.event;
      const payload = parsed.payload || {};

      // Visitor-capable events: watch:join, watch:leave, match:comment
      if (event === 'watch:join') {
        const roomId = String(payload.roomId || '');
        const privateCode = String(payload.privateCode || '').trim().toUpperCase();
        const room = store.rooms.get(roomId);
        if (!room) {
          send(ws, 'room:error', { message: 'Live match not found or already ended' });
          return;
        }
        const authUser = meta.isVisitor ? null : store.users.get(meta.userId);
        if (room.entryFeeUsdt && room.entryFeeUsdt > 0) {
          if (!authUser || authUser.isGuest || (authUser.subscription !== 'premium' && authUser.role !== 'admin')) {
            send(ws, 'room:error', {
              message: 'Paid private rooms are restricted to Hive Pro members.',
            });
            return;
          }
        }
        const linkedTournament = room.tournamentId ? store.tournaments.get(room.tournamentId) : undefined;
        const canAccessPrivate =
          room.isPublic ||
          authUser?.role === 'admin' ||
          room.participants.some((p) => p.userId === meta.userId) ||
          (linkedTournament && linkedTournament.privateCode && linkedTournament.privateCode === privateCode);

        if (!canAccessPrivate) {
          send(ws, 'room:error', { message: 'This match is private' });
          return;
        }

        const prevWatch = meta.watchingRoomId;
        meta.watchingRoomId = room.id;
        if (prevWatch && prevWatch !== room.id) {
          broadcastRoomViewers(prevWatch);
        }
        room.viewerCount = getRoomViewerCount(room.id);
        send(ws, 'watch:state', {
          room,
          comments: store.roomComments.get(room.id) || [],
        });
        broadcastRoomViewers(room.id);
        return;
      }

      if (event === 'watch:leave') {
        const prevWatch = meta.watchingRoomId;
        meta.watchingRoomId = null;
        if (prevWatch) broadcastRoomViewers(prevWatch);
        return;
      }

      if (event === 'match:comment') {
        const roomId = String(payload.roomId || meta.watchingRoomId || meta.roomId || '');
        const room = store.rooms.get(roomId);
        if (!room) return;
        const text = String(payload.text || '').trim().slice(0, 240);
        if (!text) return;

        const authUser = meta.isVisitor ? null : store.users.get(meta.userId);
        const isParticipant = Boolean(authUser && room.participants.some((p) => p.userId === authUser.id));
        const isAdmin = authUser?.role === 'admin';

        // Global tournament rule: visitors can only view, never comment
        if (room.tournamentVisibility === 'global' && !isParticipant && !isAdmin) {
          send(ws, 'comment:error', {
            message: 'Global Tournament matches are view-only for visitors — comments are disabled.',
          });
          return;
        }

        const customName = String(payload.authorName || '').trim().slice(0, 24);
        const authorName = authUser ? authUser.username : customName || meta.visitorName;
        const authorRole: MatchComment['authorRole'] = isAdmin
          ? 'admin'
          : isParticipant
          ? 'player'
          : 'visitor';

        const existingList = store.roomComments.get(room.id) || [];
        const replyToId = payload.replyToId ? String(payload.replyToId) : undefined;
        const replyTarget = replyToId ? existingList.find((c) => c.id === replyToId) : undefined;

        const comment: MatchComment = {
          id: `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          roomId: room.id,
          authorId: meta.userId,
          authorName,
          authorRole,
          text,
          timestamp: Date.now(),
          replyToId: replyTarget?.id,
          replyToName: replyTarget?.authorName,
          replyToText: replyTarget?.text.slice(0, 80),
        };

        existingList.push(comment);
        if (existingList.length > 100) existingList.shift();
        store.roomComments.set(room.id, existingList);

        broadcastToRoom(room.id, 'match:comment', comment);
        return;
      }

      // All events below require an authenticated active user
      if (meta.isVisitor) return;
      const currentUser = store.users.get(meta.userId);
      if (!currentUser || currentUser.status !== 'active') return;

      if (event === 'room:join') {
        const roomIdOrCode = String(payload.roomIdOrCode || '').trim().toUpperCase();
        const asSpectator = Boolean(payload.spectator);
        const room =
          store.rooms.get(String(payload.roomIdOrCode || '')) ||
          Array.from(store.rooms.values()).find((r) => r.code === roomIdOrCode);
        if (!room) {
          send(ws, 'room:error', { message: 'Room not found or expired' });
          return;
        }

        // Paid private room access restriction: never accessible to guests or free members
        if (room.entryFeeUsdt && room.entryFeeUsdt > 0) {
          if (
            currentUser.isGuest ||
            (currentUser.subscription !== 'premium' && currentUser.role !== 'admin')
          ) {
            send(ws, 'room:error', {
              message: 'Hive Pro membership is required to access paid private rooms.',
            });
            return;
          }
        }

        // Re-join existing participant seat (even if they left mid-match earlier)
        const existing = room.participants.find((p) => p.userId === currentUser.id);
        if (existing) {
          const wasAway = !existing.connected || existing.leftMidMatch;
          existing.connected = true;
          existing.disconnectedAt = null;
          existing.leftMidMatch = false;
          meta.roomId = room.id;
          meta.watchingRoomId = null;
          currentUser.onlineStatus = room.lifecycle === 'GAME_STARTED' ? 'in_match' : 'in_lobby';
          if (wasAway) {
            emitSystemRoomChat(room.id, `${currentUser.username} rejoined the match!`);
          }
          send(ws, 'room:state', room);
          broadcastToRoom(room.id, 'room:state', room);
          broadcastRoomsSnapshot();
          return;
        }

        const isPaid = Boolean(room.entryFeeUsdt && room.entryFeeUsdt > 0);
        const isFamily = !currentUser.isGuest && store.isUserFamilyMemberOfRoom(room, currentUser.id);
        const isApproved =
          currentUser.id === room.hostId ||
          currentUser.role === 'admin' ||
          Boolean(room.approvedUserIds?.includes(currentUser.id));
        const effectiveCap =
          room.gameId === 'ludo' && !isPaid && (isFamily || isApproved)
            ? Math.max(room.maxPlayers, 4)
            : room.maxPlayers;
        const hasOpenSeat = room.participants.length < effectiveCap;
        const canJoinStartedAsPlayer =
          !asSpectator &&
          room.lifecycle === 'GAME_STARTED' &&
          hasOpenSeat &&
          (isFamily || isApproved);

        const existingSpec = room.spectators.find((s) => s.userId === currentUser.id);
        if (existingSpec && !canJoinStartedAsPlayer) {
          existingSpec.connected = true;
          meta.roomId = room.id;
          send(ws, 'room:state', room);
          return;
        }

        const shouldSpectate =
          asSpectator ||
          (room.lifecycle === 'GAME_STARTED'
            ? !canJoinStartedAsPlayer
            : room.participants.length >= room.maxPlayers);

        if (!shouldSpectate && room.entryFeeUsdt && room.entryFeeUsdt > 0) {
          if (
            store.getAdminTeamParticipantConflict(
              room.participants.map((p) => p.userId),
              currentUser.id
            )
          ) {
            send(ws, 'room:error', {
              message: 'Two Admin Team members cannot play against each other in the same entry-fee match.',
            });
            return;
          }
          if (!isApproved) {
            send(ws, 'room:error', {
              message: 'Request approval from the match host first before paying the entry fee and joining.',
            });
            return;
          }
          if (!room.paidEntryUserIds?.includes(currentUser.id)) {
            send(ws, 'room:error', {
              message: `Pay the ${room.entryFeeUsdt.toFixed(2)} USDT entry fee with your wallet password first.`,
            });
            return;
          }
        }

        const teamIdForSeat =
          !shouldSpectate && room.gameId === 'ludo' && room.ludoPlayMode === 'team'
            ? nextBalancedTeamId(room)
            : undefined;

        if (!shouldSpectate && room.lifecycle === 'GAME_STARTED') {
          if (room.gameId === 'ludo' && room.gameState) {
            const added = addPlayerToStartedLudoState(
              room.gameState as LudoState,
              currentUser.id,
              teamIdForSeat
            );
            if (!added.ok) {
              send(ws, 'room:error', { message: added.error || 'Could not join live Ludo board' });
              return;
            }
            room.gameState = added.state;
          } else if (room.gameId === 'snake-arena' && room.gameState) {
            const added = addPlayerToStartedSnakeState(
              room.gameState as SnakeArenaState,
              currentUser.id,
              currentUser.username
            );
            if (!added.ok) {
              send(ws, 'room:error', { message: added.error || 'Could not join live Snake Arena' });
              return;
            }
            room.gameState = added.state;
          } else if (room.gameId === 'tictactoe' && room.gameState) {
            const added = addPlayerToStartedTicTacToeState(
              room.gameState as TicTacToeState,
              currentUser.id
            );
            if (!added.ok) {
              send(ws, 'room:error', { message: added.error || 'Could not join Tic Tac Toe board' });
              return;
            }
            room.gameState = added.state;
          }
          if (room.participants.length + 1 > room.maxPlayers) {
            room.maxPlayers = Math.min(effectiveCap, room.participants.length + 1);
          }
        }

        const participant: RoomParticipant = {
          userId: currentUser.id,
          username: currentUser.username,
          avatarId: currentUser.avatarId,
          equippedFrame: currentUser.equippedFrame,
          platform: currentUser.platform,
          isHost: false,
          isReady: room.lifecycle === 'GAME_STARTED' ? true : false,
          isBot: false,
          isSpectator: shouldSpectate,
          connected: true,
          disconnectedAt: null,
          leftMidMatch: false,
          seatIndex: shouldSpectate ? -1 : room.participants.length,
          teamId: teamIdForSeat,
          score: 0,
        };

        if (shouldSpectate) {
          const game = store.games.get(room.gameId);
          if (game && !game.supportsSpectators) {
            send(ws, 'room:error', { message: 'Spectators are disabled for this game' });
            return;
          }
          if (!existingSpec) {
            room.spectators.push(participant);
            emitSystemRoomChat(room.id, `${currentUser.username} joined as Spectator.`);
          }
        } else {
          room.spectators = room.spectators.filter((s) => s.userId !== currentUser.id);
          room.participants.push(participant);
          updateLifecycleAfterRosterChange(room);
          emitSystemRoomChat(
            room.id,
            room.lifecycle === 'GAME_STARTED'
              ? `${currentUser.username} joined the live match!`
              : `${currentUser.username} joined the room.`
          );
        }

        meta.roomId = room.id;
        meta.watchingRoomId = null;
        currentUser.onlineStatus = room.lifecycle === 'GAME_STARTED' ? 'in_match' : 'in_lobby';
        room.viewerCount = getRoomViewerCount(room.id);
        send(ws, 'match:comments_init', {
          roomId: room.id,
          comments: store.roomComments.get(room.id) || [],
        });
        broadcastToRoom(room.id, 'room:state', room);
        broadcastRoomViewers(room.id);
      } else if (event === 'room:leave') {
        const roomId = String(payload.roomId || meta.roomId || '');
        const room = store.rooms.get(roomId);
        if (!room) return;
        meta.roomId = null;
        if (meta.watchingRoomId === room.id) meta.watchingRoomId = null;
        currentUser.onlineStatus = 'online';

        if (room.lifecycle === 'GAME_STARTED') {
          const seat = room.participants.find((p) => p.userId === currentUser.id);
          if (seat) {
            seat.connected = false;
            seat.disconnectedAt = Date.now();
            seat.leftMidMatch = true;
            migrateHostIfNeeded(room);
            advanceTurnPastDisconnectedPlayers(room);
            emitSystemRoomChat(
              room.id,
              `${currentUser.username} left the match — game continues (can rejoin before match ends).`
            );
            broadcastToRoom(room.id, 'room:state', room);
            broadcastRoomsSnapshot();
            scheduleBotTurnIfNeeded(room);
          } else {
            room.spectators = room.spectators.filter((s) => s.userId !== currentUser.id);
            broadcastRoomViewers(room.id);
          }
          return;
        }

        room.participants = room.participants.filter((p) => p.userId !== currentUser.id);
        room.spectators = room.spectators.filter((s) => s.userId !== currentUser.id);

        if (
          room.entryFeeUsdt &&
          room.entryFeeUsdt > 0 &&
          !room.escrowSettled &&
          room.lifecycle !== 'GAME_COMPLETED' &&
          room.lifecycle !== 'RESULTS_AND_REWARDS'
        ) {
          const r = store.refundSingleMatchEntry(room, currentUser.id);
          if (r.refunded) {
            emitWsWalletUpdate(currentUser.id);
            emitWsWalletUpdate(ADMIN_TREASURY_ID);
            const refundNotif = store.createNotification({
              audience: 'user',
              recipientUserId: currentUser.id,
              category: 'match',
              priority: 'info',
              title: `Entry Refunded (+${r.amountUsdt.toFixed(2)} USDT)`,
              message: `You left Private Room ${room.code} before match start. ${r.amountUsdt.toFixed(2)} USDT refunded.`,
              targetView: 'profile',
            });
            broadcastToUser(currentUser.id, 'notification:new', { ...refundNotif, isRead: false });
          }
        }

        const humanRemaining = room.participants.some((p) => !p.isBot);
        if (!humanRemaining) {
          closeRoomOnServer(room.id, 'All players left the room');
          return;
        }

        migrateHostIfNeeded(room);
        updateLifecycleAfterRosterChange(room);
        emitSystemRoomChat(room.id, `${currentUser.username} left the room.`);
        broadcastToRoom(room.id, 'room:state', room);
        broadcastRoomsSnapshot();
      } else if (event === 'room:ready') {
        const room = meta.roomId ? store.rooms.get(meta.roomId) : null;
        if (!room) return;
        const p = room.participants.find((x) => x.userId === currentUser.id);
        if (!p) return;
        p.isReady = Boolean(payload.ready);
        updateLifecycleAfterRosterChange(room);
        broadcastToRoom(room.id, 'room:state', room);
        broadcastRoomsSnapshot();
      } else if (event === 'room:switch_team') {
        const room = meta.roomId ? store.rooms.get(meta.roomId) : null;
        if (!room || room.lifecycle === 'GAME_STARTED' || room.ludoPlayMode !== 'team') return;
        const me = room.participants.find((x) => x.userId === currentUser.id);
        if (!me) return;
        const targetTeam: LudoTeamId = payload.teamId === 'B' ? 'B' : 'A';
        if (me.teamId === targetTeam) return;
        const targetMembers = room.participants.filter((p) => p.teamId === targetTeam);
        if (targetMembers.length < 2) {
          me.teamId = targetTeam;
        } else {
          // Swap with a bot (or another member) on the target team so 2v2 remains balanced
          const swapTarget = targetMembers.find((p) => p.isBot) || targetMembers[targetMembers.length - 1];
          if (swapTarget) {
            swapTarget.teamId = me.teamId || (targetTeam === 'A' ? 'B' : 'A');
            me.teamId = targetTeam;
          }
        }
        emitSystemRoomChat(room.id, `${currentUser.username} switched to Team ${me.teamId}.`);
        broadcastToRoom(room.id, 'room:state', room);
        broadcastRoomsSnapshot();
      } else if (event === 'room:add_bot') {
        const room = meta.roomId ? store.rooms.get(meta.roomId) : null;
        if (!room || room.hostId !== currentUser.id) return;
        if (room.entryFeeUsdt && room.entryFeeUsdt > 0) {
          send(ws, 'room:error', { message: 'Hive Bots cannot join paid USDT private matches.' });
          return;
        }
        if (room.lifecycle === 'GAME_STARTED' || room.participants.length >= room.maxPlayers) return;
        const botIdx = room.participants.filter((p) => p.isBot).length + 1;
        const botId = `bot_${room.id}_${Date.now()}_${botIdx}`;
        room.participants.push({
          userId: botId,
          username: `HiveBot #${botIdx}`,
          avatarId: 'bee_bot',
          equippedFrame: 'frame_honeycomb',
          platform: 'web',
          isHost: false,
          isReady: true,
          isBot: true,
          isSpectator: false,
          connected: true,
          disconnectedAt: null,
          seatIndex: room.participants.length,
          teamId:
            room.gameId === 'ludo' && room.ludoPlayMode === 'team'
              ? nextBalancedTeamId(room)
              : undefined,
          score: 0,
        });
        updateLifecycleAfterRosterChange(room);
        emitSystemRoomChat(room.id, `HiveBot #${botIdx} joined the room.`);
        broadcastToRoom(room.id, 'room:state', room);
        broadcastRoomsSnapshot();
      } else if (event === 'room:start') {
        const room = meta.roomId ? store.rooms.get(meta.roomId) : null;
        if (!room || room.hostId !== currentUser.id) return;
        const game = store.games.get(room.gameId);
        const minPlayers =
          room.gameId === 'ludo' && room.ludoPlayMode === 'team' ? 4 : game?.minPlayers || 2;
        if (room.participants.length < minPlayers) {
          send(ws, 'room:error', {
            message:
              room.ludoPlayMode === 'team'
                ? 'Team Up (2v2) requires 4 players — invite friends or add Hive Bots to fill open seats.'
                : `Need at least ${minPlayers} players to start`,
          });
          return;
        }
        if (!room.participants.every((p) => p.isReady)) {
          send(ws, 'room:error', { message: 'All players must be ready first' });
          return;
        }
        room.lifecycle = 'GAME_STARTED';
        room.startedAt = Date.now();
        room.completedAt = null;
        room.winnerIds = [];
        room.paused = false;
        initializeGameStateForRoom(room);
        room.participants.forEach((p) => {
          const u = store.users.get(p.userId);
          if (u) u.onlineStatus = 'in_match';
        });
        emitSystemRoomChat(room.id, 'Match started!');
        broadcastToRoom(room.id, 'room:state', room);
        broadcastRoomsSnapshot();
        scheduleBotTurnIfNeeded(room);
      } else if (event === 'room:rematch') {
        const room = meta.roomId ? store.rooms.get(meta.roomId) : null;
        if (!room || room.hostId !== currentUser.id) return;
        if (room.entryFeeUsdt && room.entryFeeUsdt > 0) {
          send(ws, 'room:error', {
            message: 'Paid private matches settle after completion. Create a new paid private room for another match.',
          });
          return;
        }
        room.lifecycle = 'READY_CHECK';
        room.startedAt = null;
        room.completedAt = null;
        room.winnerIds = [];
        room.gameState = null;
        room.participants.forEach((p) => {
          p.isReady = p.isHost || p.isBot;
        });
        updateLifecycleAfterRosterChange(room);
        emitSystemRoomChat(room.id, 'Lobby reset for rematch.');
        broadcastToRoom(room.id, 'room:state', room);
        broadcastRoomsSnapshot();
      } else if (event === 'room:pause') {
        const room = meta.roomId ? store.rooms.get(meta.roomId) : null;
        if (!room || room.hostId !== currentUser.id || room.lifecycle !== 'GAME_STARTED') return;
        room.paused = !room.paused;
        emitSystemRoomChat(room.id, room.paused ? 'Match paused by host.' : 'Match resumed.');
        broadcastToRoom(room.id, 'room:state', room);
        if (!room.paused) scheduleBotTurnIfNeeded(room);
      } else if (event === 'room:invite') {
        const room = meta.roomId ? store.rooms.get(meta.roomId) : null;
        const targetUserId = String(payload.targetUserId || '');
        if (!room || !targetUserId) return;
        const targetUser = store.users.get(targetUserId);
        if (!targetUser || targetUser.status !== 'active') return;
        if (room.entryFeeUsdt && room.entryFeeUsdt > 0) {
          if (
            targetUser.isGuest ||
            (targetUser.subscription !== 'premium' && targetUser.role !== 'admin')
          ) {
            send(ws, 'room:error', {
              message: 'Only active Hive Pro members can be invited to paid private matches.',
            });
            return;
          }
          if (!Array.isArray(room.approvedUserIds)) room.approvedUserIds = [room.hostId];
          if (!room.approvedUserIds.includes(targetUserId)) {
            room.approvedUserIds.push(targetUserId);
          }
        }
        const inv = {
          id: `inv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          roomId: room.id,
          roomCode: room.code,
          gameId: room.gameId,
          gameTitle: room.gameTitle,
          fromUserId: currentUser.id,
          fromUsername: currentUser.username,
          toUserId: targetUserId,
          createdAt: Date.now(),
        };
        store.invitations.unshift(inv);
        broadcastToUser(targetUserId, 'room:invited', inv);
        const invNotif = store.createNotification({
          audience: 'user',
          recipientUserId: targetUserId,
          category: 'invite',
          priority: 'important',
          title:
            room.entryFeeUsdt && room.entryFeeUsdt > 0
              ? `Pro Paid Match Invite (${room.entryFeeUsdt.toFixed(2)} USDT)`
              : `Match Invite from ${currentUser.username}`,
          message:
            room.entryFeeUsdt && room.entryFeeUsdt > 0
              ? `${currentUser.username} asked you to join ${room.gameTitle} (${room.entryFeeUsdt.toFixed(2)} USDT entry · Code: ${room.code}).`
              : `Join ${currentUser.username} in ${room.gameTitle} (Room Code: ${room.code}).`,
          targetView: room.entryFeeUsdt && room.entryFeeUsdt > 0 ? 'rooms' : 'social',
        });
        broadcastToUser(targetUserId, 'notification:new', { ...invNotif, isRead: false });
        if (room.entryFeeUsdt && room.entryFeeUsdt > 0) {
          broadcastToRoom(room.id, 'room:state', room);
          broadcastRoomsSnapshot();
        }
        send(ws, 'room:invite_sent', { targetUserId });
      } else if (event === 'game:action') {
        const room = meta.roomId ? store.rooms.get(meta.roomId) : null;
        if (!room || room.lifecycle !== 'GAME_STARTED' || room.paused) return;
        const isParticipant = room.participants.some((p) => p.userId === currentUser.id);
        if (!isParticipant) return; // Spectators cannot mutate game state

        if (room.gameId === 'tictactoe') {
          const cellIndex = Number(payload.cellIndex);
          const res = applyTicTacToeMove(
            room.gameState as TicTacToeState,
            currentUser.id,
            cellIndex,
            room.participants.map((p) => p.userId)
          );
          if (!res.ok) {
            send(ws, 'game:error', { message: res.error });
            return;
          }
          room.gameState = res.state;
          if (res.finished) {
            finalizeRoomMatch(room, res.state.winnerUserId ? [res.state.winnerUserId] : []);
          } else {
            broadcastToRoom(room.id, 'room:state', room);
            scheduleBotTurnIfNeeded(room);
          }
        } else if (room.gameId === 'ludo') {
          const actionType = String(payload.type || '');
          const protectedIds = store.getProtectedUserIdsForParticipants(room.participants);
          if (actionType === 'roll') {
            const res = rollLudoDice(room.gameState as LudoState, currentUser.id, {
              protectedUserIds: protectedIds,
            });
            if (!res.ok) {
              send(ws, 'game:error', { message: res.error });
              return;
            }
            room.gameState = res.state;
            advanceTurnPastDisconnectedPlayers(room);
            broadcastToRoom(room.id, 'room:state', room);
            scheduleBotTurnIfNeeded(room);
          } else if (actionType === 'move') {
            const pawnId = Number(payload.pawnId);
            const res = moveLudoPawn(room.gameState as LudoState, currentUser.id, pawnId, {
              protectedUserIds: protectedIds,
              activeCandidateUserIds: getActiveLudoCandidateUserIds(room),
            });
            if (!res.ok) {
              send(ws, 'game:error', { message: res.error });
              return;
            }
            room.gameState = res.state;
            if (res.finished && res.state.winnerUserId) {
              finalizeRoomMatch(room, getLudoWinnerIds(res.state), res.state.scores);
            } else {
              advanceTurnPastDisconnectedPlayers(room);
              broadcastToRoom(room.id, 'room:state', room);
              scheduleBotTurnIfNeeded(room);
            }
          }
        } else if (room.gameId === 'snake-arena') {
          const dir = String(payload.dir || '') as 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
          if (['UP', 'DOWN', 'LEFT', 'RIGHT'].includes(dir)) {
            room.gameState = setSnakeDirection(room.gameState as SnakeArenaState, currentUser.id, dir);
          }
        }
      } else if (event === 'chat:send') {
        const channel = String(payload.channel || 'global');
        const text = String(payload.text || '').trim().slice(0, 280);
        if (!text) return;

        if (channel.startsWith('family:')) {
          const familyGroupId = channel.slice('family:'.length);
          const userGroupId = store.getOrCreateFamilyGroupId(currentUser.id);
          const isMember =
            userGroupId === familyGroupId ||
            store.familyMembers.some(
              (m) =>
                m.status !== 'pending' &&
                m.familyGroupId === familyGroupId &&
                (m.ownerUserId === currentUser.id || m.memberUserId === currentUser.id)
            );
          if (!isMember) return;
        }

        const msg: ChatMessage = {
          id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          channel,
          senderId: currentUser.id,
          senderName: currentUser.username,
          senderRole: currentUser.role,
          text,
          timestamp: Date.now(),
        };
        store.chatMessages.push(msg);
        if (store.chatMessages.length > 400) store.chatMessages.shift();
        if (channel === 'global') {
          broadcastToAll('chat:message', msg);
        } else if (channel.startsWith('family:')) {
          const familyGroupId = channel.slice('family:'.length);
          const targetUserIds = new Set<string>([currentUser.id]);
          for (const m of store.familyMembers) {
            if (m.familyGroupId === familyGroupId && m.status !== 'pending') {
              targetUserIds.add(m.ownerUserId);
              if (m.memberUserId) targetUserIds.add(m.memberUserId);
            }
          }
          for (const uid of targetUserIds) {
            broadcastToUser(uid, 'chat:message', msg);
          }
        } else {
          broadcastToRoom(channel, 'chat:message', msg);
        }
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
      if (meta.watchingRoomId) {
        broadcastRoomViewers(meta.watchingRoomId);
      }
      if (meta.isVisitor) return;

      const set = userSockets.get(meta.userId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) userSockets.delete(meta.userId);
      }

      const stillConnected = (userSockets.get(meta.userId)?.size || 0) > 0;
      if (!stillConnected) {
        const startedAt = activeUserSessionStart.get(meta.userId);
        if (startedAt) {
          const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
          store.addUserPlayTime(meta.userId, elapsedSec);
          activeUserSessionStart.delete(meta.userId);
        }
        const u = store.users.get(meta.userId);
        if (u) {
          u.onlineStatus = 'offline';
          u.lastActiveAt = Date.now();
        }
        broadcastToAdmins('admin:live_stats', getLiveActiveStats());

        if (meta.roomId) {
          const room = store.rooms.get(meta.roomId);
          if (room) {
            const p = room.participants.find((x) => x.userId === meta.userId);
            if (p) {
              p.connected = false;
              p.disconnectedAt = Date.now();
              emitSystemRoomChat(
                room.id,
                room.lifecycle === 'GAME_STARTED'
                  ? `${p.username} disconnected — match continues (seat saved until match ends).`
                  : `${p.username} disconnected (${store.seoSettings.reconnectGraceSeconds}s reconnection grace period).`
              );
              migrateHostIfNeeded(room);
              advanceTurnPastDisconnectedPlayers(room);
              broadcastToRoom(room.id, 'room:state', room);
              scheduleBotTurnIfNeeded(room);
            } else {
              // Spectator disconnected
              room.spectators = room.spectators.filter((s) => s.userId !== meta.userId);
              broadcastRoomViewers(room.id);
            }
          }
        }
      }
    });
  });

  // Real-time Snake Arena authoritative game loop (140ms tick)
  setInterval(() => {
    for (const room of store.rooms.values()) {
      if (room.gameId === 'snake-arena' && room.lifecycle === 'GAME_STARTED' && !room.paused) {
        let state = room.gameState as SnakeArenaState;
        if (!state) continue;

        // Bot steering
        for (const p of room.participants) {
          if (p.isBot) {
            const dir = pickSnakeBotDirection(state, p.userId);
            state = setSnakeDirection(state, p.userId, dir);
          }
        }

        const protectedIds = store.getProtectedUserIdsForParticipants(room.participants);
        const stepped = stepSnakeArenaTick(state, { protectedUserIds: protectedIds });
        room.gameState = stepped.state;

        // Sync live scores to participant entries
        for (const p of room.participants) {
          const sn = stepped.state.snakes[p.userId];
          if (sn) p.score = sn.score;
        }

        if (stepped.finished) {
          const scores = Object.fromEntries(
            Object.values(stepped.state.snakes).map((s) => [s.userId, s.score])
          );
          finalizeRoomMatch(
            room,
            stepped.state.winnerUserId ? [stepped.state.winnerUserId] : [],
            scores
          );
        } else {
          broadcastToRoom(room.id, 'room:state', room);
        }
      }
    }
  }, 140);

  // Ludo matches wait without turn-roll/move countdown timers so players move at their own pace.

  // Room Expiration, Grace-Period Eviction & Automatic Cleanup Loop (every 5s)
  setInterval(() => {
    const now = Date.now();
    const graceMs = store.seoSettings.reconnectGraceSeconds * 1000;

    for (const room of Array.from(store.rooms.values())) {
      // 1. Only evict disconnected players in pre-game lobbies (running matches NEVER stop or evict seats; players can rejoin until match ends)
      if (
        room.lifecycle !== 'GAME_STARTED' &&
        room.lifecycle !== 'GAME_COMPLETED' &&
        room.lifecycle !== 'RESULTS_AND_REWARDS'
      ) {
        let changed = false;
        room.participants = room.participants.filter((p) => {
          if (!p.isBot && !p.connected && p.disconnectedAt && now - p.disconnectedAt > graceMs) {
            changed = true;
            emitSystemRoomChat(room.id, `${p.username} timed out after grace period.`);
            return false;
          }
          return true;
        });

        if (changed) {
          const anyHumans = room.participants.some((p) => !p.isBot);
          if (!anyHumans) {
            closeRoomOnServer(room.id, 'All players disconnected');
            continue;
          }
          migrateHostIfNeeded(room);
          updateLifecycleAfterRosterChange(room);
          broadcastToRoom(room.id, 'room:state', room);
        }
      }

      // 2. Expire stale waiting rooms, completed rooms after 15 mins, or truly abandoned started rooms after 60 mins with 0 connected humans
      const anyConnectedHuman = room.participants.some((p) => !p.isBot && p.connected);
      const abandonedStartedRoom =
        room.lifecycle === 'GAME_STARTED' &&
        !anyConnectedHuman &&
        room.startedAt !== null &&
        now - room.startedAt > 60 * 60 * 1000;
      if (
        (room.lifecycle !== 'GAME_STARTED' && now > room.expiresAt) ||
        (room.completedAt && now - room.completedAt > 15 * 60 * 1000) ||
        abandonedStartedRoom
      ) {
        closeRoomOnServer(room.id, 'Room expired due to inactivity');
      }
    }
  }, 5000);
}
