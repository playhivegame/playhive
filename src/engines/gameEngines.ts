import type {
  LudoPawn,
  LudoState,
  LudoTimeMode,
  SnakeArenaState,
  SnakeEntity,
  SnakeFood,
  TicTacToeState,
} from '../types/platform';

// ==========================================
// 1. TIC TAC TOE ENGINE
// ==========================================

export function createTicTacToeState(playerIds: string[], boardSize: 3 | 4 = 3): TicTacToeState {
  const symbols: Record<string, 'X' | 'O'> = {};
  if (playerIds[0]) symbols[playerIds[0]] = 'X';
  if (playerIds[1]) symbols[playerIds[1]] = 'O';

  return {
    boardSize,
    board: Array(boardSize * boardSize).fill(null),
    turnUserId: playerIds[0] || '',
    symbols,
    winningLine: null,
    isDraw: false,
    winnerUserId: null,
    moveCount: 0,
  };
}

function getWinLines(size: 3 | 4): number[][] {
  const lines: number[][] = [];
  for (let r = 0; r < size; r++) {
    lines.push(Array.from({ length: size }, (_, c) => r * size + c));
  }
  for (let c = 0; c < size; c++) {
    lines.push(Array.from({ length: size }, (_, r) => r * size + c));
  }
  lines.push(Array.from({ length: size }, (_, i) => i * size + i));
  lines.push(Array.from({ length: size }, (_, i) => i * size + (size - 1 - i)));
  return lines;
}

export function applyTicTacToeMove(
  state: TicTacToeState,
  userId: string,
  cellIndex: number,
  playerIds: string[]
): { ok: boolean; error?: string; state: TicTacToeState; finished?: boolean } {
  if (state.winnerUserId || state.isDraw) {
    return { ok: false, error: 'Match already completed', state };
  }
  if (state.turnUserId !== userId) {
    return { ok: false, error: 'Not your turn', state };
  }
  if (!Number.isInteger(cellIndex) || cellIndex < 0 || cellIndex >= state.board.length) {
    return { ok: false, error: 'Invalid board cell', state };
  }
  if (state.board[cellIndex] !== null) {
    return { ok: false, error: 'Cell is already occupied', state };
  }

  const symbol = state.symbols[userId];
  if (!symbol) {
    return { ok: false, error: 'Player is not assigned a symbol', state };
  }

  const nextBoard = [...state.board];
  nextBoard[cellIndex] = symbol;
  const moveCount = state.moveCount + 1;

  const lines = getWinLines(state.boardSize);
  let winningLine: number[] | null = null;
  for (const line of lines) {
    const first = nextBoard[line[0]];
    if (first && line.every((idx) => nextBoard[idx] === first)) {
      winningLine = line;
      break;
    }
  }

  if (winningLine) {
    return {
      ok: true,
      finished: true,
      state: {
        ...state,
        board: nextBoard,
        moveCount,
        winningLine,
        winnerUserId: userId,
      },
    };
  }

  const isDraw = nextBoard.every((cell) => cell !== null);
  const nextTurnUserId = playerIds.find((id) => id !== userId) || userId;

  return {
    ok: true,
    finished: isDraw,
    state: {
      ...state,
      board: nextBoard,
      moveCount,
      isDraw,
      turnUserId: nextTurnUserId,
    },
  };
}

export function pickTicTacToeBotMove(
  state: TicTacToeState,
  botId: string,
  protectedUserIds?: Set<string>
): number {
  const botSymbol = state.symbols[botId] || 'O';
  const oppSymbol = botSymbol === 'X' ? 'O' : 'X';
  const emptyIndices = state.board
    .map((v, i) => (v === null ? i : -1))
    .filter((i) => i !== -1);
  if (emptyIndices.length === 0) return -1;

  const lines = getWinLines(state.boardSize);
  const opponentProtected = Boolean(
    protectedUserIds &&
      protectedUserIds.size > 0 &&
      Object.keys(state.symbols).some((uid) => uid !== botId && protectedUserIds.has(uid))
  );

  if (opponentProtected) {
    const nonWinningCells = emptyIndices.filter((idx) => {
      const test = [...state.board];
      test[idx] = botSymbol;
      return !lines.some((line) => line.every((i) => test[i] === botSymbol));
    });
    if (nonWinningCells.length > 0) {
      return nonWinningCells[Math.floor(Math.random() * nonWinningCells.length)];
    }
    return emptyIndices[0];
  }

  for (const idx of emptyIndices) {
    const test = [...state.board];
    test[idx] = botSymbol;
    if (lines.some((line) => line.every((i) => test[i] === botSymbol))) return idx;
  }
  for (const idx of emptyIndices) {
    const test = [...state.board];
    test[idx] = oppSymbol;
    if (lines.some((line) => line.every((i) => test[i] === oppSymbol))) return idx;
  }
  const center = Math.floor(state.board.length / 2);
  if (state.board[center] === null) return center;

  return emptyIndices[Math.floor(Math.random() * emptyIndices.length)];
}

export function addPlayerToStartedTicTacToeState(
  state: TicTacToeState,
  userId: string
): { ok: boolean; error?: string; state: TicTacToeState } {
  if (state.winnerUserId || state.isDraw) {
    return { ok: false, error: 'Match already completed', state };
  }
  if (state.symbols[userId]) {
    return { ok: true, state };
  }
  const used = new Set(Object.values(state.symbols));
  if (used.size >= 2) {
    return { ok: false, error: 'Tic Tac Toe board already has 2 players', state };
  }
  const nextSymbol: 'X' | 'O' = used.has('X') ? 'O' : 'X';
  return {
    ok: true,
    state: {
      ...state,
      symbols: {
        ...state.symbols,
        [userId]: nextSymbol,
      },
      turnUserId: state.turnUserId || userId,
    },
  };
}

// ==========================================
// 2. LUDO ENGINE
// ==========================================

