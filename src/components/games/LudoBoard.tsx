import React, { useEffect, useRef, useState } from 'react';
import { Crown, Shield, Users } from 'lucide-react';
import type { LudoState, RoomParticipant } from '../../types/platform';
import {
  getAutoMovableLudoPawnId,
  getLudoControllableOwnerId,
  getMovableLudoPawnIds,
} from '../../engines/gameEngines';
import { soundFx } from '../../utils/sound';
import { LudoDice3D } from './LudoDice3D';

// Exact 52-tile clockwise outer ring coordinates [row, col] on 15x15 Ludo grid
const TRACK_COORDS: [number, number][] = [
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7], [0, 8],
  [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14], [8, 14],
  [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7], [14, 6],
  [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0], [6, 0],
];

const HOME_STRETCH_COORDS: Record<'red' | 'green' | 'yellow' | 'blue', [number, number][]> = {
  red: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  green: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  yellow: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
  blue: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
};

const GOAL_COORDS: Record<'red' | 'green' | 'yellow' | 'blue', [number, number]> = {
  red: [7, 6.28],
  green: [6.28, 7],
  yellow: [7, 7.72],
  blue: [7.72, 7],
};

// Classic 2x2 inner yard pad centers aligned cleanly to the white yard box
const YARD_COORDS: Record<'red' | 'green' | 'yellow' | 'blue', [number, number][]> = {
  red: [[1.65, 1.65], [1.65, 3.35], [3.35, 1.65], [3.35, 3.35]],
  green: [[1.65, 10.65], [1.65, 12.35], [3.35, 10.65], [3.35, 12.35]],
  yellow: [[10.65, 10.65], [10.65, 12.35], [12.35, 10.65], [12.35, 12.35]],
  blue: [[10.65, 1.65], [10.65, 3.35], [12.35, 1.65], [12.35, 3.35]],
};

const START_OFFSET: Record<'red' | 'green' | 'yellow' | 'blue', number> = {
  red: 0,
  green: 13,
  yellow: 26,
  blue: 39,
};

const SAFE_TILES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

type LudoColor = 'red' | 'green' | 'yellow' | 'blue';

const ROTATABLE_ARROWS = ['→', '↓', '←', '↑'] as const;

export function getLudoRotationSteps(
  isOffline: boolean,
  isSpectator: boolean,
  myColor?: LudoColor
): 0 | 1 | 2 | 3 {
  if (isOffline || isSpectator || !myColor) return 0;
  if (myColor === 'green') return 1;
  if (myColor === 'red') return 2;
  if (myColor === 'blue') return 3;
  return 0;
}

export function rotateLudoCoord(
  row: number,
  col: number,
  rotSteps: 0 | 1 | 2 | 3
): [number, number] {
  if (rotSteps === 1) return [col, 14 - row];
  if (rotSteps === 2) return [14 - row, 14 - col];
  if (rotSteps === 3) return [14 - col, row];
  return [row, col];
}

export function unrotateLudoCell(
  vr: number,
  vc: number,
  rotSteps: 0 | 1 | 2 | 3
): [number, number] {
  if (rotSteps === 1) return [14 - vc, vr];
  if (rotSteps === 2) return [14 - vr, 14 - vc];
  if (rotSteps === 3) return [vc, 14 - vr];
  return [vr, vc];
}

export function rotateArrowChar(
  arrow: string | null,
  rotSteps: 0 | 1 | 2 | 3
): string | null {
  if (!arrow || rotSteps === 0) return arrow;
  const idx = ROTATABLE_ARROWS.indexOf(arrow as (typeof ROTATABLE_ARROWS)[number]);
  if (idx === -1) return arrow;
  return ROTATABLE_ARROWS[(idx + rotSteps) % 4];
}

export interface DeviceDiceProfile {
  key: string;
  diceSize: number;
  dockWidthClass: string;
  boxClass: string;
  eventClass: string;
  turnClass: string;
  pillClass: string;
}

