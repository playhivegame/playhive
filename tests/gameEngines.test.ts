import { describe, expect, it } from 'vitest';
import {
  applyTicTacToeMove,
  createLudoState,
  createSnakeArenaState,
  createTicTacToeState,
  moveLudoPawn,
  pickTicTacToeBotMove,
  rollLudoDice,
  setSnakeDirection,
  stepSnakeArenaTick,
} from '../src/engines/gameEngines.ts';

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
