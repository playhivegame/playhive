import type {
  ChatMessage,
  GameDefinition,
  GameRoom,
  LudoPlayMode,
  LudoState,
  LudoTeamId,
  MatchHistoryRecord,
  PlatformType,
  RoomParticipant,
  SnakeArenaState,
  TicTacToeState,
  UserProfile,
} from '../types/platform';
import {
  applyTicTacToeMove,
  createLudoState,
  createSnakeArenaState,
  createTicTacToeState,
  moveLudoPawn,
  pickLudoBotAction,
  pickSnakeBotDirection,
  pickTicTacToeBotMove,
  rollLudoDice,
  setSnakeDirection,
  stepSnakeArenaTick,
} from '../engines/gameEngines';

const STORAGE_KEYS = {
  catalog: 'playhive_offline_catalog_v1',
  profile: 'playhive_offline_profile_v1',
  activeRoom: 'playhive_offline_room_v1',
  roomChat: 'playhive_offline_room_chat_v1',
  history: 'playhive_offline_history_v1',
};

export const OFFLINE_BUILTIN_GAMES: GameDefinition[] = [
  {
    id: 'tictactoe',
    slug: 'tictactoe',
    title: 'Tic Tac Toe',
    tagline: 'Tactical 2-player honeycomb duel',
    description:
      'Classic 3x3 and 4x4 grid showdown with smart Hive Bot sparring — works completely offline.',
    category: 'Strategy',
    minPlayers: 2,
    maxPlayers: 2,
    coverImage: '/src/assets/images/game_cover_tictactoe_1795810900508.jpg',
    published: true,
    featured: true,
    sourceType: 'builtin',
    supportsSpectators: false,
    supportsBots: true,
    stats: { activeRooms: 0, totalMatches: 0 },
  },
  {
    id: 'ludo',
    slug: 'ludo',
    title: 'Ludo',
    tagline: '2 to 4 player tabletop race & Team Up 2v2',
    description:
      'Full 15x15 Ludo King board with Classic Solo and Team Up 2v2 against Hive Bots offline.',
    category: 'Board',
    minPlayers: 2,
    maxPlayers: 4,
    coverImage: '/src/assets/images/game_cover_ludo_1795810900840.jpg',
    published: true,
    featured: true,
    sourceType: 'builtin',
    supportsSpectators: false,
    supportsBots: true,
    stats: { activeRooms: 0, totalMatches: 0 },
  },
  {
    id: 'snake-arena',
    slug: 'snake-arena',
    title: 'Snake Arena',
    tagline: 'Real-time 2D survival arena vs Hive Bots',
    description:
      'Slither across a 28x20 tactical grid, collect nectar and golden orbs, and outlast rival bots offline.',
    category: 'Arcade',
    minPlayers: 2,
    maxPlayers: 4,
    coverImage: '/src/assets/images/game_cover_snake_arena_1795810901576.jpg',
    published: true,
    featured: true,
    sourceType: 'builtin',
    supportsSpectators: false,
    supportsBots: true,
    stats: { activeRooms: 0, totalMatches: 0 },
  },
];

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export function isOfflineRoomId(roomId?: string | null): boolean {
  return Boolean(roomId && roomId.startsWith('offline_room_'));
}

export function cacheGamesCatalog(games: GameDefinition[]): void {
  if (games.length > 0) {
    safeWriteJson(STORAGE_KEYS.catalog, games);
  }
}

export function loadCachedGamesCatalog(): GameDefinition[] {
  const cached = safeReadJson<GameDefinition[]>(STORAGE_KEYS.catalog, []);
  if (cached.length > 0) return cached;
  return OFFLINE_BUILTIN_GAMES;
}