export function getDeviceDiceProfile(
  width: number,
  height: number,
  maximized: boolean
): DeviceDiceProfile {
  if (width < 400 || (width < 640 && (maximized || height < 720))) {
    return {
      key: 'mobile-compact',
      diceSize: 56,
      dockWidthClass: 'max-w-[min(84vw,300px)]',
      boxClass: 'rounded-xl border-2 px-2.5 py-2 gap-1 min-h-[120px]',
      eventClass: 'text-[11px] font-semibold',
      turnClass: 'text-[11px] font-extrabold',
      pillClass: 'text-[11px] font-bold px-2.5 py-0.5 rounded-lg',
    };
  }
  if (width < 640) {
    return {
      key: 'mobile',
      diceSize: 70,
      dockWidthClass: 'max-w-[min(88vw,350px)]',
      boxClass: 'rounded-2xl border-2 px-3 py-2.5 gap-1.5 min-h-[146px]',
      eventClass: 'text-xs font-semibold',
      turnClass: 'text-xs font-extrabold',
      pillClass: 'text-xs font-bold px-3 py-1 rounded-lg',
    };
  }
  if (width < 1024) {
    if (maximized && height < 760) {
      return {
        key: 'tablet-compact',
        diceSize: 72,
        dockWidthClass: 'max-w-[min(78vw,400px)]',
        boxClass: 'rounded-2xl border-2 px-3.5 py-2.5 gap-1.5 min-h-[150px]',
        eventClass: 'text-xs font-semibold',
        turnClass: 'text-xs font-extrabold',
        pillClass: 'text-xs font-bold px-3 py-1 rounded-lg',
      };
    }
    return {
      key: 'tablet',
      diceSize: 88,
      dockWidthClass: 'max-w-[440px]',
      boxClass: 'rounded-2xl border-2 px-4 py-3 gap-2 min-h-[180px]',
      eventClass: 'text-xs font-semibold',
      turnClass: 'text-xs font-extrabold',
      pillClass: 'text-xs font-bold px-3.5 py-1 rounded-lg',
    };
  }
  if (width < 1280) {
    if (maximized && height < 820) {
      return {
        key: 'desktop-compact',
        diceSize: 84,
        dockWidthClass: 'max-w-[450px]',
        boxClass: 'rounded-2xl border-2 px-4 py-3 gap-2 min-h-[172px]',
        eventClass: 'text-xs font-semibold',
        turnClass: 'text-xs font-extrabold',
        pillClass: 'text-xs font-bold px-3.5 py-1 rounded-lg',
      };
    }
    return {
      key: 'desktop',
      diceSize: 102,
      dockWidthClass: 'max-w-[480px]',
      boxClass: 'rounded-2xl border-2 px-5 py-3.5 gap-2.5 min-h-[206px]',
      eventClass: 'text-xs font-semibold',
      turnClass: 'text-sm font-extrabold',
      pillClass: 'text-xs font-bold px-4 py-1.5 rounded-xl',
    };
  }
  if (maximized && height < 860) {
    return {
      key: 'wide-compact',
      diceSize: 90,
      dockWidthClass: 'max-w-[460px]',
      boxClass: 'rounded-2xl border-2 px-4 py-3 gap-2 min-h-[184px]',
      eventClass: 'text-xs font-semibold',
      turnClass: 'text-xs font-extrabold',
      pillClass: 'text-xs font-bold px-3.5 py-1 rounded-lg',
    };
  }
  return {
    key: 'wide',
    diceSize: 114,
    dockWidthClass: 'max-w-[520px]',
    boxClass: 'rounded-2xl border-2 px-6 py-4 gap-2.5 min-h-[224px]',
    eventClass: 'text-[13px] font-semibold',
    turnClass: 'text-sm font-extrabold',
    pillClass: 'text-xs font-bold px-4 py-1.5 rounded-xl',
  };
}

const COLOR_STYLES: Record<
  LudoColor,
  {
    fill: string;
    light: string;
    dark: string;
    border: string;
    pip: string;
    label: string;
  }
> = {
  red: {
    fill: '#E11D48',
    light: '#FB7185',
    dark: '#9F1239',
    border: '#FDA4AF',
    pip: '#FFFFFF',
    label: 'Red',
  },
  green: {
    fill: '#16A34A',
    light: '#4ADE80',
    dark: '#14532D',
    border: '#86EFAC',
    pip: '#FFFFFF',
    label: 'Green',
  },
  yellow: {
    fill: '#EAB308',
    light: '#FDE047',
    dark: '#A16207',
    border: '#FEF08A',
    pip: '#1E293B',
    label: 'Yellow',
  },
  blue: {
    fill: '#2563EB',
    light: '#60A5FA',
    dark: '#1E3A8A',
    border: '#93C5FD',
    pip: '#FFFFFF',
    label: 'Blue',
  },
};

// Face pips rendered via Three.js 3D cube in LudoDice3D

