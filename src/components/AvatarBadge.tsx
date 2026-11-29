import React from 'react';

const FRAME_CLASSES: Record<string, string> = {
  frame_honeycomb: 'ring-2 ring-amber-400',
  frame_cobalt: 'ring-2 ring-sky-400',
  frame_royal_hive: 'ring-2 ring-amber-300 shadow-md shadow-amber-400/30',
  frame_emerald: 'ring-2 ring-emerald-400',
};

const AVATAR_CONFIG: Record<string, { bg: string; label: string; accent: string }> = {
  bee_ace: { bg: '#1E3A8A', label: 'A', accent: '#F59E0B' },
  bee_rookie: { bg: '#0F766E', label: 'R', accent: '#FDE047' },
  bee_queen: { bg: '#7E22CE', label: 'Q', accent: '#FBBF24' },
  bee_cyber: { bg: '#0F172A', label: 'C', accent: '#38BDF8' },
  bee_bot: { bg: '#334155', label: 'AI', accent: '#F59E0B' },
};

export const AVATAR_OPTIONS = Object.keys(AVATAR_CONFIG);

export const AvatarBadge: React.FC<{
  avatarId: string;
  frameId?: string;
  username?: string;
  size?: 'sm' | 'md' | 'lg';
}> = ({ avatarId, frameId = 'frame_honeycomb', username = 'P', size = 'md' }) => {
  const cfg = AVATAR_CONFIG[avatarId] || AVATAR_CONFIG.bee_ace;
  const frame = FRAME_CLASSES[frameId] || FRAME_CLASSES.frame_honeycomb;
  const dims =
    size === 'lg' ? 'w-14 h-14 text-lg' : size === 'sm' ? 'w-8 h-8 text-xs' : 'w-10 h-10 text-sm';

  return (
    <div
      className={`${dims} ${frame} rounded-xl flex items-center justify-center font-display font-bold shrink-0 select-none relative overflow-hidden`}
      style={{ backgroundColor: cfg.bg, color: cfg.accent }}
      title={username}
    >
      <svg viewBox="0 0 40 40" className="w-full h-full">
        <polygon points="20,2 36,11 36,29 20,38 4,29 4,11" fill={cfg.bg} stroke={cfg.accent} strokeWidth="2" />
        <text
          x="20"
          y="25"
          textAnchor="middle"
          fill={cfg.accent}
          fontSize="14"
          fontWeight="700"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          {avatarId === 'bee_bot' ? 'BOT' : username.slice(0, 1).toUpperCase()}
        </text>
      </svg>
    </div>
  );
};