export function getOrCreateOfflineProfile(platform: PlatformType): UserProfile {
  const existing = safeReadJson<UserProfile | null>(STORAGE_KEYS.profile, null);
  if (existing && existing.id) return existing;

  const created: UserProfile = {
    id: `offline_player_${Math.random().toString(36).slice(2, 8)}`,
    username: 'OfflineBee',
    isGuest: true,
    role: 'player',
    status: 'active',
    avatarId: 'bee_rookie',
    bio: 'Playing offline in Play Hive PWA mode',
    platform,
    xp: 0,
    level: 1,
    coins: 100,
    subscription: 'free',
    cosmeticsOwned: ['frame_honeycomb'],
    equippedFrame: 'frame_honeycomb',
    stats: {
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      winStreak: 0,
      bestStreak: 0,
    },
    achievements: [],
    lastDailyClaimAt: null,
    createdAt: Date.now(),
    onlineStatus: 'online',
    country: 'Local Device',
    totalPlayTimeSec: 0,
    lastActiveAt: Date.now(),
    sessionCount: 1,
    activeDates: [new Date().toISOString().slice(0, 10)],
    isRetained: false,
  };
  safeWriteJson(STORAGE_KEYS.profile, created);
  return created;
}

export function saveOfflineProfile(profile: UserProfile): void {
  safeWriteJson(STORAGE_KEYS.profile, profile);
}

export function saveOfflineRoomState(room: GameRoom | null, chat: ChatMessage[] = []): void {
  if (!room) {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(STORAGE_KEYS.activeRoom);
      window.localStorage.removeItem(STORAGE_KEYS.roomChat);
    }
    return;
  }
  safeWriteJson(STORAGE_KEYS.activeRoom, room);
  safeWriteJson(STORAGE_KEYS.roomChat, chat.slice(-60));
}

export function loadSavedOfflineRoom(): { room: GameRoom; chat: ChatMessage[] } | null {
  const room = safeReadJson<GameRoom | null>(STORAGE_KEYS.activeRoom, null);
  if (!room || !isOfflineRoomId(room.id)) return null;
  const chat = safeReadJson<ChatMessage[]>(STORAGE_KEYS.roomChat, []);
  return { room, chat };
}

export function loadOfflineHistory(): MatchHistoryRecord[] {
  return safeReadJson<MatchHistoryRecord[]>(STORAGE_KEYS.history, []);
}

export function appendOfflineHistory(record: MatchHistoryRecord): void {
  const existing = loadOfflineHistory();
  safeWriteJson(STORAGE_KEYS.history, [record, ...existing].slice(0, 30));
}

export function applyOfflineMatchOutcome(
  profile: UserProfile,
  outcome: 'win' | 'loss' | 'draw'
): UserProfile {
  const effectiveOutcome: 'win' | 'loss' | 'draw' = profile.neverLoseProtected ? 'win' : outcome;
  const xpGain = effectiveOutcome === 'win' ? 120 : effectiveOutcome === 'draw' ? 60 : 40;
  const coinGain = effectiveOutcome === 'win' ? 50 : effectiveOutcome === 'draw' ? 20 : 10;
  const nextXp = profile.xp + xpGain;
  const nextStreak = effectiveOutcome === 'win' ? profile.stats.winStreak + 1 : 0;
  const updated: UserProfile = {
    ...profile,
    xp: nextXp,
    level: Math.max(1, Math.floor(nextXp / 250) + 1),
    coins: profile.coins + coinGain,
    stats: {
      matchesPlayed: profile.stats.matchesPlayed + 1,
      wins: profile.stats.wins + (effectiveOutcome === 'win' ? 1 : 0),
      losses: profile.stats.losses + (effectiveOutcome === 'loss' ? 1 : 0),
      draws: profile.stats.draws + (effectiveOutcome === 'draw' ? 1 : 0),
      winStreak: nextStreak,
      bestStreak: Math.max(profile.stats.bestStreak, nextStreak),
    },
  };
  saveOfflineProfile(updated);
  return updated;
}