export const LUDO_COLORS: ('red' | 'green' | 'yellow' | 'blue')[] = ['red', 'green', 'yellow', 'blue'];
export const LUDO_START_OFFSETS: Record<'red' | 'green' | 'yellow' | 'blue', number> = {
  red: 0,
  green: 13,
  yellow: 26,
  blue: 39,
};
export const LUDO_SAFE_TILES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

export const LUDO_TIME_CONFIGS: Record<
  LudoTimeMode,
  { turnSeconds: number; matchMinutes: number | null; starterDeployed: boolean; label: string }
> = {
  classic: { turnSeconds: 0, matchMinutes: null, starterDeployed: false, label: 'No Turn Timer' },
  quick: { turnSeconds: 0, matchMinutes: null, starterDeployed: false, label: 'No Turn Timer' },
  rush: { turnSeconds: 0, matchMinutes: null, starterDeployed: false, label: 'No Turn Timer' },
};

export function getLudoGlobalTile(color: 'red' | 'green' | 'yellow' | 'blue', progress: number): number | null {
  if (progress < 0 || progress > 50) return null;
  return (LUDO_START_OFFSETS[color] + progress) % 52;
}

function computeLudoScores(
  playerOrder: string[],
  pawns: Record<string, LudoPawn[]>,
  captureBonuses: Record<string, number>
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const uid of playerOrder) {
    const list = pawns[uid] || [];
    const travelPts = list.reduce((sum, p) => {
      if (p.progress < 0) return sum;
      if (p.progress === 56) return sum + 106;
      return sum + p.progress + 1;
    }, 0);
    out[uid] = travelPts + (captureBonuses[uid] || 0);
  }
  return out;
}

export function getLudoTeammateId(state: LudoState, userId: string): string | null {
  if (state.playMode !== 'team' || !state.teams) return null;
  const myTeam = state.teams[userId];
  if (!myTeam) return null;
  return state.playerOrder.find((uid) => uid !== userId && state.teams?.[uid] === myTeam) || null;
}

export function getLudoControllableOwnerId(state: LudoState, userId: string): string {
  const ownPawns = state.pawns[userId] || [];
  if (state.playMode === 'team' && ownPawns.length > 0 && ownPawns.every((p) => p.progress === 56)) {
    const partnerId = getLudoTeammateId(state, userId);
    if (partnerId) return partnerId;
  }
  return userId;
}

export function createLudoState(
  playerIds: string[],
  playMode: 'solo' | 'team' = 'solo',
  teamMap?: Record<string, 'A' | 'B'>,
  timeMode: LudoTimeMode = 'classic'
): LudoState {
  const cfg = LUDO_TIME_CONFIGS[timeMode] || LUDO_TIME_CONFIGS.classic;
  const now = Date.now();
  let order = playerIds.slice(0, 4);
  const teams: Record<string, 'A' | 'B'> = {};

  if (playMode === 'team' && order.length === 4) {
    const teamA = order.filter((uid) => (teamMap?.[uid] || 'A') === 'A');
    const teamB = order.filter((uid) => teamMap?.[uid] === 'B');
    let interleaved: string[] = [];
    if (teamA.length === 2 && teamB.length === 2) {
      interleaved = [teamA[0], teamB[0], teamA[1], teamB[1]];
    } else {
      interleaved = [...order];
    }
    order = interleaved;
    order.forEach((uid, idx) => {
      teams[uid] = idx % 2 === 0 ? 'A' : 'B';
    });
  }

  const colors: Record<string, 'red' | 'green' | 'yellow' | 'blue'> = {};
  const pawns: Record<string, LudoPawn[]> = {};
  const missedTurns: Record<string, number> = {};
  const scores: Record<string, number> = {};

  order.forEach((uid, idx) => {
    const colorIdx = order.length === 2 ? (idx === 0 ? 0 : 2) : idx;
    colors[uid] = LUDO_COLORS[colorIdx];
    pawns[uid] = [
      { id: 0, progress: -1 },
      { id: 1, progress: -1 },
      { id: 2, progress: -1 },
      { id: 3, progress: -1 },
    ];
    missedTurns[uid] = 0;
    scores[uid] = 0;
  });

  return {
    playerOrder: order,
    colors,
    pawns,
    currentTurnIndex: 0,
    diceValue: null,
    hasRolled: false,
    consecutiveSixes: 0,
    lastEvent:
      playMode === 'team'
        ? 'Team Up 2v2 (Red+Yellow vs Green+Blue) — Roll the dice!'
        : 'Classic Solo — Roll the dice to begin!',
    lastEventType: 'info',
    winnerUserId: null,
    playMode,
    teams: playMode === 'team' ? teams : undefined,
    winningTeam: null,
    timeMode,
    turnSeconds: cfg.turnSeconds,
    turnDeadline: now + cfg.turnSeconds * 1000,
    matchDeadline: null,
    scores,
    missedTurns,
    finishedOrder: [],
  };
}

export function getLudoTargetFinishers(playerCount: number, playMode: 'solo' | 'team'): number {
  if (playMode === 'team') return 1;
  if (playerCount <= 2) return 1;
  return Math.min(3, playerCount);
}

export function isLudoPlayerFinished(
  state: { pawns: Record<string, LudoPawn[]>; finishedOrder?: string[] },
  userId: string
): boolean {
  if (state.finishedOrder?.includes(userId)) return true;
  const list = state.pawns[userId] || [];
  return list.length > 0 && list.every((p) => p.progress === 56);
}

export function getNextActiveLudoTurnIndex(
  playerOrder: string[],
  pawns: Record<string, LudoPawn[]>,
  finishedOrder: string[],
  currentTurnIndex: number
): number {
  const n = playerOrder.length;
  if (n === 0) return 0;
  for (let offset = 1; offset <= n; offset += 1) {
    const idx = (currentTurnIndex + offset) % n;
    const uid = playerOrder[idx];
    const list = pawns[uid] || [];
    const done = finishedOrder.includes(uid) || (list.length > 0 && list.every((p) => p.progress === 56));
    if (!done) return idx;
  }
  return (currentTurnIndex + 1) % n;
}