// Ludo King sculpted pointy-bottom pin pawn SVG with larger inner circle
const LudoKingPawnSvg: React.FC<{
  color: LudoColor;
  movable: boolean;
  uid: string;
  pawnId: number;
}> = ({ color, movable, uid, pawnId }) => {
  const theme = COLOR_STYLES[color];
  const gradId = `pawn_${color}_${uid}_${pawnId}`.replace(/[^a-zA-Z0-9_]/g, '');
  return (
    <svg viewBox="0 0 40 50" className="w-full h-full overflow-visible drop-shadow-[0_3px_3px_rgba(0,0,0,0.45)]">
      <defs>
        <radialGradient id={gradId} cx="35%" cy="28%" r="70%">
          <stop offset="0%" stopColor={theme.light} />
          <stop offset="55%" stopColor={theme.fill} />
          <stop offset="100%" stopColor={theme.dark} />
        </radialGradient>
      </defs>
      {/* Grounded contact shadow directly beneath pointy tip */}
      <ellipse cx="20" cy="46.2" rx="8.5" ry="2.6" fill="rgba(15,23,42,0.42)" />
      {/* Pulsing selection base halo when movable */}
      {movable && (
        <ellipse
          cx="20"
          cy="44.2"
          rx="13.5"
          ry="4.5"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.4"
          opacity="0.95"
        />
      )}
      {/* Pointy-bottom Ludo King pin body */}
      <path
        d="M20 3C10.4 3 4 9.8 4 18.4C4 27 13.6 35.8 19.1 43.9C19.55 44.55 20.45 44.55 20.9 43.9C26.4 35.8 36 27 36 18.4C36 9.8 29.6 3 20 3Z"
        fill={`url(#${gradId})`}
        stroke="#FFFFFF"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {/* Larger white inner collar & colored core circle */}
      <circle cx="20" cy="17.8" r="10.4" fill="#FFFFFF" opacity="0.94" />
      <circle cx="20" cy="17.8" r="7.4" fill={`url(#${gradId})`} />
      {/* Glossy top-left highlight */}
      <ellipse cx="15.5" cy="11.2" rx="3.2" ry="1.8" transform="rotate(-24 15.5 11.2)" fill="#FFFFFF" opacity="0.58" />
    </svg>
  );
};

// Crisp 8-pointed Ludo King safe star SVG
const SafeStarSvg: React.FC<{ color?: string }> = ({ color = '#94A3B8' }) => (
  <svg viewBox="0 0 24 24" className="w-[62%] h-[62%]" aria-hidden="true">
    <path
      d="M12 1.8L14.6 8.3L21.5 8.8L16.1 13.2L17.9 20L12 16.2L6.1 20L7.9 13.2L2.5 8.8L9.4 8.3L12 1.8Z"
      fill="none"
      stroke={color}
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
    <circle cx="12" cy="12" r="2.2" fill={color} opacity="0.6" />
  </svg>
);

interface Props {
  state: LudoState;
  participants: RoomParticipant[];
  currentUserId: string;
  isSpectator: boolean;
  paused: boolean;
  maximized?: boolean;
  isOffline?: boolean;
  onRoll: () => void;
  onMovePawn: (pawnId: number) => void;
}