export function createOfflineRoom(
  game: GameDefinition,
  player: UserProfile,
  options?: { ludoPlayMode?: LudoPlayMode; maxPlayers?: number; autoStart?: boolean }
): { room: GameRoom; chat: ChatMessage[] } {
  const playMode: LudoPlayMode | undefined =
    game.id === 'ludo' ? options?.ludoPlayMode || 'solo' : undefined;
  const targetMax =
    game.id === 'ludo' && playMode === 'team'
      ? 4
      : Math.max(game.minPlayers, Math.min(game.maxPlayers, options?.maxPlayers || game.maxPlayers));

  const roomId = `offline_room_${Date.now()}`;
  const participants: RoomParticipant[] = [
    {
      userId: player.id,
      username: player.username,
      avatarId: player.avatarId,
      equippedFrame: player.equippedFrame,
      platform: player.platform,
      isHost: true,
      isReady: true,
      isBot: false,
      isSpectator: false,
      connected: true,
      disconnectedAt: null,
      seatIndex: 0,
      teamId: playMode === 'team' ? 'A' : undefined,
      score: 0,
    },
  ];

  // Add Hive Bots so offline play works immediately
  const botCount = targetMax - 1;
  for (let i = 1; i <= botCount; i++) {
    let teamId: LudoTeamId | undefined;
    if (playMode === 'team') {
      const aCount = participants.filter((p) => p.teamId === 'A').length;
      const bCount = participants.filter((p) => p.teamId === 'B').length;
      teamId = aCount <= bCount ? 'A' : 'B';
    }
    participants.push({
      userId: `offline_bot_${i}`,
      username: `HiveBot #${i}`,
      avatarId: 'bee_bot',
      equippedFrame: 'frame_honeycomb',
      platform: 'web',
      isHost: false,
      isReady: true,
      isBot: true,
      isSpectator: false,
      connected: true,
      disconnectedAt: null,
      seatIndex: i,
      teamId,
      score: 0,
    });
  }

  let room: GameRoom = {
    id: roomId,
    code: 'OFFLINE',
    gameId: game.id,
    gameTitle: game.title,
    isPublic: false,
    maxPlayers: targetMax,
    ludoPlayMode: playMode,
    lifecycle: 'READY_CHECK',
    hostId: player.id,
    participants,
    spectators: [],
    viewerCount: 0,
    createdAt: Date.now(),
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    startedAt: null,
    completedAt: null,
    paused: false,
    winnerIds: [],
    gameState: null,
  };

  if (options?.autoStart) {
    room = startOfflineMatch(room);
  }

  const chat: ChatMessage[] = [
    {
      id: `sys_${Date.now()}`,
      channel: roomId,
      senderId: 'system',
      senderName: 'Play Hive Offline',
      senderRole: 'admin',
      text: `Offline ${game.title} room ready vs Hive Bots. Match progress is saved in local storage.`,
      timestamp: Date.now(),
    },
  ];
  saveOfflineRoomState(room, chat);
  return { room, chat };
}

export function startOfflineMatch(room: GameRoom): GameRoom {
  const playerIds = room.participants.map((p) => p.userId);
  let gameState: unknown = null;
  if (room.gameId === 'tictactoe') {
    gameState = createTicTacToeState(playerIds, 3);
  } else if (room.gameId === 'ludo') {
    const teamMap = Object.fromEntries(
      room.participants.map((p) => [p.userId, (p.teamId || 'A') as LudoTeamId])
    );
    gameState = createLudoState(playerIds, room.ludoPlayMode || 'solo', teamMap);
  } else if (room.gameId === 'snake-arena') {
    gameState = createSnakeArenaState(
      room.participants.map((p) => ({ userId: p.userId, username: p.username }))
    );
  }
  const started: GameRoom = {
    ...room,
    lifecycle: 'GAME_STARTED',
    startedAt: Date.now(),
    completedAt: null,
    paused: false,
    winnerIds: [],
    participants: room.participants.map((p) => ({ ...p, score: 0 })),
    gameState,
  };
  return started;
}

export function getOfflineLudoWinners(state: LudoState): string[] {
  if (state.playMode === 'team' && state.teams && state.winningTeam) {
    return state.playerOrder.filter((uid) => state.teams?.[uid] === state.winningTeam);
  }
  return state.winnerUserId ? [state.winnerUserId] : [];
}