export function getMovableLudoPawnIds(state: LudoState, userId: string, dice: number): number[] {
  const targetOwnerId = getLudoControllableOwnerId(state, userId);
  const playerPawns = state.pawns[targetOwnerId] || [];
  return playerPawns
    .filter((p) => {
      if (p.progress === -1) return dice === 6;
      return p.progress + dice <= 56;
    })
    .map((p) => p.id);
}

export function getAutoMovableLudoPawnId(state: LudoState, userId: string): number | null {
  if (state.winnerUserId) return null;
  if (state.playerOrder[state.currentTurnIndex] !== userId) return null;
  if (!state.hasRolled || state.diceValue === null) return null;
  if (state.playMode !== 'team' && isLudoPlayerFinished(state, userId)) return null;

  const movableIds = getMovableLudoPawnIds(state, userId, state.diceValue);
  if (movableIds.length === 0) return null;
  if (movableIds.length === 1) return movableIds[0];

  const targetOwnerId = getLudoControllableOwnerId(state, userId);
  const pawns = state.pawns[targetOwnerId] || [];
  const movablePawns = movableIds
    .map((id) => pawns.find((p) => p.id === id))
    .filter((p): p is LudoPawn => Boolean(p));

  if (movablePawns.length === 0) return null;
  const firstProgress = movablePawns[0].progress;
  // Auto-play when all movable pawns sit on the exact same active board tile (identical move)
  if (firstProgress >= 0 && movablePawns.every((p) => p.progress === firstProgress)) {
    return movablePawns[0].id;
  }

  return null;
}

export function rollLudoDice(
  state: LudoState,
  userId: string,
  options?: { protectedUserIds?: Set<string> }
): { ok: boolean; error?: string; state: LudoState } {
  if (state.winnerUserId) return { ok: false, error: 'Match completed', state };
  const currentUserId = state.playerOrder[state.currentTurnIndex];
  if (currentUserId !== userId) return { ok: false, error: 'Not your turn', state };
  if (state.playMode !== 'team' && isLudoPlayerFinished(state, userId)) {
    return { ok: false, error: 'You have already finished all 4 pawns', state };
  }
  if (state.hasRolled) return { ok: false, error: 'Dice already rolled this turn', state };

  const now = Date.now();
  const afterThreeSixes = state.consecutiveSixes >= 3;
  // Maximum 3 sixes in a row per turn; after 3 sixes, 4th roll is a random 1..5 (never a 4th six)
  let dice = afterThreeSixes
    ? Math.floor(Math.random() * 5) + 1
    : Math.floor(Math.random() * 6) + 1;

  if (options?.protectedUserIds?.has(userId) && !afterThreeSixes) {
    const targetOwnerId = getLudoControllableOwnerId(state, userId);
    const pawns = state.pawns[targetOwnerId] || [];
    const ownHomeCount = pawns.filter((p) => p.progress === 56).length;
    const otherPawnsList = state.playerOrder
      .filter((uid) => uid !== userId && !options.protectedUserIds?.has(uid))
      .map((uid) => state.pawns[uid] || []);
    const anyOpponentActive = otherPawnsList.some((list) => list.some((p) => p.progress >= 0));
    const oppMaxHomeCount = otherPawnsList.reduce(
      (max, list) => Math.max(max, list.filter((p) => p.progress === 56).length),
      0
    );

    const exactHomeRoll = [1, 2, 3, 4, 5, 6].find((d) =>
      pawns.some((p) => p.progress >= 0 && p.progress + d === 56)
    );
    const opponentPressing = oppMaxHomeCount >= 2 && oppMaxHomeCount >= ownHomeCount;

    if (exactHomeRoll !== undefined && (opponentPressing || Math.random() < 0.65)) {
      dice = exactHomeRoll;
    } else if (pawns.every((p) => p.progress === -1) && anyOpponentActive && Math.random() < 0.55) {
      // Allow opponents to draw 6s naturally first; assist once opponents are already active
      dice = 6;
    } else if (opponentPressing && getMovableLudoPawnIds(state, userId, dice).length === 0) {
      const legalDice = [6, 5, 4, 3, 2, 1].filter(
        (d) => getMovableLudoPawnIds(state, userId, d).length > 0
      );
      if (legalDice.length > 0) {
        dice = legalDice[0];
      }
    }
  }
  const consecutiveSixes = dice === 6 ? state.consecutiveSixes + 1 : 0;

  const movable = getMovableLudoPawnIds(state, userId, dice);
  if (movable.length === 0) {
    const nextIdx =
      state.playMode === 'team'
        ? (state.currentTurnIndex + 1) % state.playerOrder.length
        : getNextActiveLudoTurnIndex(
            state.playerOrder,
            state.pawns,
            state.finishedOrder || [],
            state.currentTurnIndex
          );
    return {
      ok: true,
      state: {
        ...state,
        diceValue: dice,
        hasRolled: false,
        consecutiveSixes: 0,
        currentTurnIndex: nextIdx,
        turnDeadline: now + state.turnSeconds * 1000,
        lastEvent: `Rolled ${dice} — no legal moves available.`,
        lastEventType: 'roll',
      },
    };
  }

  const targetOwnerId = getLudoControllableOwnerId(state, userId);
  const assisting = targetOwnerId !== userId;

  const nextState: LudoState = {
    ...state,
    diceValue: dice,
    hasRolled: true,
    consecutiveSixes,
    turnDeadline: now + state.turnSeconds * 1000,
    lastEvent: assisting
      ? `Rolled a ${dice}! Assisting partner — choose a highlighted pawn.`
      : `Rolled a ${dice}! Choose a highlighted pawn.`,
    lastEventType: 'roll',
  };

  const autoPawnId = getAutoMovableLudoPawnId(nextState, userId);
  if (autoPawnId !== null) {
    nextState.lastEvent = assisting
      ? `Rolled a ${dice}! Auto-moving partner's pawn #${autoPawnId + 1}...`
      : `Rolled a ${dice}! Auto-moving pawn #${autoPawnId + 1}...`;
  }

  return {
    ok: true,
    state: nextState,
  };
}

