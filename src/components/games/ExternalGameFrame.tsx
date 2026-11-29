import React, { useEffect, useState } from 'react';
import { ExternalLink, ShieldCheck } from 'lucide-react';
import type { GameDefinition, GameRoom } from '../../types/platform';

interface Props {
  game: GameDefinition;
  room: GameRoom;
  currentUserId: string;
  currentUsername: string;
}

export const ExternalGameFrame: React.FC<Props> = ({
  game,
  room,
  currentUserId,
  currentUsername,
}) => {
  const [sdkEvents, setSdkEvents] = useState<string[]>([]);
  const launchUrl = game.externalConfig?.launchUrl || '';
  const allowedOrigin = game.externalConfig?.allowedOrigin || '';

  // Safely construct external launch URL with room & player context query params
  let safeSrc = '';
  try {
    const parsed = new URL(launchUrl);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      parsed.searchParams.set('playhive_room', room.id);
      parsed.searchParams.set('playhive_code', room.code);
      parsed.searchParams.set('playhive_user', currentUserId);
      parsed.searchParams.set('playhive_name', currentUsername);
      safeSrc = parsed.toString();
    }
  } catch {
    safeSrc = '';
  }

  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      if (allowedOrigin && ev.origin !== allowedOrigin) return;
      if (ev.data && typeof ev.data === 'object' && ev.data.type === 'PLAY_HIVE_SCORE_SUBMIT') {
        setSdkEvents((prev) => [`Received score update from ${game.title}`, ...prev.slice(0, 4)]);
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [allowedOrigin, game.title]);

  if (!safeSrc) {
    return (
      <div className="p-8 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-center">
        <p className="text-sm font-semibold text-rose-300">
          External launch URL is invalid. Update it in Admin → External Connector.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-[#0D1A38] border border-slate-200 dark:border-white/10 text-xs">
        <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span>External Game Bridge Active · Origin: {allowedOrigin}</span>
        </div>
        <a
          href={safeSrc}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-amber-400 hover:underline font-medium"
        >
          Pop Out <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      <iframe
        src={safeSrc}
        title={game.title}
        sandbox="allow-scripts allow-same-origin allow-forms"
        className="w-full h-[500px] rounded-2xl border border-slate-300 dark:border-white/15 bg-black"
      />

      {sdkEvents.length > 0 && (
        <div className="text-xs text-slate-400 space-y-1">
          {sdkEvents.map((e, i) => (
            <div key={i}>{e}</div>
          ))}
        </div>
      )}
    </div>
  );
};