export function finalizeOfflineMatch(
  room: GameRoom,
  winnerIds: string[],
  scores?: Record<string, number>,
  protectedUserIds?: Set<string>
): GameRoom {
  let effectiveWinnerIds = [...winnerIds];
  let adjustedScores = scores ? { ...scores } : undefined;
  let adjustedGameState = room.gameState;

  if (protectedUserIds && protectedUserIds.size > 0) {
    const protectedInRoom = room.participants.filter((p) => protectedUserIds.has(p.userId));
    if (protectedInRoom.length > 0) {
      if (room.gameId === 'ludo' && room.ludoPlayMode === 'team') {
        const protectedTeam = protectedInRoom[0]?.teamId;
        if (protectedTeam) {
          effectiveWinnerIds = room.participants
            .filter((p) => p.teamId === protectedTeam)
            .map((p) => p.userId);
        }
      } else {
        effectiveWinnerIds = protectedInRoom.map((p) => p.userId);
      }

      if (adjustedScores) {
        const topScore = Math.max(100, ...Object.values(adjustedScores));
        for (const wid of effectiveWinnerIds) {
          adjustedScores[wid] = Math.max(adjustedScores[wid] ?? 0, topScore);
        }
      }

      if (adjustedGameState && typeof adjustedGameState === 'object') {
        const gs = { ...(adjustedGameState as Record<string, unknown>) };
        if ('winnerUserId' in gs) {
          gs.winnerUserId = effectiveWinnerIds[0] || null;
        }
        if ('isDraw' in gs) {
          gs.isDraw = false;
        }
        if ('winningTeam' in gs && room.ludoPlayMode === 'team') {
          gs.winningTeam = protectedInRoom[0]?.teamId || gs.winningTeam;
        }
        adjustedGameState = gs;
      }
    }
  }

  const finishedRoom: GameRoom = {
    ...room,
    gameState: adjustedGameState,
    lifecycle: 'RESULTS_AND_REWARDS',
    completedAt: Date.now(),
    winnerIds: effectiveWinnerIds,
    participants: room.participants.map((p) => ({
      ...p,
      score:
        adjustedScores?.[p.userId] ?? (effectiveWinnerIds.includes(p.userId) ? 100 : p.score),
    })),
  };

  appendOfflineHistory({
    id: `offline_hist_${Date.now()}`,
    roomId: room.id,
    gameId: room.gameId,
    gameTitle: `${room.gameTitle} (Offline)`,
    players: finishedRoom.participants.map((p) => ({
      userId: p.userId,
      username: p.username,
      score: p.score,
      isWinner: effectiveWinnerIds.includes(p.userId),
    })),
    durationSec: room.startedAt ? Math.max(1, Math.round((Date.now() - room.startedAt) / 1000)) : 0,
    completedAt: Date.now(),
  });

  return finishedRoom;
}

