import type {
  PerformanceBadge,
  PlayerRankingSummary,
  RankTierInfo,
  UserProfile,
} from '../types/platform.ts';

export const RANK_TIERS: RankTierInfo[] = [
  {
    tierId: 'rookie',
    title: 'Bronze Rookie',
    minScore: 0,
    maxScore: 249,
    stars: 1,
    primaryColor: '#B45309',
    accentColor: '#F59E0B',
  },
  {
    tierId: 'challenger',
    title: 'Silver Challenger',
    minScore: 250,
    maxScore: 599,
    stars: 2,
    primaryColor: '#64748B',
    accentColor: '#CBD5E1',
  },
  {
    tierId: 'ace',
    title: 'Gold Ace',
    minScore: 600,
    maxScore: 1199,
    stars: 3,
    primaryColor: '#D97706',
    accentColor: '#FCD34D',
  },
  {
    tierId: 'master',
    title: 'Platinum Striker',
    minScore: 1200,
    maxScore: 2199,
    stars: 4,
    primaryColor: '#0284C7',
    accentColor: '#7DD3FC',
  },
  {
    tierId: 'grandmaster',
    title: 'Emerald Master',
    minScore: 2200,
    maxScore: 3499,
    stars: 4,
    primaryColor: '#059669',
    accentColor: '#6EE7B7',
  },
  {
    tierId: 'legend',
    title: 'Diamond Legend',
    minScore: 3500,
    maxScore: 999999,
    stars: 5,
    primaryColor: '#4F46E5',
    accentColor: '#C4B5FD',
  },
];

export const PERFORMANCE_BADGE_CATALOG: PerformanceBadge[] = [
  {
    id: 'rookie_star',
    title: 'Hive Initiate',
    description: 'Entered the Play Hive competitive arena',
    tier: 'bronze',
  },
  {
    id: 'first_victory',
    title: 'Match Winner',
    description: 'Secured at least 1 official victory',
    tier: 'silver',
  },
  {
    id: 'sharp_shooter',
    title: 'Sharp Tactician',
    description: 'Maintained 60%+ win rate across 3+ matches',
    tier: 'gold',
  },
  {
    id: 'hot_streak',
    title: 'Streak Master',
    description: 'Achieved a 3+ consecutive win streak',
    tier: 'emerald',
  },
  {
    id: 'grand_champion',
    title: 'Hive Grandmaster',
    description: 'Reached 10+ wins and 1,200+ ranking score',
    tier: 'diamond',
  },
];

export function computePlayerRanking(user: Pick<UserProfile, 'xp' | 'stats'>): PlayerRankingSummary {
  const { matchesPlayed, wins, bestStreak } = user.stats;
  const winRate = matchesPlayed > 0 ? Math.round((wins / matchesPlayed) * 100) : 0;

  // Miniclip-inspired performance rating combining XP, victories, win-rate bonus, and streak mastery
  const rankScore = Math.max(
    0,
    Math.round(user.xp * 0.6 + wins * 85 + bestStreak * 45 + (matchesPlayed >= 3 ? winRate * 2.5 : 0))
  );

  const tier =
    RANK_TIERS.find((t) => rankScore >= t.minScore && rankScore <= t.maxScore) ||
    RANK_TIERS[RANK_TIERS.length - 1];

  const earnedBadges: PerformanceBadge[] = [PERFORMANCE_BADGE_CATALOG[0]];
  if (wins >= 1) earnedBadges.push(PERFORMANCE_BADGE_CATALOG[1]);
  if (matchesPlayed >= 3 && winRate >= 60) earnedBadges.push(PERFORMANCE_BADGE_CATALOG[2]);
  if (bestStreak >= 3) earnedBadges.push(PERFORMANCE_BADGE_CATALOG[3]);
  if (wins >= 10 && rankScore >= 1200) earnedBadges.push(PERFORMANCE_BADGE_CATALOG[4]);

  const primaryBadge = earnedBadges[earnedBadges.length - 1];

  return {
    rankScore,
    winRate,
    tier,
    primaryBadge,
    earnedBadges,
  };
}
