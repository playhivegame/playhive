import { describe, expect, it } from 'vitest';
import {
  applyTicTacToeMove,
  createLudoState,
  createSnakeArenaState,
  createTicTacToeState,
  getAutoMovableLudoPawnId,
  moveLudoPawn,
  pickTicTacToeBotMove,
  rollLudoDice,
  setSnakeDirection,
  stepSnakeArenaTick,
} from '../src/engines/gameEngines.ts';
import { getDeviceDiceProfile } from '../src/components/games/LudoBoard.tsx';

describe('Tic Tac Toe engine', () => {
  it('assigns symbols, rejects invalid turns, and detects row win', () => {
    const players = ['p1', 'p2'];
    let state = createTicTacToeState(players, 3);
    expect(state.symbols).toEqual({ p1: 'X', p2: 'O' });
    expect(state.turnUserId).toBe('p1');

    // Reject out-of-turn move
    const badTurn = applyTicTacToeMove(state, 'p2', 0, players);
    expect(badTurn.ok).toBe(false);

    // Play X: 0, O: 3, X: 1, O: 4, X: 2 (top row win)
    state = applyTicTacToeMove(state, 'p1', 0, players).state;
    state = applyTicTacToeMove(state, 'p2', 3, players).state;
    state = applyTicTacToeMove(state, 'p1', 1, players).state;
    state = applyTicTacToeMove(state, 'p2', 4, players).state;
    const winRes = applyTicTacToeMove(state, 'p1', 2, players);

    expect(winRes.ok).toBe(true);
    expect(winRes.finished).toBe(true);
    expect(winRes.state.winnerUserId).toBe('p1');
    expect(winRes.state.winningLine).toEqual([0, 1, 2]);
  });

  it('bot blocks immediate opponent winning move', () => {
    const players = ['human', 'bot'];
    let state = createTicTacToeState(players, 3);
    state = applyTicTacToeMove(state, 'human', 0, players).state;
    state = applyTicTacToeMove(state, 'bot', 4, players).state;
    state = applyTicTacToeMove(state, 'human', 1, players).state;

    const botMove = pickTicTacToeBotMove(state, 'bot');
    expect(botMove).toBe(2);
  });
});

