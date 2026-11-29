import React from 'react';
import { Award, Flame, Shield, Star, Trophy } from 'lucide-react';
import type { PerformanceBadge, PlayerRankingSummary } from '../types/platform';

interface RankBadgeProps {
  ranking: PlayerRankingSummary;
  compact?: boolean;
  showScore?: boolean;
}

const BADGE_COLORS: Record<PerformanceBadge['tier'], { bg: string; border: string; text: string }> = {
  bronze: {
    bg: 'bg-amber-900/15 dark:bg-amber-900/30',
    border: 'border-amber-700/35',
    text: 'text-amber-700 dark:text-amber-300',
  },
  silver: {
    bg: 'bg-slate-200/70 dark:bg-slate-700/40',
    border: 'border-slate-400/40',
    text: 'text-slate-700 dark:text-slate-200',
  },
  gold: {
    bg: 'bg-amber-400/15',
    border: 'border-amber-400/45',
    text: 'text-amber-700 dark:text-amber-300',
  },
  emerald: {
    bg: 'bg-emerald-500/15',
    border: 'border-emerald-400/40',
    text: 'text-emerald-700 dark:text-emerald-300',
  },
  diamond: {
    bg: 'bg-indigo-500/15',
    border: 'border-indigo-400/45',
    text: 'text-indigo-700 dark:text-indigo-300',
  },
};

export const RankShieldSvg: React.FC<{
  primaryColor: string;
  accentColor: string;
  stars: number;
  size?: number;
}> = ({ primaryColor, accentColor, stars, size = 28 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 36 40"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="shrink-0 drop-shadow-sm"
    aria-hidden="true"
  >
    <path
      d="M18 2L32 7.5V19.5C32 28.4 25.9 35.1 18 38C10.1 35.1 4 28.4 4 19.5V7.5L18 2Z"
      fill={primaryColor}
      stroke={accentColor}
      strokeWidth="2.2"
    />
    <path
      d="M18 5.2L29 9.5V19.2C29 26.5 24 31.9 18 34.5C12 31.9 7 26.5 7 19.2V9.5L18 5.2Z"
      fill="rgba(255,255,255,0.14)"
    />
    <path
      d="M18 10L20.1 14.3L24.8 15L21.4 18.3L22.2 23L18 20.8L13.8 23L14.6 18.3L11.2 15L15.9 14.3L18 10Z"
      fill={accentColor}
    />
    <text
      x="18"
      y="30.5"
      textAnchor="middle"
      fill="#FFFFFF"
      fontSize="7"
      fontWeight="800"
      fontFamily="sans-serif"
    >
      {'★'.repeat(Math.min(5, Math.max(1, stars)))}
    </text>
  </svg>
);

export const RankBadge: React.FC<RankBadgeProps> = ({
  ranking,
  compact = false,
  showScore = true,
}) => {
  const { tier, primaryBadge, rankScore } = ranking;

  if (compact) {
    return (
      <div className="inline-flex items-center gap-2 min-w-0">
        <RankShieldSvg
          primaryColor={tier.primaryColor}
          accentColor={tier.accentColor}
          stars={tier.stars}
          size={24}
        />
        <div className="min-w-0 leading-tight">
          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
            {tier.title}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate flex items-center gap-1">
            <span>{primaryBadge.title}</span>
            {showScore && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono font-semibold text-amber-500 dark:text-amber-400">
                  {rankScore} pts
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-3 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#13244A] border border-slate-200 dark:border-white/10">
      <RankShieldSvg
        primaryColor={tier.primaryColor}
        accentColor={tier.accentColor}
        stars={tier.stars}
        size={34}
      />
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-extrabold text-slate-900 dark:text-white">
            {tier.title}
          </span>
          <span className="flex items-center text-amber-400" aria-label={`${tier.stars} stars`}>
            {Array.from({ length: tier.stars }, (_, i) => (
              <Star key={i} className="w-2.5 h-2.5 fill-amber-400" />
            ))}
          </span>
        </div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            {primaryBadge.title}
          </span>
          {showScore && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono font-bold text-amber-500 dark:text-amber-400">
                Rank Score {rankScore}
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export const PerformanceBadgeList: React.FC<{ badges: PerformanceBadge[] }> = ({ badges }) => (
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
    {badges.map((b) => {
      const style = BADGE_COLORS[b.tier];
      const Icon =
        b.tier === 'diamond'
          ? Trophy
          : b.tier === 'emerald'
          ? Flame
          : b.tier === 'gold'
          ? Award
          : Shield;
      return (
        <div
          key={b.id}
          className={`p-3 rounded-xl border ${style.bg} ${style.border} flex items-start gap-2.5`}
        >
          <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${style.text}`} />
          <div className="min-w-0">
            <div className={`text-xs font-bold ${style.text}`}>{b.title}</div>
            <div className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
              {b.description}
            </div>
          </div>
        </div>
      );
    })}
  </div>
);
