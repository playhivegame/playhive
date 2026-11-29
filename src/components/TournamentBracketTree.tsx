import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crown,
  Eye,
  Play,
  Search,
  Swords,
  Trophy,
  Users,
} from 'lucide-react';
import type {
  Tournament,
  TournamentMatch,
  TournamentParticipant,
  TournamentRoundSummary,
} from '../types/platform';
import { AvatarBadge } from './AvatarBadge';

interface Props {
  tournament: Tournament;
  currentUserId?: string;
  isAdmin?: boolean;
  token?: string | null;
  privateCode?: string;
  onWatchLive?: (roomId: string, privateCode?: string) => void;
  onLaunchMatch?: (matchId: string) => void;
  onResolveWinner?: (matchId: string, winnerId: string) => void;
}

interface PodsQueryResult {
  round: number;
  page: number;
  limit: number;
  totalPods: number;
  totalPages: number;
  pods: TournamentMatch[];
  myPod: TournamentMatch | null;
  roundSummary: TournamentRoundSummary[];
  participantDirectory: Record<
    string,
    Pick<TournamentParticipant, 'userId' | 'username' | 'avatarId' | 'seed' | 'eliminated'>
  >;
}

function getRoundLabel(round: number, totalRounds: number): string {
  if (totalRounds <= 1) return 'Championship Final';
  if (round === totalRounds) return 'Final';
  if (round === totalRounds - 1) return 'Semifinals';
  if (round === totalRounds - 2) return 'Quarterfinals';
  return `Round ${round}`;
}

function getPodPlayers(match: TournamentMatch): string[] {
  if (Array.isArray(match.playerIds) && match.playerIds.length > 0) {
    return match.playerIds;
  }
  const out: string[] = [];
  if (match.playerAId) out.push(match.playerAId);
  if (match.playerBId && match.playerBId !== match.playerAId) out.push(match.playerBId);
  return out;
}