describe('Ludo engine', () => {
  it('initializes pawns in yard and allows deployment only on rolling a 6', () => {
    const state = createLudoState(['u1', 'u2'], 'solo', undefined, 'classic');
    expect(state.pawns.u1).toHaveLength(4);
    expect(state.pawns.u1.every((p) => p.progress === -1)).toBe(true);

    // Roll dice until a 6 or confirm roll transition
    let current = state;
    const rolled = rollLudoDice(current, 'u1');
    expect(rolled.ok).toBe(true);
    current = rolled.state;
    expect(current.diceValue).toBeGreaterThanOrEqual(1);
    expect(current.diceValue).toBeLessThanOrEqual(6);

    if (current.diceValue === 6) {
      const moved = moveLudoPawn(current, 'u1', 0);
      expect(moved.ok).toBe(true);
      expect(moved.state.pawns.u1[0].progress).toBe(0);
    }
  });

  it('waits for minimum 3 players to finish in 4-player Classic Solo before ending match', () => {
    const state = createLudoState(['p1', 'p2', 'p3', 'p4'], 'solo', undefined, 'classic');

    // Position p1, p2, p3 each 1 step away from winning all 4 pawns; p4 further back
    state.pawns.p1 = [
      { id: 0, progress: 56 },
      { id: 1, progress: 56 },
      { id: 2, progress: 56 },
      { id: 3, progress: 55 },
    ];
    state.pawns.p2 = [
      { id: 0, progress: 56 },
      { id: 1, progress: 56 },
      { id: 2, progress: 56 },
      { id: 3, progress: 55 },
    ];
    state.pawns.p3 = [
      { id: 0, progress: 56 },
      { id: 1, progress: 56 },
      { id: 2, progress: 56 },
      { id: 3, progress: 55 },
    ];
    state.pawns.p4 = [
      { id: 0, progress: 10 },
      { id: 1, progress: -1 },
      { id: 2, progress: -1 },
      { id: 3, progress: -1 },
    ];

    // 1st player (p1) finishes all 4 pawns -> match MUST continue
    state.currentTurnIndex = 0;
    state.hasRolled = true;
    state.diceValue = 1;
    const res1 = moveLudoPawn(state, 'p1', 3);
    expect(res1.ok).toBe(true);
    expect(res1.finished).toBeFalsy();
    expect(res1.state.winnerUserId).toBeNull();
    expect(res1.state.finishedOrder).toEqual(['p1']);
    expect(res1.state.playerOrder[res1.state.currentTurnIndex]).toBe('p2');

    // 2nd player (p2) finishes all 4 pawns -> match MUST still continue
    const s2 = {
      ...res1.state,
      currentTurnIndex: 1,
      hasRolled: true,
      diceValue: 1,
    };
    const res2 = moveLudoPawn(s2, 'p2', 3);
    expect(res2.ok).toBe(true);
    expect(res2.finished).toBeFalsy();
    expect(res2.state.winnerUserId).toBeNull();
    expect(res2.state.finishedOrder).toEqual(['p1', 'p2']);
    expect(res2.state.playerOrder[res2.state.currentTurnIndex]).toBe('p3');

    // When p4 rolls no legal move, turn rotation MUST skip already-finished p1 and p2
    const sAfterP4 = {
      ...res2.state,
      currentTurnIndex: 3,
      hasRolled: true,
      diceValue: 2,
    };
    const resP4 = moveLudoPawn(sAfterP4, 'p4', 0);
    expect(resP4.ok).toBe(true);
    expect(resP4.state.playerOrder[resP4.state.currentTurnIndex]).toBe('p3');

    // 3rd player (p3) finishes all 4 pawns -> match NOW concludes with ranked order!
    const s3 = {
      ...resP4.state,
      currentTurnIndex: 2,
      hasRolled: true,
      diceValue: 1,
    };
    const res3 = moveLudoPawn(s3, 'p3', 3);
    expect(res3.ok).toBe(true);
    expect(res3.finished).toBe(true);
    expect(res3.state.winnerUserId).toBe('p1');
    expect(res3.state.finishedOrder).toEqual(['p1', 'p2', 'p3', 'p4']);
  });

  it('ends immediately on 1st finisher in 2-player Classic Solo', () => {
    const state = createLudoState(['p1', 'p2'], 'solo', undefined, 'classic');
    state.pawns.p1 = [
      { id: 0, progress: 56 },
      { id: 1, progress: 56 },
      { id: 2, progress: 56 },
      { id: 3, progress: 55 },
    ];
    state.currentTurnIndex = 0;
    state.hasRolled = true;
    state.diceValue = 1;
    const res = moveLudoPawn(state, 'p1', 3);
    expect(res.ok).toBe(true);
    expect(res.finished).toBe(true);
    expect(res.state.winnerUserId).toBe('p1');
    expect(res.state.finishedOrder).toEqual(['p1', 'p2']);
  });

  it('auto-selects the only movable pawn like Ludo King and defers when distinct choices exist', () => {
    const solo = createLudoState(['p1', 'p2'], 'solo', undefined, 'classic');
    solo.currentTurnIndex = 0;
    solo.hasRolled = true;

    // Case 1: Only 1 pawn out on board and dice < 6 -> auto-moves that pawn
    solo.pawns.p1 = [
      { id: 0, progress: -1 },
      { id: 1, progress: 12 },
      { id: 2, progress: -1 },
      { id: 3, progress: -1 },
    ];
    solo.diceValue = 4;
    expect(getAutoMovableLudoPawnId(solo, 'p1')).toBe(1);

    // Case 2: 1 pawn out and dice is 6 (can either deploy yard pawn or move active pawn) -> manual choice
    solo.diceValue = 6;
    expect(getAutoMovableLudoPawnId(solo, 'p1')).toBeNull();

    // Case 3: All 4 pawns in yard on a 6 -> manual choice among yard pawns
    solo.pawns.p1 = [
      { id: 0, progress: -1 },
      { id: 1, progress: -1 },
      { id: 2, progress: -1 },
      { id: 3, progress: -1 },
    ];
    solo.diceValue = 6;
    expect(getAutoMovableLudoPawnId(solo, 'p1')).toBeNull();

    // Case 4: 3 pawns at Home (56) and 1 pawn left in yard on a 6 -> only 1 pawn can move -> auto-moves
    solo.pawns.p1 = [
      { id: 0, progress: 56 },
      { id: 1, progress: 56 },
      { id: 2, progress: 18 },
      { id: 3, progress: 56 },
    ];
    solo.pawns.p1[2].progress = -1;
    solo.diceValue = 6;
    expect(getAutoMovableLudoPawnId(solo, 'p1')).toBe(2);

    // Case 5: Two pawns stacked on exact same board tile and others finished -> identical move -> auto-moves
    solo.pawns.p1 = [
      { id: 0, progress: 56 },
      { id: 1, progress: 22 },
      { id: 2, progress: 22 },
      { id: 3, progress: 56 },
    ];
    solo.diceValue = 3;
    expect(getAutoMovableLudoPawnId(solo, 'p1')).toBe(1);

    // Case 6: Two pawns on different board tiles -> manual choice
    solo.pawns.p1[2].progress = 25;
    solo.diceValue = 3;
    expect(getAutoMovableLudoPawnId(solo, 'p1')).toBeNull();

    // Case 7: Near goal, only 1 pawn doesn't overshoot 56 -> auto-moves
    solo.pawns.p1 = [
      { id: 0, progress: 56 },
      { id: 1, progress: 53 },
      { id: 2, progress: 55 },
      { id: 3, progress: -1 },
    ];
    solo.diceValue = 3;
    expect(getAutoMovableLudoPawnId(solo, 'p1')).toBe(1);

    // Case 8: Team 2v2 partner-assist auto-move when player's own 4 pawns are all at Home (56)
    const team = createLudoState(['p1', 'p2', 'p3', 'p4'], 'team', {
      p1: 'A',
      p3: 'A',
      p2: 'B',
      p4: 'B',
    });
    team.currentTurnIndex = 0; // p1
    team.hasRolled = true;
    team.diceValue = 5;
    team.pawns.p1 = [
      { id: 0, progress: 56 },
      { id: 1, progress: 56 },
      { id: 2, progress: 56 },
      { id: 3, progress: 56 },
    ];
    team.pawns.p3 = [
      { id: 0, progress: 56 },
      { id: 1, progress: 56 },
      { id: 2, progress: 56 },
      { id: 3, progress: 40 },
    ];
    expect(getAutoMovableLudoPawnId(team, 'p1')).toBe(3);
  });

  it('scales Ludo 3D dice and background box proportions by device viewport', () => {
    const smallMobile = getDeviceDiceProfile(360, 680, false);
    const mobile = getDeviceDiceProfile(430, 840, false);
    const tablet = getDeviceDiceProfile(768, 1024, false);
    const desktop = getDeviceDiceProfile(1180, 900, false);
    const wide = getDeviceDiceProfile(1440, 950, false);
    const mobileMax = getDeviceDiceProfile(430, 840, true);

    expect(smallMobile.diceSize).toBeLessThan(mobile.diceSize);
    expect(mobile.diceSize).toBeLessThan(tablet.diceSize);
    expect(tablet.diceSize).toBeLessThan(desktop.diceSize);
    expect(desktop.diceSize).toBeLessThan(wide.diceSize);
    expect(mobileMax.diceSize).toBeLessThanOrEqual(smallMobile.diceSize);
  });
});

describe('Snake Arena engine', () => {
  it('advances snake head on tick and updates direction safely without 180-degree reversal', () => {
    let state = createSnakeArenaState([
      { userId: 's1', username: 'Snake1' },
      { userId: 's2', username: 'Snake2' },
    ]);
    const startHead = { ...state.snakes.s1.body[0] };
    const startDir = state.snakes.s1.dir;

    // Attempt 180-degree reversal should be ignored
    const opposite =
      startDir === 'RIGHT'
        ? 'LEFT'
        : startDir === 'LEFT'
        ? 'RIGHT'
        : startDir === 'UP'
        ? 'DOWN'
        : 'UP';
    state = setSnakeDirection(state, 's1', opposite);
    expect(state.snakes.s1.nextDir).toBe(startDir);

    const tick = stepSnakeArenaTick(state);
    const nextHead = tick.state.snakes.s1.body[0];
    expect(nextHead.x !== startHead.x || nextHead.y !== startHead.y).toBe(true);
  });
});