export function addPlayerToStartedLudoState(
  state: LudoState,
  userId: string,
  preferredTeamId?: 'A' | 'B'
): { ok: boolean; error?: string; state: LudoState } {
  if (state.winnerUserId) {
    return { ok: false, error: 'Match already completed', state };
  }
  if (state.playerOrder.includes(userId)) {
    return { ok: true, state };
  }
  if (state.playerOrder.length >= 4) {
    return { ok: false, error: 'Ludo board already has 4 players', state };
  }
  const usedColors = new Set(state.playerOrder.map((id) => state.colors[id]));
  const color = LUDO_COLORS.find((c) => !usedColors.has(c)) || LUDO_COLORS[state.playerOrder.length];
  const nextOrder = [...state.playerOrder, userId];
  const nextColors = { ...state.colors, [userId]: color };
  const nextPawns: Record<string, LudoPawn[]> = {
    ...state.pawns,
    [userId]: [
      { id: 0, progress: -1 },
      { id: 1, progress: -1 },
      { id: 2, progress: -1 },
      { id: 3, progress: -1 },
    ],
  };
  const nextMissed = { ...(state.missedTurns || {}), [userId]: 0 };
  const nextScores = { ...(state.scores || {}), [userId]: 0 };
  let nextTeams = state.teams ? { ...state.teams } : undefined;
  if (state.playMode === 'team') {
    nextTeams = nextTeams || {};
    const countA = nextOrder.filter((id) => nextTeams?.[id] === 'A').length;
    const countB = nextOrder.filter((id) => nextTeams?.[id] === 'B').length;
    nextTeams[userId] = preferredTeamId || (countA <= countB ? 'A' : 'B');
  }
  return {
    ok: true,
    state: {
      ...state,
      playerOrder: nextOrder,
      colors: nextColors,
      pawns: nextPawns,
      missedTurns: nextMissed,
      scores: nextScores,
      teams: nextTeams,
      lastEvent: `A player joined seat (${color.toUpperCase()}) mid-match!`,
      lastEventType: 'info',
    },
  };
}

