import React, { useEffect, useRef } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react';
import type { SnakeArenaState } from '../../types/platform';
import { soundFx } from '../../utils/sound';

interface Props {
  state: SnakeArenaState;
  currentUserId: string;
  isSpectator: boolean;
  paused: boolean;
  onDirection: (dir: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT') => void;
}

export const SnakeArenaCanvas: React.FC<Props> = ({
  state,
  currentUserId,
  isSpectator,
  paused,
  onDirection,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevScoreRef = useRef<number>(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const mySnake = state.snakes[currentUserId];

  // Play pickup sound when score increases
  useEffect(() => {
    if (mySnake && mySnake.score > prevScoreRef.current) {
      soundFx.pickup();
    }
    prevScoreRef.current = mySnake?.score || 0;
  }, [mySnake?.score]);

  // Desktop keyboard controls
  useEffect(() => {
    if (isSpectator || paused) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
      }
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') onDirection('UP');
      else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') onDirection('DOWN');
      else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') onDirection('LEFT');
      else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') onDirection('RIGHT');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSpectator, paused, onDirection]);

  // Render 2D Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cell = 24;
    const width = state.gridWidth * cell;
    const height = state.gridHeight * cell;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    // Background
    ctx.fillStyle = '#071127';
    ctx.fillRect(0, 0, width, height);

    // Subtle Grid Lines
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= state.gridWidth; x++) {
      ctx.beginPath();
      ctx.moveTo(x * cell, 0);
      ctx.lineTo(x * cell, height);
      ctx.stroke();
    }
    for (let y = 0; y <= state.gridHeight; y++) {
      ctx.beginPath();
      ctx.moveTo(0, y * cell);
      ctx.lineTo(width, y * cell);
      ctx.stroke();
    }

    // Draw Foods
    for (const f of state.foods) {
      const cx = f.x * cell + cell / 2;
      const cy = f.y * cell + cell / 2;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, f.kind === 'golden' ? 8 : 6, 0, Math.PI * 2);
      ctx.fillStyle = f.kind === 'golden' ? '#FBBF24' : '#34D399';
      ctx.shadowColor = f.kind === 'golden' ? '#F59E0B' : '#10B981';
      ctx.shadowBlur = 10;
      ctx.fill();
      ctx.restore();
    }

    // Draw Snakes
    for (const snake of Object.values(state.snakes)) {
      if (!snake.alive) continue;
      snake.body.forEach((seg, idx) => {
        const px = seg.x * cell + 2;
        const py = seg.y * cell + 2;
        const size = cell - 4;
        ctx.fillStyle = snake.color;
        ctx.globalAlpha = idx === 0 ? 1 : Math.max(0.45, 0.92 - idx * 0.025);
        ctx.beginPath();
        ctx.roundRect(px, py, size, size, idx === 0 ? 7 : 5);
        ctx.fill();

        // Eyes on head
        if (idx === 0) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#071127';
          ctx.beginPath();
          ctx.arc(px + size * 0.35, py + size * 0.35, 2.2, 0, Math.PI * 2);
          ctx.arc(px + size * 0.65, py + size * 0.35, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      });
      ctx.globalAlpha = 1;
    }
  }, [state]);

  const ranked = Object.values(state.snakes).sort((a, b) => b.score - a.score);

  return (
    <div className="w-full max-w-3xl mx-auto flex flex-col items-center gap-4 py-2">
      {/* Arena HUD */}
      <div className="w-full flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10">
        <div className="flex flex-wrap items-center gap-4">
          {ranked.map((s) => (
            <div key={s.userId} className="flex items-center gap-2 text-xs">
              <span className="w-3 h-3 rounded-sm" style={{ backgroundColor: s.color }} />
              <span className={`font-semibold ${!s.alive ? 'line-through opacity-50' : ''}`}>
                {s.username}
              </span>
              <span className="font-mono font-bold text-amber-400">{s.score}</span>
            </div>
          ))}
        </div>
        <div className="font-mono text-sm font-bold text-slate-900 dark:text-white">
          {state.timeLeftSec}s
        </div>
      </div>

      {/* 2D Canvas */}
      <div
        className="w-full max-w-3xl rounded-2xl overflow-hidden border-2 border-slate-300 dark:border-white/15 shadow-2xl touch-none"
        onTouchStart={(e) => {
          const t = e.touches[0];
          touchStartRef.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          if (!touchStartRef.current || isSpectator) return;
          const t = e.changedTouches[0];
          const dx = t.clientX - touchStartRef.current.x;
          const dy = t.clientY - touchStartRef.current.y;
          if (Math.abs(dx) < 16 && Math.abs(dy) < 16) return;
          if (Math.abs(dx) > Math.abs(dy)) {
            onDirection(dx > 0 ? 'RIGHT' : 'LEFT');
          } else {
            onDirection(dy > 0 ? 'DOWN' : 'UP');
          }
          touchStartRef.current = null;
        }}
      >
        <canvas ref={canvasRef} className="w-full h-auto block bg-[#071127]" />
      </div>

      {/* Mobile Touch D-Pad + Desktop Hint */}
      {!isSpectator && (
        <div className="flex flex-col sm:flex-row items-center justify-between w-full max-w-3xl gap-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Desktop: Arrow keys or WASD · Mobile: Swipe arena or use touch D-pad
          </p>
          <div className="grid grid-cols-3 gap-2 w-40">
            <div />
            <button
              type="button"
              onClick={() => onDirection('UP')}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-200 dark:bg-[#13244A] hover:bg-amber-500 hover:text-slate-950 flex items-center justify-center transition-colors"
              aria-label="Move Up"
            >
              <ArrowUp className="w-5 h-5" />
            </button>
            <div />
            <button
              type="button"
              onClick={() => onDirection('LEFT')}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-200 dark:bg-[#13244A] hover:bg-amber-500 hover:text-slate-950 flex items-center justify-center transition-colors"
              aria-label="Move Left"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => onDirection('DOWN')}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-200 dark:bg-[#13244A] hover:bg-amber-500 hover:text-slate-950 flex items-center justify-center transition-colors"
              aria-label="Move Down"
            >
              <ArrowDown className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => onDirection('RIGHT')}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-200 dark:bg-[#13244A] hover:bg-amber-500 hover:text-slate-950 flex items-center justify-center transition-colors"
              aria-label="Move Right"
            >
              <ArrowRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