export const LudoBoard: React.FC<Props> = ({
  state,
  participants,
  currentUserId,
  isSpectator,
  paused,
  maximized = false,
  isOffline = false,
  onRoll,
  onMovePawn,
}) => {
  const [rollTrigger, setRollTrigger] = useState(0);
  const hopCountRef = useRef(0);
  const lastEventRef = useRef<string>(state.lastEvent);
  const lastRollSigRef = useRef<string>('');
  const lastAutoMoveSigRef = useRef<string>('');
  const localRollTsRef = useRef<number>(0);

  const [visualProgress, setVisualProgress] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    for (const uid of state.playerOrder) {
      for (const p of state.pawns[uid] || []) {
        init[`${uid}_${p.id}`] = p.progress;
      }
    }
    return init;
  });
  const [justSteppedKeys, setJustSteppedKeys] = useState<Record<string, boolean>>({});
  const [diceProfile, setDiceProfile] = useState<DeviceDiceProfile>(() =>
    typeof window !== 'undefined'
      ? getDeviceDiceProfile(window.innerWidth, window.innerHeight, maximized)
      : getDeviceDiceProfile(1024, 900, maximized)
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncProfile = () => {
      const next = getDeviceDiceProfile(window.innerWidth, window.innerHeight, maximized);
      setDiceProfile((prev) => (prev.key === next.key ? prev : next));
    };
    syncProfile();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onResize = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(syncProfile, 120);
    };
    window.addEventListener('resize', onResize);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('resize', onResize);
    };
  }, [maximized]);

  const currentTurnUserId = state.playerOrder[state.currentTurnIndex];
  const turnColor: LudoColor = state.colors[currentTurnUserId] || 'yellow';
  const myColor: LudoColor | undefined = state.colors[currentUserId];
  const rotSteps = getLudoRotationSteps(isOffline, isSpectator, myColor);
  const diceTheme = COLOR_STYLES[turnColor];
  const isMyTurn = !isSpectator && !paused && currentTurnUserId === currentUserId && !state.winnerUserId;
  const canRoll = isMyTurn && !state.hasRolled;
  const turnPlayer = participants.find((p) => p.userId === currentTurnUserId);
  const winner = participants.find((p) => p.userId === state.winnerUserId);

  // Reliably trigger 3D tumble + dice rattle sound for EVERY player/opponent/bot roll (including back-to-back identical values)
  useEffect(() => {
    if (state.diceValue === null || (!state.hasRolled && state.lastEventType !== 'roll')) {
      if (!state.hasRolled) {
        lastRollSigRef.current = '';
      }
      return;
    }

    const rollSig = `${currentTurnUserId}|${state.diceValue}|${state.consecutiveSixes}|${state.turnDeadline}|${state.lastEvent}`;
    if (rollSig === lastRollSigRef.current) return;
    lastRollSigRef.current = rollSig;

    const justRolledLocally = Date.now() - localRollTsRef.current < 1100;
    if (!justRolledLocally) {
      soundFx.dice();
      setRollTrigger((prev) => prev + 1);
    }
  }, [
    currentTurnUserId,
    state.diceValue,
    state.hasRolled,
    state.consecutiveSixes,
    state.turnDeadline,
    state.lastEvent,
    state.lastEventType,
  ]);

  // Trigger Ludo King sound effects on server non-roll events
  useEffect(() => {
    if (state.lastEvent === lastEventRef.current) return;
    lastEventRef.current = state.lastEvent;
    if (state.winnerUserId) {
      soundFx.win();
    } else if (state.lastEventType === 'deploy') {
      soundFx.ludoDeploy();
    } else if (state.lastEventType === 'capture') {
      soundFx.ludoCapture();
    } else if (state.lastEventType === 'home') {
      soundFx.ludoSafeHome();
    } else if (state.lastEventType === 'timeout') {
      soundFx.error();
    }
  }, [state.lastEvent, state.lastEventType, state.winnerUserId]);

  const isAnyPawnStepping =
    Object.values(justSteppedKeys).some(Boolean) ||
    state.playerOrder.some((uid) =>
      (state.pawns[uid] || []).some((p) => {
        const cur = visualProgress[`${uid}_${p.id}`];
        return cur === undefined || cur !== p.progress;
      })
    );

  // Step pawn movement strictly one box at a time with bouncy hop & ascending woodblock pop
  useEffect(() => {
    let needsStep = Object.values(justSteppedKeys).some(Boolean);
    let anyForwardPending = false;
    for (const uid of state.playerOrder) {
      for (const p of state.pawns[uid] || []) {
        const key = `${uid}_${p.id}`;
        const cur = visualProgress[key];
        if (cur === undefined || cur !== p.progress) {
          needsStep = true;
        }
        if (cur !== undefined && cur < p.progress) {
          anyForwardPending = true;
        }
      }
    }
    if (!needsStep) {
      hopCountRef.current = 0;
      return;
    }

    const tickMs = anyForwardPending && hopCountRef.current === 0 ? 30 : 165;

    const timer = setTimeout(() => {
      const next: Record<string, number> = { ...visualProgress };
      const nextJustStepped: Record<string, boolean> = {};
      let stepped = false;

      // Delay resetting captured pawns until attacking pawns finish hopping onto their tile
      for (const uid of state.playerOrder) {
        for (const p of state.pawns[uid] || []) {
          const key = `${uid}_${p.id}`;
          const cur = next[key];
          if (cur === undefined) {
            next[key] = p.progress;
          } else if (cur < p.progress) {
            next[key] = cur === -1 ? 0 : cur + 1;
            nextJustStepped[key] = true;
            stepped = true;
          } else if (p.progress === -1 && cur !== -1) {
            if (!anyForwardPending) {
              next[key] = -1;
            }
          } else if (cur > p.progress) {
            next[key] = p.progress;
          }
        }
      }

      if (stepped) {
        soundFx.ludoStep(hopCountRef.current);
        hopCountRef.current += 1;
      }
      setVisualProgress(next);
      setJustSteppedKeys(nextJustStepped);
    }, tickMs);

    return () => clearTimeout(timer);
  }, [state.playerOrder, state.pawns, visualProgress, justSteppedKeys]);

  const controllableOwnerId = getLudoControllableOwnerId(state, currentUserId);
  const movablePawnIds =
    isMyTurn && state.hasRolled && state.diceValue !== null
      ? getMovableLudoPawnIds(state, currentUserId, state.diceValue)
      : [];
  const autoMovablePawnId = isMyTurn ? getAutoMovableLudoPawnId(state, currentUserId) : null;
  const currentRollSig =
    state.hasRolled && state.diceValue !== null
      ? `${currentTurnUserId}|${state.diceValue}|${state.consecutiveSixes}|${state.turnDeadline}|${state.lastEvent}`
      : '';

  // Ludo King Auto-Play: automatically move tile-to-tile when only 1 pawn choice exists
  useEffect(() => {
    if (!state.hasRolled || state.diceValue === null) {
      lastAutoMoveSigRef.current = '';
      return;
    }
    if (!isMyTurn || autoMovablePawnId === null || isAnyPawnStepping) {
      return;
    }
    if (!currentRollSig || lastAutoMoveSigRef.current === currentRollSig) {
      return;
    }

    const elapsedSinceLocalRoll = Date.now() - localRollTsRef.current;
    const delayMs =
      elapsedSinceLocalRoll >= 0 && elapsedSinceLocalRoll < 1200
        ? Math.max(220, 680 - elapsedSinceLocalRoll)
        : 520;

    const timer = setTimeout(() => {
      if (lastAutoMoveSigRef.current === currentRollSig) return;
      lastAutoMoveSigRef.current = currentRollSig;
      onMovePawn(autoMovablePawnId);
    }, delayMs);

    return () => clearTimeout(timer);
  }, [
    isMyTurn,
    state.hasRolled,
    state.diceValue,
    autoMovablePawnId,
    isAnyPawnStepping,
    currentRollSig,
    onMovePawn,
  ]);

  const handleRoll = () => {
    if (!canRoll) return;
    soundFx.unlock();
    localRollTsRef.current = Date.now();
    soundFx.dice();
    setRollTrigger((prev) => prev + 1);
    onRoll();
  };

  const handlePawnClick = (pawnId: number) => {
    if (!movablePawnIds.includes(pawnId)) return;
    if (currentRollSig) {
      lastAutoMoveSigRef.current = currentRollSig;
    }
    onMovePawn(pawnId);
  };

  const getPawnPosition = (
    color: LudoColor,
    pawnId: number,
    progress: number
  ): [number, number] => {
    if (progress === -1) return YARD_COORDS[color][pawnId];
    if (progress === 56) return GOAL_COORDS[color];
    if (progress >= 51) return HOME_STRETCH_COORDS[color][progress - 51];
    const globalIdx = (START_OFFSET[color] + progress) % 52;
    return TRACK_COORDS[globalIdx];
  };

  const renderedPawns: {
    userId: string;
    color: LudoColor;
    pawnId: number;
    row: number;
    col: number;
    shownProgress: number;
    isYard: boolean;
    movable: boolean;
    stepping: boolean;
  }[] = [];

  for (const uid of state.playerOrder) {
    const color = state.colors[uid];
    const list = state.pawns[uid] || [];
    for (const p of list) {
      const key = `${uid}_${p.id}`;
      const shownProgress = visualProgress[key] !== undefined ? visualProgress[key] : p.progress;
      const [rawRow, rawCol] = getPawnPosition(color, p.id, shownProgress);
      const [row, col] = rotateLudoCoord(rawRow, rawCol, rotSteps);
      renderedPawns.push({
        userId: uid,
        color,
        pawnId: p.id,
        row,
        col,
        shownProgress,
        isYard: shownProgress === -1,
        movable: uid === controllableOwnerId && movablePawnIds.includes(p.id),
        stepping: shownProgress !== p.progress || Boolean(justSteppedKeys[key]),
      });
    }
  }

  const displayedFace = state.diceValue ?? 6;
  const boardMaxWidthClass = maximized
    ? 'max-w-[min(90vw,54dvh)] sm:max-w-[min(76vw,58dvh)]'
    : isOffline
    ? 'max-w-[min(90vw,460px)]'
    : 'max-w-[470px]';

  const isTeamMode = state.playMode === 'team' && Boolean(state.teams);
  const teamStats = isTeamMode
    ? (['A', 'B'] as const).map((tId) => {
        const members = state.playerOrder.filter((uid) => state.teams?.[uid] === tId);
        const homeCount = members.reduce(
          (sum, uid) => sum + (state.pawns[uid] || []).filter((p) => p.progress === 56).length,
          0
        );
        const score = members.reduce((sum, uid) => sum + (state.scores?.[uid] || 0), 0);
        return { teamId: tId, members, homeCount, score };
      })
    : null;

  const renderActiveDiceBlock = () => {
    const isYellowTurn = turnColor === 'yellow';
    const boxTextColor = isYellowTurn ? '#0F172A' : '#FFFFFF';
    const boxSubTextColor = isYellowTurn ? 'rgba(15, 23, 42, 0.8)' : 'rgba(255, 255, 255, 0.88)';
    return (
      <div
        key="dice-dock-fixed"
        className={`w-full ${diceProfile.dockWidthClass} mx-auto ${diceProfile.boxClass} flex flex-col items-center justify-center transition-all duration-300 shadow-lg`}
        style={{
          backgroundColor: diceTheme.fill,
          borderColor: diceTheme.border,
          color: boxTextColor,
        }}
      >
        <div className="text-center space-y-0.5 min-h-[34px] flex flex-col items-center justify-center w-full">
          <div
            className={`${diceProfile.eventClass} line-clamp-1 max-w-full`}
            style={{ color: boxSubTextColor }}
          >
            {state.winnerUserId
              ? state.winningTeam
                ? `Team ${state.winningTeam} won the Ludo match!`
                : `${winner?.username || 'Player'} won the Ludo match!`
              : state.lastEvent}
          </div>
          <div className={`${diceProfile.turnClass} flex items-center justify-center gap-2`}>
            <span
              className="w-2.5 h-2.5 rounded-full inline-block shrink-0 ring-2 ring-white/80"
              style={{ backgroundColor: diceTheme.light }}
            />
            <span>
              {turnPlayer?.username || 'Player'}’s Turn ({diceTheme.label})
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleRoll}
          disabled={!canRoll}
          aria-label={canRoll ? 'Click to roll 3D dice' : '3D dice display'}
          className={`group flex flex-col items-center gap-1.5 px-3 py-1 rounded-2xl transition-transform ${
            canRoll
              ? 'cursor-pointer hover:scale-105 active:scale-95 focus-visible:ring-2 focus-visible:ring-white'
              : 'cursor-default'
          }`}
        >
          <LudoDice3D value={displayedFace} rollTrigger={rollTrigger} size={diceProfile.diceSize} />
          <span
            className={`${diceProfile.pillClass} border transition-colors`}
            style={{
              backgroundColor: canRoll
                ? isYellowTurn
                  ? '#0F172A'
                  : 'rgba(255, 255, 255, 0.2)'
                : isYellowTurn
                ? 'rgba(15, 23, 42, 0.12)'
                : 'rgba(0, 0, 0, 0.22)',
              color: canRoll && isYellowTurn ? '#FFFFFF' : boxTextColor,
              borderColor: isYellowTurn ? 'rgba(15, 23, 42, 0.35)' : 'rgba(255, 255, 255, 0.45)',
            }}
          >
            {state.hasRolled
              ? isMyTurn
                ? autoMovablePawnId !== null
                  ? `Rolled ${state.diceValue} · Auto-moving...`
                  : `Rolled ${state.diceValue} · Pick a Pawn`
                : `Rolled ${state.diceValue} · ${turnPlayer?.username || 'Player'} moving...`
              : canRoll
              ? 'Click Dice to Roll'
              : `Waiting for ${turnPlayer?.username || 'Player'}`}
          </span>
        </button>
      </div>
    );
  };

  return (
    <div
      onPointerDown={() => soundFx.unlock()}
      className="flex flex-col items-center justify-center gap-3 py-1 w-full"
    >
      {/* Ludo King Team Play Status Strip */}
      <div
        className={`w-full ${boardMaxWidthClass} mx-auto flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#13244A] border border-slate-200 dark:border-white/10 text-xs`}
      >
        <div className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
          {isTeamMode ? (
            <>
              <Users className="w-3.5 h-3.5 text-amber-500" />
              <span>Team Up 2v2 · Red+Yellow vs Green+Blue</span>
            </>
          ) : (
            <>
              <Shield className="w-3.5 h-3.5 text-amber-500" />
              <span>Classic Solo Mode</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!isOffline && !isSpectator && myColor && (
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
              <span
                className="w-2.5 h-2.5 rounded-full inline-block"
                style={{ backgroundColor: COLOR_STYLES[myColor].fill }}
              />
              <span>Your Court: {COLOR_STYLES[myColor].label} (Bottom-Right)</span>
            </span>
          )}
          {!isTeamMode && state.playerOrder.length >= 3 && (
            <span className="font-mono font-bold text-amber-500">
              Finished: {(state.finishedOrder || []).length}/{Math.min(3, state.playerOrder.length)}
            </span>
          )}
          {teamStats && (
            <div className="font-mono font-bold text-amber-500">
              Team A {teamStats[0].homeCount}/8 · Team B {teamStats[1].homeCount}/8
            </div>
          )}
        </div>
      </div>

      {/* Classic Ludo King 15x15 Board — fixed centered position across all turns */}
      <div className={`w-full ${boardMaxWidthClass} mx-auto pt-2 pb-1 px-1.5`}>
        <div
          className="w-full aspect-square relative overflow-visible rounded-2xl border-[5px] border-[#D99B26] bg-[#FFFDF7] shadow-[0_18px_45px_rgba(0,0,0,0.45)] select-none"
        >
          {/* Clipped Board Grid + Corner Yards + Home Pinwheel */}
          <div className="relative w-full h-full rounded-[11px] overflow-hidden">
            <div className="grid grid-cols-15 grid-rows-15 w-full h-full">
          {Array.from({ length: 225 }, (_, i) => {
            const vr = Math.floor(i / 15);
            const vc = i % 15;
            const [r, c] = unrotateLudoCell(vr, vc, rotSteps);

            // Classic vibrant quadrants
            if (r < 6 && c < 6) return <div key={i} className="bg-[#E11D48]" />;
            if (r < 6 && c > 8) return <div key={i} className="bg-[#16A34A]" />;
            if (r > 8 && c > 8) return <div key={i} className="bg-[#EAB308]" />;
            if (r > 8 && c < 6) return <div key={i} className="bg-[#2563EB]" />;

            if (r >= 6 && r <= 8 && c >= 6 && c <= 8) {
              return <div key={i} className="bg-[#FFFDF7]" />;
            }

            let tileStyle: React.CSSProperties = { backgroundColor: '#FFFDF7' };
            let isColoredTile = false;
            let rawArrow: string | null = null;

            // Start squares + Home stretches
            if ((r === 7 && c >= 1 && c <= 5) || (r === 6 && c === 1)) {
              tileStyle = { backgroundColor: '#E11D48' };
              isColoredTile = true;
              if (r === 6 && c === 1) rawArrow = '→';
            } else if ((c === 7 && r >= 1 && r <= 5) || (r === 1 && c === 8)) {
              tileStyle = { backgroundColor: '#16A34A' };
              isColoredTile = true;
              if (r === 1 && c === 8) rawArrow = '↓';
            } else if ((r === 7 && c >= 9 && c <= 13) || (r === 8 && c === 13)) {
              tileStyle = { backgroundColor: '#EAB308' };
              isColoredTile = true;
              if (r === 8 && c === 13) rawArrow = '←';
            } else if ((c === 7 && r >= 9 && r <= 13) || (r === 13 && c === 6)) {
              tileStyle = { backgroundColor: '#2563EB' };
              isColoredTile = true;
              if (r === 13 && c === 6) rawArrow = '↑';
            }

            // Home entry indicator arrows on outer middle track tiles
            if (r === 7 && c === 0) rawArrow = '→';
            if (r === 0 && c === 7) rawArrow = '↓';
            if (r === 7 && c === 14) rawArrow = '←';
            if (r === 14 && c === 7) rawArrow = '↑';

            const arrowChar = rotateArrowChar(rawArrow, rotSteps);
            const trackIdx = TRACK_COORDS.findIndex(([tr, tc]) => tr === r && tc === c);
            const isSafe = trackIdx !== -1 && SAFE_TILES.has(trackIdx);

            return (
              <div
                key={i}
                style={tileStyle}
                className="border border-slate-300/90 flex items-center justify-center relative"
              >
                {arrowChar ? (
                  <span
                    className={`text-[10px] sm:text-xs font-extrabold leading-none ${
                      isColoredTile ? 'text-white' : 'text-slate-500'
                    }`}
                  >
                    {arrowChar}
                  </span>
                ) : isSafe ? (
                  <SafeStarSvg color={isColoredTile ? '#FFFFFF' : '#64748B'} />
                ) : null}
              </div>
            );
          })}
        </div>

        {/* Classic Ludo King White Inner Yards, Recessed Pads & 4-Triangle Goal Pinwheel */}
        <svg viewBox="0 0 15 15" className="absolute inset-0 w-full h-full pointer-events-none">
          <g transform={rotSteps === 0 ? undefined : `rotate(${rotSteps * 90} 7.5 7.5)`}>
            {/* Quadrant Outer Borders */}
            <rect x="0" y="0" width="6" height="6" fill="none" stroke="#9F1239" strokeWidth="0.08" />
            <rect x="9" y="0" width="6" height="6" fill="none" stroke="#14532D" strokeWidth="0.08" />
            <rect x="9" y="9" width="6" height="6" fill="none" stroke="#A16207" strokeWidth="0.08" />
            <rect x="0" y="9" width="6" height="6" fill="none" stroke="#1E3A8A" strokeWidth="0.08" />

            {/* White Inner Yard Boxes */}
            <rect x="0.85" y="0.85" width="4.3" height="4.3" rx="0.55" fill="#FFFFFF" stroke="#9F1239" strokeWidth="0.08" />
            <rect x="9.85" y="0.85" width="4.3" height="4.3" rx="0.55" fill="#FFFFFF" stroke="#14532D" strokeWidth="0.08" />
            <rect x="9.85" y="9.85" width="4.3" height="4.3" rx="0.55" fill="#FFFFFF" stroke="#A16207" strokeWidth="0.08" />
            <rect x="0.85" y="9.85" width="4.3" height="4.3" rx="0.55" fill="#FFFFFF" stroke="#1E3A8A" strokeWidth="0.08" />

            {/* Recessed Colored Yard Pawn Pads */}
            {(Object.keys(YARD_COORDS) as LudoColor[]).map((cKey) =>
              YARD_COORDS[cKey].map(([ry, cx], idx) => (
                <g key={`${cKey}_${idx}`}>
                  <circle
                    cx={cx + 0.5}
                    cy={ry + 0.5}
                    r="0.54"
                    fill={COLOR_STYLES[cKey].fill}
                    opacity="0.18"
                  />
                  <circle
                    cx={cx + 0.5}
                    cy={ry + 0.5}
                    r="0.46"
                    fill={COLOR_STYLES[cKey].fill}
                    stroke={COLOR_STYLES[cKey].dark}
                    strokeWidth="0.06"
                  />
                </g>
              ))
            )}

            {/* 4-Triangle Center Home Goal Pinwheel */}
            <polygon points="6,6 7.5,7.5 6,9" fill="#E11D48" stroke="#FFFFFF" strokeWidth="0.06" />
            <polygon points="6,6 9,6 7.5,7.5" fill="#16A34A" stroke="#FFFFFF" strokeWidth="0.06" />
            <polygon points="9,6 9,9 7.5,7.5" fill="#EAB308" stroke="#FFFFFF" strokeWidth="0.06" />
            <polygon points="6,9 9,9 7.5,7.5" fill="#2563EB" stroke="#FFFFFF" strokeWidth="0.06" />
            <circle cx="7.5" cy="7.5" r="0.52" fill="#FFFDF7" stroke="#D99B26" strokeWidth="0.08" />
          </g>
        </svg>

            {/* Center Crown Emblem */}
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none z-10 flex items-center justify-center">
              <Crown className="w-4 h-4 text-amber-500 fill-amber-400" />
            </div>
          </div>

          {/* Sculpted Ludo King Pawns Layer — strictly ABOVE board & gold border with zero edge clipping */}
          <div className="absolute inset-0 pointer-events-none z-30 overflow-visible">
            {renderedPawns.map((p) => {
              const sameCell = renderedPawns.filter(
                (o) => Math.abs(o.row - p.row) < 0.05 && Math.abs(o.col - p.col) < 0.05
              );
              const stackPos = sameCell.findIndex((o) => o.userId === p.userId && o.pawnId === p.pawnId);
              const offsetX = sameCell.length > 1 && !p.isYard ? ((stackPos % 2) - 0.5) * 1.45 : 0;
              const offsetY = sameCell.length > 1 && !p.isYard ? (Math.floor(stackPos / 2) - 0.5) * 1.25 : 0;
              const theme = COLOR_STYLES[p.color];
              const anchorRow = p.isYard ? p.row + 0.62 : p.row + 0.80;
              const hopAnimClass = p.stepping
                ? p.shownProgress % 2 === 0
                  ? 'ludo-box-hop-a'
                  : 'ludo-box-hop-b'
                : p.movable
                ? 'ludo-pawn-movable'
                : '';

              return (
                <button
                  key={`${p.userId}_${p.pawnId}`}
                  type="button"
                  disabled={!p.movable}
                  onClick={() => handlePawnClick(p.pawnId)}
                  style={{
                    top: `${(anchorRow / 15) * 100 + offsetY}%`,
                    left: `${((p.col + 0.5) / 15) * 100 + offsetX}%`,
                  }}
                  className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-[89%] ${
                    sameCell.length > 1 && !p.isYard ? 'w-[5.2%] h-[6.5%]' : 'w-[6.0%] h-[7.5%]'
                  } min-w-[20px] min-h-[25px] transition-[top,left] duration-150 ease-linear flex items-center justify-center ${
                    p.stepping ? 'z-40' : p.movable ? 'z-30 cursor-pointer' : 'z-20 cursor-default'
                  }`}
                  title={`${theme.label} Pawn ${p.pawnId + 1}`}
                >
                  <span className={`w-full h-full block ${hopAnimClass}`}>
                    <LudoKingPawnSvg color={p.color} movable={p.movable} uid={p.userId} pawnId={p.pawnId} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* FIXED STATIONARY 3D ROLLING DICE DOCK (never shifts board up/down across turns) */}
      {renderActiveDiceBlock()}

      {/* Player Home Progress, Team Tag & Score Row */}
      <div className={`w-full ${boardMaxWidthClass} mx-auto grid grid-cols-2 sm:grid-cols-4 gap-2`}>
        {state.playerOrder.map((uid) => {
          const p = participants.find((x) => x.userId === uid);
          const color = state.colors[uid];
          const homeCount = (state.pawns[uid] || []).filter((x) => x.progress === 56).length;
          const finishRank = (state.finishedOrder || []).indexOf(uid);
          const isFinished = !isTeamMode && (finishRank !== -1 || homeCount === 4);
          const active = uid === currentTurnUserId && !state.winnerUserId && !isFinished;
          const score = state.scores?.[uid] ?? 0;
          const teamId = isTeamMode ? state.teams?.[uid] : undefined;

          return (
            <div
              key={uid}
              className={`flex flex-col gap-1 px-2.5 py-2 rounded-xl border text-xs ${
                isFinished
                  ? 'border-emerald-400/50 bg-emerald-500/10'
                  : active
                  ? 'border-amber-400 bg-amber-500/10'
                  : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1A38]'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: COLOR_STYLES[color].fill }}
                  />
                  <span className="font-semibold truncate text-slate-900 dark:text-white">
                    {p?.username || 'Player'}
                  </span>
                </div>
                <span className="font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300 shrink-0">
                  {homeCount}/4
                </span>
              </div>
              <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                <span className="font-mono font-semibold text-amber-500">
                  {teamId ? `Team ${teamId} · ${score} pts` : `${score} pts`}
                </span>
                {isFinished ? (
                  <span className="font-mono font-bold text-emerald-400">
                    {finishRank >= 0 ? `#${finishRank + 1} Done` : 'Done'}
                  </span>
                ) : active ? (
                  <span className="font-semibold text-emerald-500">Turn</span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