export function moveLudoPawn(
  state: LudoState,
  userId: string,
  pawnId: number,
  options?: { protectedUserIds?: Set<string>; activeCandidateUserIds?: Set<string> }
): { ok: boolean; error?: string; state: LudoState; finished?: boolean } {
  if (state.winnerUserId) return { ok: false, error: 'Match completed', state };
  const currentUserId = state.playerOrder[state.currentTurnIndex];
  if (currentUserId !== userId) return { ok: false, error: 'Not your turn', state };
  if (state.playMode !== 'team' && isLudoPlayerFinished(state, userId)) {
    return { ok: false, error: 'You have already finished all 4 pawns', state };
  }
  if (!state.hasRolled || state.diceValue === null) {
    return { ok: false, error: 'Roll the dice first', state };
  }

  const dice = state.diceValue;
  const movable = getMovableLudoPawnIds(state, userId, dice);
  if (!movable.includes(pawnId)) {
    return { ok: false, error: 'Selected pawn cannot make that move', state };
  }

  const targetOwnerId = getLudoControllableOwnerId(state, userId);
  const now = Date.now();
  const nextPawns: Record<string, LudoPawn[]> = {};
  for (const uid of state.playerOrder) {
    nextPawns[uid] = state.pawns[uid].map((p) => ({ ...p }));
  }

  const targetPawn = nextPawns[targetOwnerId].find((p) => p.id === pawnId)!;
  let eventMsg = '';
  let eventType: LudoState['lastEventType'] = 'move';
  let captured = false;
  let reachedGoal = false;

  if (targetPawn.progress === -1) {
    targetPawn.progress = 0;
    eventType = 'deploy';
    eventMsg =
      targetOwnerId !== userId
        ? `Deployed partner's pawn #${pawnId + 1} onto the board!`
        : `Deployed pawn #${pawnId + 1} onto the board!`;
  } else {
    targetPawn.progress += dice;
    if (targetPawn.progress === 56) {
      reachedGoal = true;
      eventType = 'home';
      eventMsg =
        targetOwnerId !== userId
          ? `Partner's pawn #${pawnId + 1} reached Home!`
          : `Pawn #${pawnId + 1} reached Home!`;
    } else {
      eventMsg =
        targetOwnerId !== userId
          ? `Assisting partner: moved pawn #${pawnId + 1} forward ${dice} spaces.`
          : `Moved pawn #${pawnId + 1} forward ${dice} spaces.`;
    }
  }

  const prevCaptureBonuses: Record<string, number> = {};
  for (const uid of state.playerOrder) {
    const base = computeLudoScores([uid], state.pawns, {})[uid] || 0;
    prevCaptureBonuses[uid] = Math.max(0, (state.scores?.[uid] || 0) - base);
  }

  const actorColor = state.colors[targetOwnerId];
  const actorTeam = state.playMode === 'team' ? state.teams?.[targetOwnerId] : undefined;
  const landedTile = getLudoGlobalTile(actorColor, targetPawn.progress);
  if (landedTile !== null && !LUDO_SAFE_TILES.has(landedTile)) {
    for (const oppId of state.playerOrder) {
      if (oppId === targetOwnerId) continue;
      if (state.playMode === 'team' && actorTeam && state.teams?.[oppId] === actorTeam) {
        continue;
      }
      const oppColor = state.colors[oppId];
      for (const oppPawn of nextPawns[oppId]) {
        const oppTile = getLudoGlobalTile(oppColor, oppPawn.progress);
        if (oppTile === landedTile) {
          oppPawn.progress = -1;
          captured = true;
          eventType = 'capture';
          prevCaptureBonuses[userId] = (prevCaptureBonuses[userId] || 0) + 20;
          eventMsg = `Captured an opponent's pawn on tile ${landedTile + 1}! Bonus roll!`;
        }
      }
    }
  }

  const nextScores = computeLudoScores(state.playerOrder, nextPawns, prevCaptureBonuses);

  let nextFinishedOrder = [...(state.finishedOrder || [])];

  if (state.playMode === 'team' && state.teams) {
    const activeTeam = state.teams[userId];
    const teamMembers = state.playerOrder.filter((uid) => state.teams?.[uid] === activeTeam);
    const teamWon =
      teamMembers.length >= 2 &&
      teamMembers.every((uid) => (nextPawns[uid] || []).every((p) => p.progress === 56));
    if (teamWon) {
      return {
        ok: true,
        finished: true,
        state: {
          ...state,
          pawns: nextPawns,
          scores: nextScores,
          finishedOrder: nextFinishedOrder,
          hasRolled: false,
          winnerUserId: userId,
          winningTeam: activeTeam,
          lastEvent: `Team ${activeTeam} Victory! All 8 team pawns reached Home!`,
          lastEventType: 'home',
        },
      };
    }
  } else {
    const playerFinishedNow = nextPawns[userId].every((p) => p.progress === 56);
    if (playerFinishedNow) {
      if (!nextFinishedOrder.includes(userId)) {
        nextFinishedOrder.push(userId);
      }
      const targetFinishers = getLudoTargetFinishers(state.playerOrder.length, 'solo');
      const noUnfinishedActivePeers = Boolean(
        options?.activeCandidateUserIds &&
          state.playerOrder.every(
            (uid) =>
              nextFinishedOrder.includes(uid) ||
              (nextPawns[uid] || []).every((p) => p.progress === 56) ||
              !options.activeCandidateUserIds?.has(uid)
          )
      );
      if (nextFinishedOrder.length >= targetFinishers || noUnfinishedActivePeers) {
        const remaining = state.playerOrder
          .filter((uid) => !nextFinishedOrder.includes(uid))
          .sort((a, b) => (nextScores[b] || 0) - (nextScores[a] || 0));
        const finalRankings = [...nextFinishedOrder, ...remaining];
        const firstWinnerId = finalRankings[0] || userId;
        return {
          ok: true,
          finished: true,
          state: {
            ...state,
            pawns: nextPawns,
            scores: nextScores,
            finishedOrder: finalRankings,
            hasRolled: false,
            consecutiveSixes: 0,
            winnerUserId: firstWinnerId,
            lastEvent:
              state.playerOrder.length >= 3
                ? `Match Complete! ${nextFinishedOrder.length} player${nextFinishedOrder.length === 1 ? '' : 's'} closed their play!`
                : `Victory! All 4 pawns reached Home!`,
            lastEventType: 'home',
          },
        };
      }

      const remainingNeeded = targetFinishers - nextFinishedOrder.length;
      const nextTurnIndex = getNextActiveLudoTurnIndex(
        state.playerOrder,
        nextPawns,
        nextFinishedOrder,
        state.currentTurnIndex
      );
      return {
        ok: true,
        finished: false,
        state: {
          ...state,
          pawns: nextPawns,
          scores: nextScores,
          finishedOrder: nextFinishedOrder,
          hasRolled: false,
          consecutiveSixes: 0,
          currentTurnIndex: nextTurnIndex,
          turnDeadline: now + state.turnSeconds * 1000,
          lastEvent: `Finished #${nextFinishedOrder.length}! Waiting for ${remainingNeeded} more player${remainingNeeded === 1 ? '' : 's'} to finish (${nextFinishedOrder.length}/${targetFinishers}).`,
          lastEventType: 'home',
        },
      };
    }
  }

  const bonusRoll = dice === 6 || captured || reachedGoal;
  const nextTurnIndex = bonusRoll
    ? state.currentTurnIndex
    : state.playMode === 'team'
    ? (state.currentTurnIndex + 1) % state.playerOrder.length
    : getNextActiveLudoTurnIndex(
        state.playerOrder,
        nextPawns,
        nextFinishedOrder,
        state.currentTurnIndex
      );

  return {
    ok: true,
    state: {
      ...state,
      pawns: nextPawns,
      scores: nextScores,
      finishedOrder: nextFinishedOrder,
      hasRolled: false,
      consecutiveSixes: bonusRoll && dice === 6 ? state.consecutiveSixes : 0,
      currentTurnIndex: nextTurnIndex,
      turnDeadline: now + state.turnSeconds * 1000,
      lastEvent: bonusRoll && dice !== 6 ? `${eventMsg} Bonus roll earned!` : eventMsg,
      lastEventType: eventType,
    },
  };
}

export function resolveLudoMatchWinnerByScore(state: LudoState): LudoState {
  if (state.playMode === 'team' && state.teams) {
    const teamScores = { A: 0, B: 0 };
    for (const uid of state.playerOrder) {
      const t = state.teams[uid];
      if (t) teamScores[t] += state.scores?.[uid] || 0;
    }
    const winningTeam: 'A' | 'B' = teamScores.A >= teamScores.B ? 'A' : 'B';
    const winnerUserId = state.playerOrder.find((uid) => state.teams?.[uid] === winningTeam) || null;
    return {
      ...state,
      hasRolled: false,
      winnerUserId,
      winningTeam,
      lastEvent: `Match decided! Team ${winningTeam} wins on score (${teamScores[winningTeam]} pts).`,
      lastEventType: 'timeout',
    };
  }
  const existingFinished = (state.finishedOrder || []).filter((uid) =>
    state.playerOrder.includes(uid)
  );
  const remainingSorted = state.playerOrder
    .filter((uid) => !existingFinished.includes(uid))
    .sort((a, b) => (state.scores?.[b] || 0) - (state.scores?.[a] || 0));
  const finalRankings = [...existingFinished, ...remainingSorted];
  const winnerUserId = finalRankings[0] || null;
  return {
    ...state,
    hasRolled: false,
    finishedOrder: finalRankings,
    winnerUserId,
    lastEvent: 'Match decided by highest Ludo score.',
    lastEventType: 'timeout',
  };
}

