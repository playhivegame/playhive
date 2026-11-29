import { afterEach, describe, expect, it } from 'vitest';
import {
  createSnakeArenaState,
  createTicTacToeState,
  pickTicTacToeBotMove,
  setSnakeDirection,
  stepSnakeArenaTick,
} from '../src/engines/gameEngines.ts';
import { applyOfflineMatchOutcome } from '../src/utils/offlineStorage.ts';
import { store } from '../server/store.ts';
import type { AdminTeamMember, UserProfile } from '../src/types/platform.ts';

function makeTestUser(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    id: 'usr_team_test_1',
    username: 'TeamTester',
    email: 'teamtester@example.com',
    phone: '+1 (555) 123-4567',
    isGuest: false,
    role: 'player',
    status: 'active',
    avatarId: 'bee_ace',
    bio: 'Test user',
    platform: 'web',
    xp: 0,
    level: 1,
    coins: 100,
    subscription: 'free',
    cosmeticsOwned: ['frame_honeycomb'],
    equippedFrame: 'frame_honeycomb',
    stats: { matchesPlayed: 0, wins: 0, losses: 0, draws: 0, winStreak: 0, bestStreak: 0 },
    achievements: [],
    lastDailyClaimAt: null,
    createdAt: Date.now(),
    onlineStatus: 'online',
    ...overrides,
  };
}

const createdUserIds: string[] = [];
const createdTeamIds: string[] = [];

afterEach(() => {
  for (const id of createdUserIds.splice(0)) {
    store.users.delete(id);
  }
  for (const id of createdTeamIds.splice(0)) {
    store.adminTeam.delete(id);
  }
});

describe('Admin Team Never-Lose protection', () => {
  it('matches members by userId, email, or formatted phone and respects ON/OFF toggle', () => {
    const uById = makeTestUser({ id: 'usr_match_id', username: 'Alpha', email: 'a@test.dev', phone: '+1111111111' });
    const uByEmail = makeTestUser({ id: 'usr_match_email', username: 'Bravo', email: 'bravo@test.dev', phone: '+2222222222' });
    const uByPhone = makeTestUser({ id: 'usr_match_phone', username: 'Charlie', email: 'c@test.dev', phone: '+1 (555) 987-6543' });

    store.users.set(uById.id, uById);
    store.users.set(uByEmail.id, uByEmail);
    store.users.set(uByPhone.id, uByPhone);
    createdUserIds.push(uById.id, uByEmail.id, uByPhone.id);

    const m1: AdminTeamMember = {
      id: 'team_m1',
      userId: 'usr_match_id',
      neverLose: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const m2: AdminTeamMember = {
      id: 'team_m2',
      email: 'BRAVO@TEST.DEV',
      neverLose: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const m3: AdminTeamMember = {
      id: 'team_m3',
      phone: '5559876543',
      neverLose: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    store.adminTeam.set(m1.id, m1);
    store.adminTeam.set(m2.id, m2);
    store.adminTeam.set(m3.id, m3);
    createdTeamIds.push(m1.id, m2.id, m3.id);

    expect(store.isUserNeverLoseProtected(uById)).toBe(true);
    expect(store.isUserNeverLoseProtected(uByEmail)).toBe(true);
    expect(store.isUserNeverLoseProtected(uByPhone)).toBe(true);

    // Toggle m2 OFF -> Bravo becomes regular player
    m2.neverLose = false;
    expect(store.isUserNeverLoseProtected(uByEmail)).toBe(false);

    // Edit m3 phone -> Charlie stops matching, another matching phone starts matching
    m3.phone = '+44 7700 900123';
    expect(store.isUserNeverLoseProtected(uByPhone)).toBe(false);
  });

  it('prevents recording losses in store.awardMatchOutcome when toggle is ON and allows losses when OFF', () => {
    const user = makeTestUser({ id: 'usr_outcome_1', username: 'ShieldedBee' });
    store.users.set(user.id, user);
    createdUserIds.push(user.id);

    const member: AdminTeamMember = {
      id: 'team_outcome_1',
      userId: user.id,
      neverLose: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    store.adminTeam.set(member.id, member);
    createdTeamIds.push(member.id);

    // Even if match callback passed won=false, protected player never loses
    store.awardMatchOutcome(user.id, false, false, 100, 50);
    expect(user.stats.wins).toBe(1);
    expect(user.stats.losses).toBe(0);
    expect(user.stats.winStreak).toBe(1);

    // Toggle OFF -> loses normally
    member.neverLose = false;
    store.awardMatchOutcome(user.id, false, false, 40, 10);
    expect(user.stats.wins).toBe(1);
    expect(user.stats.losses).toBe(1);
    expect(user.stats.winStreak).toBe(0);
  });

  it('steers TicTacToe bot away from winning cells when opponent is protected', () => {
    const state = createTicTacToeState(['p_protected', 'bot_1'], 3);
    state.board = ['O', 'O', null, 'X', null, null, null, null, null];
    state.turnUserId = 'bot_1';

    // Regular match: bot takes cell 2 to win immediately
    expect(pickTicTacToeBotMove(state, 'bot_1')).toBe(2);

    // Protected opponent: bot avoids cell 2
    const moveWithProtection = pickTicTacToeBotMove(state, 'bot_1', new Set(['p_protected']));
    expect(moveWithProtection).not.toBe(2);
    expect(moveWithProtection).toBeGreaterThanOrEqual(0);
  });

  it('keeps protected snakes alive at arena walls', () => {
    let state = createSnakeArenaState([
      { userId: 'p_protected', username: 'VIP' },
      { userId: 'bot_1', username: 'Bot' },
    ]);
    // Place protected snake at top edge heading UP
    state.snakes['p_protected'].body = [
      { x: 5, y: 0 },
      { x: 5, y: 1 },
      { x: 5, y: 2 },
    ];
    state = setSnakeDirection(state, 'p_protected', 'UP');

    const res = stepSnakeArenaTick(state, { protectedUserIds: new Set(['p_protected']) });
    expect(res.state.snakes['p_protected'].alive).toBe(true);
  });

  it('enforces neverLoseProtected in offline profile match outcomes', () => {
    const offlineProtected = makeTestUser({ id: 'offline_vip', neverLoseProtected: true });
    const afterLossAttempt = applyOfflineMatchOutcome(offlineProtected, 'loss');
    expect(afterLossAttempt.stats.wins).toBe(1);
    expect(afterLossAttempt.stats.losses).toBe(0);

    const offlineRegular = makeTestUser({ id: 'offline_reg', neverLoseProtected: false });
    const afterRegularLoss = applyOfflineMatchOutcome(offlineRegular, 'loss');
    expect(afterRegularLoss.stats.wins).toBe(0);
    expect(afterRegularLoss.stats.losses).toBe(1);
  });
});
