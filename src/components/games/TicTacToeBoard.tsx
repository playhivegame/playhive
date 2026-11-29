import React from 'react';
import type { RoomParticipant, TicTacToeState } from '../../types/platform';
import { soundFx } from '../../utils/sound';

interface Props {
  state: TicTacToeState;
  participants: RoomParticipant[];
  currentUserId: string;
  isSpectator: boolean;
  paused: boolean;
  onMove: (cellIndex: number) => void;
}

export const TicTacToeBoard: React.FC<Props> = ({
  state,
  participants,
  currentUserId,
  isSpectator,
  paused,
  onMove,
}) => {
  const mySymbol = state.symbols[currentUserId];
  const isMyTurn = !isSpectator && !paused && state.turnUserId === currentUserId && !state.winnerUserId && !state.isDraw;
  const turnPlayer = participants.find((p) => p.userId === state.turnUserId);
  const winner = participants.find((p) => p.userId === state.winnerUserId);

  const handleCellClick = (idx: number) => {
    if (!isMyTurn || state.board[idx] !== null) return;
    soundFx.move();
    onMove(idx);
  };

  return (
    <div className="w-full flex flex-col items-center justify-center py-4 px-2">
      {/* Turn / Outcome Banner (fixed min-height so board stays stationary) */}
      <div className="mb-5 min-h-[44px] flex flex-wrap items-center justify-center gap-4 text-sm">
        {state.winnerUserId ? (
          <div className="px-4 py-2 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-300 font-semibold">
            {winner?.username || 'Player'} wins the match!
          </div>
        ) : state.isDraw ? (
          <div className="px-4 py-2 rounded-xl bg-slate-700/60 border border-white/10 text-slate-200 font-semibold">
            Match ended in a Draw
          </div>
        ) : (
          <div className="flex items-center gap-3 px-4 py-2 rounded-xl bg-slate-100 dark:bg-[#0B1733] border border-slate-200 dark:border-white/10">
            <span className="text-slate-500 dark:text-slate-400">Turn:</span>
            <span className="font-semibold text-slate-900 dark:text-white">
              {turnPlayer?.username || 'Player'} ({state.symbols[state.turnUserId]})
            </span>
            {isMyTurn && (
              <span className="text-xs font-semibold text-amber-500">Your Move</span>
            )}
          </div>
        )}
      </div>

      {/* Player Symbol Legend */}
      <div className="mb-5 grid grid-cols-2 gap-3 w-full max-w-sm">
        {participants.slice(0, 2).map((p) => {
          const sym = state.symbols[p.userId] || '?';
          const active = state.turnUserId === p.userId && !state.winnerUserId && !state.isDraw;
          return (
            <div
              key={p.userId}
              className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border transition-colors ${
                active
                  ? 'border-amber-400 bg-amber-500/10'
                  : 'border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1A38]'
              }`}
            >
              <span className="text-xs font-semibold truncate text-slate-800 dark:text-slate-200">
                {p.username}
              </span>
              <span
                className={`font-display font-extrabold text-base ${
                  sym === 'X' ? 'text-amber-400' : 'text-sky-400'
                }`}
              >
                {sym}
              </span>
            </div>
          );
        })}
      </div>

      {/* Grid Board */}
      <div
        className={`grid gap-3 p-4 rounded-2xl bg-slate-200/80 dark:bg-[#09142E] border border-slate-300 dark:border-white/10 shadow-xl ${
          state.boardSize === 4 ? 'grid-cols-4' : 'grid-cols-3'
        }`}
      >
        {state.board.map((cell, idx) => {
          const isWinningCell = state.winningLine?.includes(idx);
          const canClick = isMyTurn && cell === null;
          return (
            <button
              key={idx}
              type="button"
              disabled={!canClick}
              onClick={() => handleCellClick(idx)}
              className={`w-20 h-20 sm:w-24 sm:h-24 rounded-xl flex items-center justify-center font-display font-extrabold text-4xl sm:text-5xl transition-all duration-150 ${
                isWinningCell
                  ? 'bg-amber-500/25 border-2 border-amber-400 scale-[1.03]'
                  : cell !== null
                  ? 'bg-white dark:bg-[#112247] border border-slate-300 dark:border-white/15'
                  : canClick
                  ? 'bg-white dark:bg-[#101F42] border border-slate-300 dark:border-white/10 hover:border-amber-400/70 hover:bg-amber-500/5 cursor-pointer active:scale-95'
                  : 'bg-white/70 dark:bg-[#0D1A38] border border-slate-200 dark:border-white/5 opacity-80 cursor-default'
              }`}
              aria-label={`Cell ${idx + 1}${cell ? `, ${cell}` : ''}`}
            >
              {cell === 'X' && <span className="text-amber-400 drop-shadow">X</span>}
              {cell === 'O' && <span className="text-sky-400 drop-shadow">O</span>}
              {cell === null && canClick && mySymbol && (
                <span className="opacity-0 hover:opacity-25 text-slate-400 text-3xl transition-opacity">
                  {mySymbol}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