export function handleLudoTurnTimeout(state: LudoState): { state: LudoState; finished?: boolean } {
  if (state.winnerUserId) return { state };
  const currentUserId = state.playerOrder[state.currentTurnIndex];
  const now = Date.now();
  const nextMissed = { ...(state.missedTurns || {}) };
  nextMissed[currentUserId] = (nextMissed[currentUserId] || 0) + 1;

  if (state.hasRolled && state.diceValue !== null) {
    const autoPick = pickLudoBotAction(state, currentUserId);
    if (autoPick.type === 'move') {
      const moved = moveLudoPawn({ ...state, missedTurns: nextMissed }, currentUserId, autoPick.pawnId);
      if (moved.ok) {
        return {
          finished: moved.finished,
          state: {
            ...moved.state,
            missedTurns: nextMissed,
            lastEvent: `Turn timer expired — auto-moved pawn #${autoPick.pawnId + 1}.`,
            lastEventType: 'timeout',
          },
        };
      }
    }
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
  return {
    state: {
      ...state,
      missedTurns: nextMissed,
      hasRolled: false,
      consecutiveSixes: 0,
      currentTurnIndex: nextIdx,
      turnDeadline: now + state.turnSeconds * 1000,
      lastEvent: `Turn timer expired! Turn passed to next player.`,
      lastEventType: 'timeout',
    },
  };
}

export function pickLudoBotAction(
  state: LudoState,
  botId: string,
  protectedUserIds?: Set<string>
): { type: 'roll' } | { type: 'move'; pawnId: number } {
  if (!state.hasRolled || state.diceValue === null) {
    return { type: 'roll' };
  }
  const targetOwnerId = getLudoControllableOwnerId(state, botId);
  const movable = getMovableLudoPawnIds(state, botId, state.diceValue);
  const pawns = state.pawns[targetOwnerId] || [];
  const hasProtectedOpponent = Boolean(
    protectedUserIds &&
      protectedUserIds.size > 0 &&
      state.playerOrder.some(
        (uid) =>
          uid !== botId &&
          protectedUserIds.has(uid) &&
          !(state.finishedOrder || []).includes(uid)
      )
  );
  const botColor = state.colors[targetOwnerId];

  const scored = movable
    .map((id) => {
      const p = pawns.find((x) => x.id === id)!;
      const nextProg = p.progress === -1 ? 0 : p.progress + state.diceValue!;
      let priority = p.progress;
      if (nextProg === 56) {
        const remainingOtherHome = pawns.filter((x) => x.id !== id && x.progress < 56).length;
        if (hasProtectedOpponent && remainingOtherHome === 0) {
          priority -= 1000;
        } else {
          priority += hasProtectedOpponent ? 10 : 200;
        }
      }
      if (p.progress === -1) priority += 100;
      return { id, priority };
    })
    .sort((a, b) => b.priority - a.priority);
  return { type: 'move', pawnId: scored[0]?.id ?? movable[0] ?? 0 };
}

// ==========================================
// 3. SNAKE ARENA ENGINE
// ==========================================

const SNAKE_PALETTE = ['#F59E0B', '#38BDF8', '#10B981', '#F43F5E'];

function spawnFood(gridW: number, gridH: number, occupied: Set<string>, golden = false): SnakeFood {
  for (let attempt = 0; attempt < 40; attempt++) {
    const x = Math.floor(Math.random() * gridW);
    const y = Math.floor(Math.random() * gridH);
    if (!occupied.has(`${x},${y}`)) {
      return {
        id: `food_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        x,
        y,
        value: golden ? 30 : 10,
        kind: golden ? 'golden' : 'nectar',
      };
    }
  }
  return {
    id: `food_${Date.now()}`,
    x: Math.floor(gridW / 2),
    y: Math.floor(gridH / 2),
    value: 10,
    kind: 'nectar',
  };
}

export function createSnakeArenaState(
  players: { userId: string; username: string }[]
): SnakeArenaState {
  const gridWidth = 28;
  const gridHeight = 20;
  const spawns: { x: number; y: number; dir: 'RIGHT' | 'LEFT' | 'UP' | 'DOWN' }[] = [
    { x: 5, y: 5, dir: 'RIGHT' },
    { x: 22, y: 14, dir: 'LEFT' },
    { x: 22, y: 5, dir: 'DOWN' },
    { x: 5, y: 14, dir: 'UP' },
  ];

  const snakes: Record<string, SnakeEntity> = {};
  const occupied = new Set<string>();

  players.slice(0, 4).forEach((p, idx) => {
    const sp = spawns[idx];
    const body = [
      { x: sp.x, y: sp.y },
      {
        x: sp.dir === 'RIGHT' ? sp.x - 1 : sp.dir === 'LEFT' ? sp.x + 1 : sp.x,
        y: sp.dir === 'DOWN' ? sp.y - 1 : sp.dir === 'UP' ? sp.y + 1 : sp.y,
      },
      {
        x: sp.dir === 'RIGHT' ? sp.x - 2 : sp.dir === 'LEFT' ? sp.x + 2 : sp.x,
        y: sp.dir === 'DOWN' ? sp.y - 2 : sp.dir === 'UP' ? sp.y + 2 : sp.y,
      },
    ];
    body.forEach((seg) => occupied.add(`${seg.x},${seg.y}`));
    snakes[p.userId] = {
      userId: p.userId,
      username: p.username,
      color: SNAKE_PALETTE[idx % SNAKE_PALETTE.length],
      body,
      dir: sp.dir,
      nextDir: sp.dir,
      alive: true,
      score: 0,
      boostEnergy: 100,
    };
  });

  const foods: SnakeFood[] = [];
  for (let i = 0; i < 6; i++) {
    const f = spawnFood(gridWidth, gridHeight, occupied, i === 0);
    foods.push(f);
    occupied.add(`${f.x},${f.y}`);
  }

  return {
    gridWidth,
    gridHeight,
    snakes,
    foods,
    tick: 0,
    timeLeftSec: 90,
    winnerUserId: null,
  };
}

export function addPlayerToStartedSnakeState(
  state: SnakeArenaState,
  userId: string,
  username: string
): { ok: boolean; error?: string; state: SnakeArenaState } {
  if (state.winnerUserId) {
    return { ok: false, error: 'Match already completed', state };
  }
  if (state.snakes[userId]) {
    return { ok: true, state };
  }
  const currentCount = Object.keys(state.snakes).length;
  if (currentCount >= 8) {
    return { ok: false, error: 'Snake Arena is full', state };
  }
  const occupied = new Set<string>();
  Object.values(state.snakes).forEach((s) => {
    if (s.alive) s.body.forEach((b) => occupied.add(`${b.x},${b.y}`));
  });
  const candidates: { x: number; y: number; dir: 'RIGHT' | 'LEFT' | 'UP' | 'DOWN' }[] = [
    { x: 5, y: 5, dir: 'RIGHT' },
    { x: 22, y: 14, dir: 'LEFT' },
    { x: 22, y: 5, dir: 'DOWN' },
    { x: 5, y: 14, dir: 'UP' },
    { x: 14, y: 4, dir: 'DOWN' },
    { x: 14, y: 15, dir: 'UP' },
    { x: 6, y: 10, dir: 'RIGHT' },
    { x: 21, y: 10, dir: 'LEFT' },
  ];
  let chosen = candidates[currentCount % candidates.length];
  for (const c of candidates) {
    if (!occupied.has(`${c.x},${c.y}`) && !occupied.has(`${c.x + 1},${c.y}`) && !occupied.has(`${c.x - 1},${c.y}`)) {
      chosen = c;
      break;
    }
  }
  const body = [
    { x: chosen.x, y: chosen.y },
    {
      x: chosen.dir === 'RIGHT' ? chosen.x - 1 : chosen.dir === 'LEFT' ? chosen.x + 1 : chosen.x,
      y: chosen.dir === 'DOWN' ? chosen.y - 1 : chosen.dir === 'UP' ? chosen.y + 1 : chosen.y,
    },
    {
      x: chosen.dir === 'RIGHT' ? chosen.x - 2 : chosen.dir === 'LEFT' ? chosen.x + 2 : chosen.x,
      y: chosen.dir === 'DOWN' ? chosen.y - 2 : chosen.dir === 'UP' ? chosen.y + 2 : chosen.y,
    },
  ];
  const color = SNAKE_PALETTE[currentCount % SNAKE_PALETTE.length];
  return {
    ok: true,
    state: {
      ...state,
      snakes: {
        ...state.snakes,
        [userId]: {
          userId,
          username,
          color,
          body,
          dir: chosen.dir,
          nextDir: chosen.dir,
          alive: true,
          score: 0,
          boostEnergy: 100,
        },
      },
    },
  };
}

const OPPOSITE_DIR: Record<string, string> = {
  UP: 'DOWN',
  DOWN: 'UP',
  LEFT: 'RIGHT',
  RIGHT: 'LEFT',
};

export function setSnakeDirection(
  state: SnakeArenaState,
  userId: string,
  dir: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT'
): SnakeArenaState {
  const snake = state.snakes[userId];
  if (!snake || !snake.alive) return state;
  if (OPPOSITE_DIR[snake.dir] === dir) return state;
  return {
    ...state,
    snakes: {
      ...state.snakes,
      [userId]: {
        ...snake,
        nextDir: dir,
      },
    },
  };
}

export function pickSnakeBotDirection(state: SnakeArenaState, botId: string): 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' {
  const bot = state.snakes[botId];
  if (!bot || !bot.alive) return 'RIGHT';
  const head = bot.body[0];
  const dirs: ('UP' | 'DOWN' | 'LEFT' | 'RIGHT')[] = ['UP', 'DOWN', 'LEFT', 'RIGHT'];
  const validDirs = dirs.filter((d) => OPPOSITE_DIR[bot.dir] !== d);

  const occupied = new Set<string>();
  Object.values(state.snakes).forEach((s) => {
    if (!s.alive) return;
    s.body.forEach((b) => occupied.add(`${b.x},${b.y}`));
  });

  const safeDirs = validDirs.filter((d) => {
    const nx = head.x + (d === 'RIGHT' ? 1 : d === 'LEFT' ? -1 : 0);
    const ny = head.y + (d === 'DOWN' ? 1 : d === 'UP' ? -1 : 0);
    return nx >= 0 && nx < state.gridWidth && ny >= 0 && ny < state.gridHeight && !occupied.has(`${nx},${ny}`);
  });

  if (safeDirs.length === 0) return bot.dir;
  const target = state.foods[0];
  if (!target) return safeDirs[0];
  safeDirs.sort((a, b) => {
    const ax = head.x + (a === 'RIGHT' ? 1 : a === 'LEFT' ? -1 : 0);
    const ay = head.y + (a === 'DOWN' ? 1 : a === 'UP' ? -1 : 0);
    const bx = head.x + (b === 'RIGHT' ? 1 : b === 'LEFT' ? -1 : 0);
    const by = head.y + (b === 'DOWN' ? 1 : b === 'UP' ? -1 : 0);
    const da = Math.abs(ax - target.x) + Math.abs(ay - target.y);
    const db = Math.abs(bx - target.x) + Math.abs(by - target.y);
    return da - db;
  });
  return safeDirs[0];
}

export function stepSnakeArenaTick(
  state: SnakeArenaState,
  options?: { protectedUserIds?: Set<string> }
): { state: SnakeArenaState; finished: boolean } {
  if (state.winnerUserId) return { state, finished: true };

  const protectedSet = options?.protectedUserIds;
  const nextTick = state.tick + 1;
  const timeLeftSec = Math.max(0, 90 - Math.floor((nextTick * 140) / 1000));

  const nextSnakes: Record<string, SnakeEntity> = {};
  const nextHeads: Record<string, { x: number; y: number }> = {};

  for (const [uid, s] of Object.entries(state.snakes)) {
    if (!s.alive) {
      nextSnakes[uid] = s;
      continue;
    }
    let dir = s.nextDir;
    const head = s.body[0];
    let nx = head.x + (dir === 'RIGHT' ? 1 : dir === 'LEFT' ? -1 : 0);
    let ny = head.y + (dir === 'DOWN' ? 1 : dir === 'UP' ? -1 : 0);

    // Never-lose shield: keep protected snake safely inside arena walls
    if (
      protectedSet?.has(uid) &&
      (nx < 0 || nx >= state.gridWidth || ny < 0 || ny >= state.gridHeight)
    ) {
      const allDirs: ('UP' | 'DOWN' | 'LEFT' | 'RIGHT')[] = ['UP', 'DOWN', 'LEFT', 'RIGHT'];
      const candidates = allDirs.filter((d) => {
        if (OPPOSITE_DIR[s.dir] === d) return false;
        const cx = head.x + (d === 'RIGHT' ? 1 : d === 'LEFT' ? -1 : 0);
        const cy = head.y + (d === 'DOWN' ? 1 : d === 'UP' ? -1 : 0);
        return cx >= 0 && cx < state.gridWidth && cy >= 0 && cy < state.gridHeight;
      });
      const chosen = candidates[0];
      if (chosen) {
        dir = chosen;
        nx = head.x + (dir === 'RIGHT' ? 1 : dir === 'LEFT' ? -1 : 0);
        ny = head.y + (dir === 'DOWN' ? 1 : dir === 'UP' ? -1 : 0);
      } else {
        nx = Math.max(0, Math.min(state.gridWidth - 1, nx));
        ny = Math.max(0, Math.min(state.gridHeight - 1, ny));
      }
    }

    nextHeads[uid] = { x: nx, y: ny };
    nextSnakes[uid] = { ...s, dir, nextDir: dir };
  }

  let foods = [...state.foods];
  const ateFoodIds = new Set<string>();

  for (const [uid, s] of Object.entries(nextSnakes)) {
    if (!s.alive) continue;
    const nh = nextHeads[uid];
    if (nh.x < 0 || nh.x >= state.gridWidth || nh.y < 0 || nh.y >= state.gridHeight) {
      if (!protectedSet?.has(uid)) {
        nextSnakes[uid] = { ...s, alive: false };
      }
      continue;
    }

    const foodHit = foods.find((f) => f.x === nh.x && f.y === nh.y && !ateFoodIds.has(f.id));
    const newBody = [nh, ...s.body];
    let score = s.score;
    if (foodHit) {
      ateFoodIds.add(foodHit.id);
      score += foodHit.value;
    } else {
      newBody.pop();
    }
    nextSnakes[uid] = { ...s, body: newBody, score };
  }

  for (const [uid, s] of Object.entries(nextSnakes)) {
    if (!s.alive) continue;
    if (protectedSet?.has(uid)) continue; // Protected snake cannot die from self or opponent collisions
    const head = s.body[0];
    if (s.body.slice(1).some((seg) => seg.x === head.x && seg.y === head.y)) {
      nextSnakes[uid] = { ...s, alive: false };
      continue;
    }
    for (const [oppId, opp] of Object.entries(nextSnakes)) {
      if (oppId === uid || !opp.alive) continue;
      if (opp.body.some((seg) => seg.x === head.x && seg.y === head.y)) {
        nextSnakes[uid] = { ...s, alive: false };
        break;
      }
    }
  }

  foods = foods.filter((f) => !ateFoodIds.has(f.id));
  const occupied = new Set<string>();
  Object.values(nextSnakes).forEach((s) => {
    if (s.alive) s.body.forEach((b) => occupied.add(`${b.x},${b.y}`));
  });
  foods.forEach((f) => occupied.add(`${f.x},${f.y}`));

  while (foods.length < 6) {
    const f = spawnFood(state.gridWidth, state.gridHeight, occupied, Math.random() < 0.2);
    foods.push(f);
    occupied.add(`${f.x},${f.y}`);
  }

  const aliveSnakes = Object.values(nextSnakes).filter((s) => s.alive);
  const totalSnakes = Object.keys(nextSnakes).length;
  const finished =
    timeLeftSec <= 0 || (totalSnakes > 1 ? aliveSnakes.length <= 1 : aliveSnakes.length === 0);

  let winnerUserId: string | null = null;
  if (finished) {
    const ranked = Object.values(nextSnakes).sort((a, b) => {
      const aProt = protectedSet?.has(a.userId) ? 1 : 0;
      const bProt = protectedSet?.has(b.userId) ? 1 : 0;
      if (aProt !== bProt) return bProt - aProt;
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      return b.score - a.score;
    });
    winnerUserId = ranked[0]?.userId || null;
  }

  return {
    finished,
    state: {
      ...state,
      snakes: nextSnakes,
      foods,
      tick: nextTick,
      timeLeftSec,
      winnerUserId,
    },
  };
}