export function applyOfflineGameAction(
  room: GameRoom,
  actorId: string,
  payload: Record<string, unknown>,
  protectedUserIds?: Set<string>
): { room: GameRoom; finished: boolean; winnerIds: string[]; error?: string } {
  if (room.lifecycle !== 'GAME_STARTED' || room.paused) {
    return { room, finished: false, winnerIds: [] };
  }

  if (room.gameId === 'tictactoe') {
    const res = applyTicTacToeMove(
      room.gameState as TicTacToeState,
      actorId,
      Number(payload.cellIndex),
      room.participants.map((p) => p.userId)
    );
    if (!res.ok) return { room, finished: false, winnerIds: [], error: res.error };
    const nextRoom: GameRoom = { ...room, gameState: res.state };
    if (res.finished) {
      const winnerIds = res.state.winnerUserId ? [res.state.winnerUserId] : [];
      const finalized = finalizeOfflineMatch(nextRoom, winnerIds, undefined, protectedUserIds);
      return { room: finalized, finished: true, winnerIds: finalized.winnerIds };
    }
    return { room: nextRoom, finished: false, winnerIds: [] };
  }

  if (room.gameId === 'ludo') {
    const actionType = String(payload.type || '');
    if (actionType === 'roll') {
      const res = rollLudoDice(room.gameState as LudoState, actorId, { protectedUserIds });
      if (!res.ok) return { room, finished: false, winnerIds: [], error: res.error };
      return { room: { ...room, gameState: res.state }, finished: false, winnerIds: [] };
    }
    if (actionType === 'move') {
      const res = moveLudoPawn(room.gameState as LudoState, actorId, Number(payload.pawnId), {
        protectedUserIds,
      });
      if (!res.ok) return { room, finished: false, winnerIds: [], error: res.error };
      const nextRoom: GameRoom = { ...room, gameState: res.state };
      if (res.finished && res.state.winnerUserId) {
        const winnerIds = getOfflineLudoWinners(res.state);
        const finalized = finalizeOfflineMatch(
          nextRoom,
          winnerIds,
          res.state.scores,
          protectedUserIds
        );
        return {
          room: finalized,
          finished: true,
          winnerIds: finalized.winnerIds,
        };
      }
      return { room: nextRoom, finished: false, winnerIds: [] };
    }
  }

  if (room.gameId === 'snake-arena') {
    const dir = String(payload.dir || '') as 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
    if (['UP', 'DOWN', 'LEFT', 'RIGHT'].includes(dir)) {
      return {
        room: {
          ...room,
          gameState: setSnakeDirection(room.gameState as SnakeArenaState, actorId, dir),
        },
        finished: false,
        winnerIds: [],
      };
    }
  }

  return { room, finished: false, winnerIds: [] };
}

export function stepOfflineSnakeTick(
  room: GameRoom,
  protectedUserIds?: Set<string>
): {
  room: GameRoom;
  finished: boolean;
  winnerIds: string[];
} {
  let state = room.gameState as SnakeArenaState;
  for (const p of room.participants) {
    if (p.isBot) {
      state = setSnakeDirection(state, p.userId, pickSnakeBotDirection(state, p.userId));
    }
  }
  const stepped = stepSnakeArenaTick(state, { protectedUserIds });
  const nextRoom: GameRoom = {
    ...room,
    gameState: stepped.state,
    participants: room.participants.map((p) => ({
      ...p,
      score: stepped.state.snakes[p.userId]?.score ?? p.score,
    })),
  };
  if (stepped.finished) {
    const winnerIds = stepped.state.winnerUserId ? [stepped.state.winnerUserId] : [];
    const scores = Object.fromEntries(
      Object.values(stepped.state.snakes).map((s) => [s.userId, s.score])
    );
    const finalized = finalizeOfflineMatch(nextRoom, winnerIds, scores, protectedUserIds);
    return {
      room: finalized,
      finished: true,
      winnerIds: finalized.winnerIds,
    };
  }
  return { room: nextRoom, finished: false, winnerIds: [] };
}

export function getNextOfflineBotAction(
  room: GameRoom,
  protectedUserIds?: Set<string>
): {
  botId: string;
  payload: Record<string, unknown>;
} | null {
  if (room.lifecycle !== 'GAME_STARTED' || room.paused || !room.gameState) return null;
  if (room.gameId === 'tictactoe') {
    const st = room.gameState as TicTacToeState;
    if (st.winnerUserId || st.isDraw) return null;
    const bot = room.participants.find((p) => p.userId === st.turnUserId && p.isBot);
    if (!bot) return null;
    const cellIndex = pickTicTacToeBotMove(st, bot.userId, protectedUserIds);
    return cellIndex >= 0 ? { botId: bot.userId, payload: { cellIndex } } : null;
  }
  if (room.gameId === 'ludo') {
    const st = room.gameState as LudoState;
    if (st.winnerUserId) return null;
    const currentId = st.playerOrder[st.currentTurnIndex];
    const bot = room.participants.find((p) => p.userId === currentId && p.isBot);
    if (!bot) return null;
    const action = pickLudoBotAction(st, bot.userId, protectedUserIds);
    return { botId: bot.userId, payload: action };
  }
  return null;
}