export const TournamentBracketTree: React.FC<Props> = ({
  tournament,
  currentUserId,
  isAdmin = false,
  token,
  privateCode,
  onWatchLive,
  onLaunchMatch,
  onResolveWinner,
}) => {
  const podSize = tournament.playersPerMatch || (tournament.gameId === 'ludo' ? 4 : 2);
  const participantMap = new Map<
    string,
    Pick<TournamentParticipant, 'userId' | 'username' | 'avatarId' | 'seed' | 'eliminated'>
  >();
  for (const p of tournament.participants) {
    participantMap.set(p.userId, p);
  }

  const approvedPlayers = tournament.participants.filter((p) => p.approvalStatus === 'approved');
  const approvedCount = tournament.approvedCount ?? approvedPlayers.length;
  const hasStartedMatches = tournament.matches.length > 0;
  const isLargeScale = Boolean(
    (tournament.roundSummary && tournament.roundSummary.some((r) => r.totalPods > 8)) ||
      tournament.matches.length > 16 ||
      approvedCount > 16 ||
      tournament.maxParticipants > 32
  );

  // Paginated large-scale bracket state (supports 1K–100K players smoothly)
  const [selectedRound, setSelectedRound] = useState<number>(tournament.currentRound || 1);
  const [podPage, setPodPage] = useState(1);
  const [podSearch, setPodSearch] = useState('');
  const [podsData, setPodsData] = useState<PodsQueryResult | null>(null);
  const [podsLoading, setPodsLoading] = useState(false);

  const loadPodsPage = useCallback(
    async (roundNum: number, pageNum: number, queryStr: string) => {
      if (!hasStartedMatches || !isLargeScale) return;
      setPodsLoading(true);
      try {
        const params = new URLSearchParams({
          round: String(roundNum),
          page: String(pageNum),
          limit: '12',
        });
        if (queryStr.trim()) params.set('search', queryStr.trim());
        if (privateCode) params.set('privateCode', privateCode);
        const res = await fetch(`/api/tournaments/${tournament.id}/pods?${params.toString()}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (res.ok) {
          const json: PodsQueryResult = await res.json();
          setPodsData(json);
        }
      } catch {
        // ignore transient network errors
      } finally {
        setPodsLoading(false);
      }
    },
    [hasStartedMatches, isLargeScale, tournament.id, privateCode, token]
  );

  useEffect(() => {
    if (isLargeScale && hasStartedMatches) {
      loadPodsPage(selectedRound, podPage, podSearch);
    }
  }, [
    isLargeScale,
    hasStartedMatches,
    selectedRound,
    podPage,
    podSearch,
    tournament.matches.length,
    tournament.currentRound,
    tournament.status,
    loadPodsPage,
  ]);

  // Merge directory entries returned from /pods endpoint
  if (podsData?.participantDirectory) {
    for (const [uid, entry] of Object.entries(podsData.participantDirectory)) {
      if (!participantMap.has(uid)) {
        participantMap.set(uid, entry);
      }
    }
  }

  const totalRounds =
    tournament.totalRounds ||
    Math.max(
      1,
      Math.ceil(
        Math.log(Math.max(podSize, approvedCount || tournament.maxParticipants || podSize)) /
          Math.log(Math.max(2, podSize))
      )
    );

  const champion = tournament.championId ? participantMap.get(tournament.championId) : null;

  const renderSlot = (
    match: TournamentMatch,
    playerId: string | null,
    seatLabel: string,
    isPreview: boolean,
    activePlayerCount: number
  ) => {
    const p = playerId ? participantMap.get(playerId) : undefined;
    const isWinner = Boolean(playerId && match.winnerId === playerId);
    const isEliminated = Boolean(match.winnerId && playerId && match.winnerId !== playerId);
    const isMe = Boolean(currentUserId && playerId === currentUserId);
    const isBye =
      !isPreview &&
      !playerId &&
      Boolean(match.winnerId) &&
      activePlayerCount === 1;

    return (
      <div
        key={`${match.id}_${seatLabel}_${playerId || 'empty'}`}
        className={`flex items-center justify-between gap-2 px-2.5 py-2 transition-colors ${
          isWinner
            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold'
            : isEliminated
            ? 'opacity-50 text-slate-500 dark:text-slate-400'
            : isMe
            ? 'bg-amber-500/10 text-amber-600 dark:text-amber-300 font-semibold'
            : 'text-slate-800 dark:text-slate-100'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {p ? (
            <AvatarBadge avatarId={p.avatarId} username={p.username} size="sm" />
          ) : (
            <div className="w-7 h-7 rounded-full border border-dashed border-slate-300 dark:border-white/20 flex items-center justify-center text-[10px] font-mono text-slate-400 shrink-0">
              {isBye ? '—' : seatLabel}
            </div>
          )}
          <div className="min-w-0">
            <div className="text-xs truncate">
              {p ? p.username : playerId ? playerId : isBye ? 'BYE' : 'Open Seed'}
            </div>
            {p && (
              <div className="text-[10px] font-mono text-slate-400">
                Seed #{p.seed}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isWinner && (
            <span className="text-[10px] font-mono font-bold uppercase text-emerald-500 dark:text-emerald-400">
              WIN
            </span>
          )}
          {isAdmin &&
            !isPreview &&
            match.status === 'active' &&
            playerId &&
            activePlayerCount >= 2 &&
            onResolveWinner && (
              <button
                type="button"
                onClick={() => onResolveWinner(match.id, playerId)}
                className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-600 dark:text-emerald-300 text-[10px] font-bold cursor-pointer"
                title={`Advance ${p?.username || playerId}`}
              >
                Win
              </button>
            )}
        </div>
      </div>
    );
  };

  const renderPodCard = (m: TournamentMatch, fallbackIdx: number, isPreview: boolean) => {
    const podPlayerIds = getPodPlayers(m);
    const slotCount = Math.max(podSize, podPlayerIds.length, 2);
    const slots = Array.from({ length: slotCount }, (_, i) => podPlayerIds[i] || null);
    const activePlayerCount = podPlayerIds.length;
    const isLiveMatch =
      !isPreview &&
      m.status === 'active' &&
      Boolean(m.roomId || (tournament.activeRoomId && activePlayerCount >= 2));
    const watchTargetRoomId = m.roomId || tournament.activeRoomId;
    const podNumber = m.podIndex || fallbackIdx + 1;

    return (
      <div
        key={m.id}
        className={`w-full rounded-xl bg-white dark:bg-[#0F1F44] border overflow-hidden shadow-sm ${
          isLiveMatch
            ? 'border-amber-400/70 ring-1 ring-amber-400/30'
            : m.status === 'completed'
            ? 'border-emerald-500/30'
            : 'border-slate-200 dark:border-white/10'
        }`}
      >
        <div className="px-2.5 py-1 bg-slate-100/80 dark:bg-[#152957] border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 text-[10px]">
          <span className="font-mono font-semibold text-slate-500 dark:text-slate-300">
            {podSize >= 4 ? `Pod #${podNumber}` : `M${podNumber}`} · {podSize}P → 1 Winner
          </span>
          <div className="flex items-center gap-1.5">
            {isLiveMatch && (
              <span className="font-bold text-amber-500 dark:text-amber-400">LIVE</span>
            )}
            {!isPreview &&
              m.status === 'active' &&
              activePlayerCount >= 2 &&
              watchTargetRoomId &&
              onWatchLive && (
                <button
                  type="button"
                  onClick={() => onWatchLive(watchTargetRoomId, tournament.privateCode)}
                  className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-500 dark:text-sky-300 font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                >
                  <Eye className="w-2.5 h-2.5" /> Watch
                </button>
              )}
            {isAdmin &&
              !isPreview &&
              m.status === 'active' &&
              activePlayerCount >= 2 &&
              !m.roomId &&
              onLaunchMatch && (
                <button
                  type="button"
                  onClick={() => onLaunchMatch(m.id)}
                  className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-bold inline-flex items-center gap-0.5 cursor-pointer"
                >
                  <Play className="w-2.5 h-2.5" /> Start
                </button>
              )}
          </div>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-white/10">
          {slots.map((pid, idx) =>
            renderSlot(m, pid, `P${idx + 1}`, isPreview, activePlayerCount)
          )}
        </div>
      </div>
    );
  };

  // Large-Scale Bracket View (1K–100K players with Round Navigator + Paginated Pod Grid)
  if (isLargeScale && hasStartedMatches) {
    const summary = podsData?.roundSummary || tournament.roundSummary || [];
    const activePods = podsData?.pods || [];
    const myPod = podsData?.myPod || null;

    return (
      <div className="rounded-2xl bg-slate-50 dark:bg-[#081229] border border-slate-200 dark:border-white/10 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-white">
            <Swords className="w-4 h-4 text-amber-400" />
            <span>
              {tournament.gameTitle} Mass-Scale Bracket Tree ({podSize}P Pods · 1 Winner Advances)
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-300">
            <Users className="w-3.5 h-3.5 text-amber-400" />
            {approvedCount.toLocaleString()} Seeded · {totalRounds} Rounds
          </span>
        </div>

        {/* Round Selector Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          {summary.map((rs) => (
            <button
              key={rs.round}
              type="button"
              onClick={() => {
                setSelectedRound(rs.round);
                setPodPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                selectedRound === rs.round
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'bg-white dark:bg-[#0F1F44] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/10 hover:border-amber-400/50'
              }`}
            >
              {getRoundLabel(rs.round, totalRounds)} ({rs.totalPods.toLocaleString()} pods · {rs.completedPods.toLocaleString()} done)
            </button>
          ))}
        </div>

        {/* Caller's Assigned Pod Highlight */}
        {myPod && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-400/35 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-amber-500 dark:text-amber-300">
              <span>
                Your Active Pod — {getRoundLabel(myPod.round, totalRounds)} · Pod #{myPod.podIndex || 1}
              </span>
              {myPod.roomId && onWatchLive && (
                <button
                  type="button"
                  onClick={() => onWatchLive(myPod.roomId!, tournament.privateCode)}
                  className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 text-[11px] font-bold cursor-pointer"
                >
                  Open Match Room
                </button>
              )}
            </div>
            <div className="max-w-sm">{renderPodCard(myPod, 0, false)}</div>
          </div>
        )}

        {/* Search & Pagination Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={podSearch}
              onChange={(e) => {
                setPodSearch(e.target.value);
                setPodPage(1);
              }}
              placeholder="Search player or pod #"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white dark:bg-[#0F1F44] border border-slate-200 dark:border-white/10 text-xs"
            />
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
              Page {podsData?.page || 1} / {podsData?.totalPages || 1} ({(podsData?.totalPods || 0).toLocaleString()} pods)
            </span>
            <button
              type="button"
              disabled={(podsData?.page || 1) <= 1}
              onClick={() => setPodPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg bg-white dark:bg-[#0F1F44] border border-slate-200 dark:border-white/10 disabled:opacity-40 cursor-pointer"
              aria-label="Previous pods page"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={(podsData?.page || 1) >= (podsData?.totalPages || 1)}
              onClick={() => setPodPage((p) => p + 1)}
              className="p-1.5 rounded-lg bg-white dark:bg-[#0F1F44] border border-slate-200 dark:border-white/10 disabled:opacity-40 cursor-pointer"
              aria-label="Next pods page"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {podsLoading && activePods.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Loading round pods...
          </div>
        ) : activePods.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No matching pods in this round.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {activePods.map((m, idx) => renderPodCard(m, idx, false))}
          </div>
        )}

        {champion && (
          <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/50 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-400">
              <Crown className="w-4 h-4" />
              Tournament Champion: {champion.username}
            </div>
            <span className="text-[11px] font-mono text-amber-300">
              +{tournament.prizeCoins} Coins · +{tournament.prizeXp} XP
            </span>
          </div>
        )}
      </div>
    );
  }

  // Classic Visual Horizontal Knockout Bracket Tree (Supports 2P & 4P Ludo Pods cleanly)
  const rounds: { round: number; matches: TournamentMatch[] }[] = [];
  let visualTotalRounds = totalRounds;

  if (hasStartedMatches) {
    const maxActualRound = Math.max(...tournament.matches.map((m) => m.round), 1);
    const roundOneCount = tournament.matches.filter((m) => m.round === 1).length || 1;
    visualTotalRounds = Math.max(
      maxActualRound,
      1 + Math.ceil(Math.log(Math.max(1, roundOneCount)) / Math.log(Math.max(2, podSize)))
    );
    for (let r = 1; r <= visualTotalRounds; r++) {
      const existing = tournament.matches.filter((m) => m.round === r);
      if (existing.length > 0) {
        rounds.push({ round: r, matches: existing });
      } else {
        const prevCount = rounds[r - 2]?.matches.length || podSize;
        const placeholderCount = Math.max(1, Math.ceil(prevCount / podSize));
        rounds.push({
          round: r,
          matches: Array.from({ length: placeholderCount }, (_, idx) => ({
            id: `placeholder_r${r}_${idx}`,
            round: r,
            podIndex: idx + 1,
            playerAId: null,
            playerBId: null,
            playerIds: [],
            winnerId: null,
            status: 'pending',
          })),
        });
      }
    }
  } else {
    const previewSlots = Math.min(
      16,
      Math.max(podSize * 2, Math.pow(podSize, Math.min(2, Math.ceil(Math.log(Math.max(podSize, approvedPlayers.length || podSize)) / Math.log(podSize)))))
    );
    const cappedSlots = Math.min(previewSlots, 16);
    visualTotalRounds = Math.max(
      1,
      Math.ceil(Math.log(Math.max(podSize, cappedSlots)) / Math.log(Math.max(2, podSize)))
    );
    const r1Matches: TournamentMatch[] = [];
    for (let i = 0; i < cappedSlots; i += podSize) {
      const slice = approvedPlayers.slice(i, i + podSize).map((p) => p.userId);
      r1Matches.push({
        id: `preview_r1_${i}`,
        round: 1,
        podIndex: r1Matches.length + 1,
        playerAId: slice[0] || null,
        playerBId: slice[1] || null,
        playerIds: slice,
        winnerId: null,
        status: 'pending',
      });
    }
    rounds.push({ round: 1, matches: r1Matches });
    for (let r = 2; r <= visualTotalRounds; r++) {
      const count = Math.max(1, Math.ceil(rounds[r - 2].matches.length / podSize));
      rounds.push({
        round: r,
        matches: Array.from({ length: count }, (_, idx) => ({
          id: `preview_r${r}_${idx}`,
          round: r,
          podIndex: idx + 1,
          playerAId: null,
          playerBId: null,
          playerIds: [],
          winnerId: null,
          status: 'pending',
        })),
      });
    }
  }

  return (
    <div className="rounded-2xl bg-slate-50 dark:bg-[#081229] border border-slate-200 dark:border-white/10 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-white">
          <Swords className="w-4 h-4 text-amber-400" />
          <span>
            {tournament.gameTitle} Bracket Tree ({podSize} Players/Pod · 1 Winner)
          </span>
          {!hasStartedMatches && (
            <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
              (Preview · {approvedCount.toLocaleString()}/{tournament.maxParticipants.toLocaleString()} seeded)
            </span>
          )}
        </div>
        {tournament.activeRoomId && onWatchLive && (
          <button
            type="button"
            onClick={() => onWatchLive(tournament.activeRoomId!, tournament.privateCode)}
            className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-sky-500 dark:text-sky-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            Watch Active Match
          </button>
        )}
      </div>

      <div className="overflow-x-auto pb-2">
        <div className="inline-flex items-stretch gap-5 min-w-full">
          {rounds.map((col, colIdx) => {
            const isLastRoundCol = colIdx === rounds.length - 1;
            const roundLabel = getRoundLabel(col.round, visualTotalRounds);

            return (
              <div key={col.round} className="flex flex-col min-w-[230px]">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 pb-2 mb-2 border-b border-slate-200 dark:border-white/10 text-center">
                  {roundLabel}
                </div>

                <div className="flex-1 flex flex-col justify-around gap-4 py-1">
                  {col.matches.map((m, mIdx) => {
                    const isPreview = m.id.startsWith('preview_') || m.id.startsWith('placeholder_');
                    const pairBottom = mIdx % 2 === 1;

                    return (
                      <div key={m.id} className="relative flex items-center">
                        {renderPodCard(m, mIdx, isPreview)}

                        {!isLastRoundCol && (
                          <div
                            aria-hidden="true"
                            className="hidden sm:block w-5 shrink-0 relative self-stretch"
                          >
                            <div className="absolute left-0 right-0 top-1/2 h-[2px] bg-slate-300 dark:bg-white/20" />
                            <div
                              className={`absolute right-0 w-[2px] bg-slate-300 dark:bg-white/20 ${
                                pairBottom ? 'top-0 bottom-1/2' : 'top-1/2 bottom-0'
                              }`}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div className="flex flex-col min-w-[175px]">
            <div className="text-[11px] font-bold uppercase tracking-wider text-amber-500 pb-2 mb-2 border-b border-amber-400/30 text-center">
              Champion
            </div>
            <div className="flex-1 flex items-center justify-center py-2">
              <div
                className={`w-full rounded-xl p-3.5 border text-center space-y-2 ${
                  champion
                    ? 'bg-amber-500/15 border-amber-400/50'
                    : 'bg-white dark:bg-[#0F1F44] border-dashed border-slate-300 dark:border-white/15'
                }`}
              >
                <div className="w-9 h-9 mx-auto rounded-full bg-amber-500/20 flex items-center justify-center text-amber-400">
                  {champion ? <Crown className="w-5 h-5" /> : <Trophy className="w-5 h-5 opacity-60" />}
                </div>
                {champion ? (
                  <>
                    <div className="text-xs font-display font-bold text-slate-900 dark:text-white truncate">
                      {champion.username}
                    </div>
                    <div className="text-[10px] font-mono text-amber-500 dark:text-amber-300">
                      +{tournament.prizeCoins} Coins · +{tournament.prizeXp} XP
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Awaiting Winner
                    </div>
                    <div className="text-[10px] font-mono text-amber-500">
                      {tournament.prizeCoins} Coins Pool
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
