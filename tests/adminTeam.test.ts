import { afterEach, describe, expect, it } from 'vitest';
import {
  createLudoState,
  createSnakeArenaState,
  createTicTacToeState,
  moveLudoPawn,
  pickLudoBotAction,
  pickTicTacToeBotMove,
  rollLudoDice,
  setSnakeDirection,
  stepSnakeArenaTick,
} from '../src/engines/gameEngines.ts';
import { applyOfflineMatchOutcome } from '../src/utils/offlineStorage.ts';
import { store } from '../server/store.ts';
import type { AdminTeamMember, FamilyMember, UserProfile } from '../src/types/platform.ts';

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
const createdFamilyIds: string[] = [];

afterEach(() => {
  for (const id of createdUserIds.splice(0)) {
    store.users.delete(id);
  }
  for (const id of createdTeamIds.splice(0)) {
    store.adminTeam.delete(id);
  }
  if (createdFamilyIds.length > 0) {
    const idSet = new Set(createdFamilyIds.splice(0));
    store.familyMembers = store.familyMembers.filter((m) => !idSet.has(m.id));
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

  it('allows guests/opponents and bots to capture protected Ludo pawns realistically on non-safe tiles', () => {
    const state = createLudoState(['admin_vip', 'guest_1'], 'solo', undefined, 'classic');
    // admin_vip is red (offset 0): progress 29 -> global tile 29 (not safe)
    // guest_1 is yellow (offset 26): progress 2 -> global tile 28
    state.pawns.admin_vip[0] = { id: 0, progress: 29 };
    state.pawns.guest_1[0] = { id: 0, progress: 2 };
    state.currentTurnIndex = 1;
    state.hasRolled = true;
    state.diceValue = 1;

    const moveRes = moveLudoPawn(state, 'guest_1', 0, {
      protectedUserIds: new Set(['admin_vip']),
    });
    expect(moveRes.ok).toBe(true);
    expect(moveRes.state.pawns.admin_vip[0].progress).toBe(-1);
    expect(moveRes.state.lastEventType).toBe('capture');
    expect(moveRes.state.scores.guest_1).toBe(24);

    // Also verify bots still pick capturing move mid-game against protected players
    const botPick = pickLudoBotAction(state, 'guest_1', new Set(['admin_vip']));
    expect(botPick).toEqual({ type: 'move', pawnId: 0 });
  });

  it('does not force a Turn-1 six for protected players before opponents leave the yard', () => {
    const base = createLudoState(['admin_vip', 'guest_1'], 'solo', undefined, 'classic');
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) {
      const rolled = rollLudoDice(base, 'admin_vip', {
        protectedUserIds: new Set(['admin_vip']),
      });
      expect(rolled.ok).toBe(true);
      if (rolled.state.diceValue) seen.add(rolled.state.diceValue);
    }
    // Natural rolls should include values other than 6
    expect(seen.size).toBeGreaterThan(1);
  });

  it('keeps Family Zone invites pending until accepted and then connects both users mutually', () => {
    const alice = makeTestUser({ id: 'usr_fam_alice', username: 'AliceFam', email: 'alice@fam.dev' });
    const bob = makeTestUser({ id: 'usr_fam_bob', username: 'BobFam', email: 'bob@fam.dev' });
    store.users.set(alice.id, alice);
    store.users.set(bob.id, bob);
    createdUserIds.push(alice.id, bob.id);

    const groupId = store.getOrCreateFamilyGroupId(alice.id);
    const invite: FamilyMember = {
      id: 'fam_test_invite_1',
      familyGroupId: groupId,
      ownerUserId: alice.id,
      memberUserId: bob.id,
      name: bob.username,
      relationship: 'Sibling',
      contactOrHandle: bob.email || bob.username,
      avatarId: bob.avatarId,
      isRegistered: true,
      status: 'pending',
      addedAt: Date.now(),
    };
    store.familyMembers.push(invite);
    createdFamilyIds.push(invite.id);

    // Before acceptance: Bob has 1 incoming pendingInvite and 0 accepted members
    const bobBefore = store.getFamilyMembersForUser(bob.id);
    expect(bobBefore.members).toHaveLength(0);
    expect(bobBefore.pendingInvites.map((i) => i.id)).toContain(invite.id);

    // Alice sees pending invite status
    const aliceBefore = store.getFamilyMembersForUser(alice.id);
    expect(aliceBefore.members).toHaveLength(1);
    expect(aliceBefore.members[0].status).toBe('pending');

    // Accept invite
    invite.status = 'accepted';
    bob.familyGroupId = invite.familyGroupId;

    const bobAfter = store.getFamilyMembersForUser(bob.id);
    const aliceAfter = store.getFamilyMembersForUser(alice.id);
    expect(bobAfter.pendingInvites).toHaveLength(0);
    expect(bobAfter.members.map((m) => m.name)).toContain('AliceFam');
    expect(aliceAfter.members.map((m) => m.name)).toContain('BobFam');
  });

  it('prevents two Admin Team members from entering the same entry-fee match or tournament', () => {
    const teamA = makeTestUser({ id: 'usr_at_excl_a', username: 'TeamAlpha', email: 'ta@test.dev' });
    const teamB = makeTestUser({ id: 'usr_at_excl_b', username: 'TeamBravo', email: 'tb@test.dev' });
    const regular = makeTestUser({ id: 'usr_reg_excl', username: 'RegularBee', email: 'reg@test.dev' });
    store.users.set(teamA.id, teamA);
    store.users.set(teamB.id, teamB);
    store.users.set(regular.id, regular);
    createdUserIds.push(teamA.id, teamB.id, regular.id);

    const mA: AdminTeamMember = {
      id: 'team_excl_a',
      userId: teamA.id,
      neverLose: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const mB: AdminTeamMember = {
      id: 'team_excl_b',
      userId: teamB.id,
      neverLose: false, // Even if neverLose is OFF, Admin Team mutual exclusion applies
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    store.adminTeam.set(mA.id, mA);
    store.adminTeam.set(mB.id, mB);
    createdTeamIds.push(mA.id, mB.id);

    expect(store.isAdminTeamMember(teamA)).toBe(true);
    expect(store.isAdminTeamMember(teamB)).toBe(true);
    expect(store.isAdminTeamMember(regular)).toBe(false);

    expect(store.getAdminTeamParticipantConflict([teamA.id], teamB.id)).toBe(true);
    expect(store.getAdminTeamParticipantConflict([teamA.id], regular.id)).toBe(false);
    expect(store.getAdminTeamParticipantConflict([teamA.id], teamA.id)).toBe(false);

    // Tournament bracket seeding distributes Admin Team members into separate pods
    const r1Pods = store.buildTournamentPods(
      [teamA.id, teamB.id, regular.id, 'usr_p4', 'usr_p5', 'usr_p6', 'usr_p7', 'usr_p8'],
      1,
      4
    );
    expect(r1Pods).toHaveLength(2);
    const podsWithBoth = r1Pods.filter(
      (pod) => pod.playerIds?.includes(teamA.id) && pod.playerIds?.includes(teamB.id)
    );
    expect(podsWithBoth).toHaveLength(0);
  });

  it('applies admin-configured winner payout percentages for regular and Admin Team winners in matches and tournaments', () => {
    const prevSettings = { ...store.paymentSettings };
    const regWinner = makeTestUser({ id: 'usr_win_reg', username: 'RegChamp', email: 'rw@test.dev' });
    const teamWinner = makeTestUser({ id: 'usr_win_team', username: 'TeamChamp', email: 'tw@test.dev' });
    const opponent = makeTestUser({ id: 'usr_opp_los', username: 'Opponent', email: 'opp@test.dev' });
    store.users.set(regWinner.id, regWinner);
    store.users.set(teamWinner.id, teamWinner);
    store.users.set(opponent.id, opponent);
    createdUserIds.push(regWinner.id, teamWinner.id, opponent.id);

    const teamRec: AdminTeamMember = {
      id: 'team_win_pct',
      userId: teamWinner.id,
      neverLose: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    store.adminTeam.set(teamRec.id, teamRec);
    createdTeamIds.push(teamRec.id);

    store.paymentSettings.matchWinnerPct = 80;
    store.paymentSettings.adminTeamMatchWinnerPct = 95;
    store.paymentSettings.tournamentWinnerPct = 75;
    store.paymentSettings.tournamentAdminTeamWinnerPct = 92;

    const treasury = store.getAdminTreasuryWallet();
    const prevTreasuryBal = treasury.balanceUsdt;
    const prevTreasurySent = treasury.totalSentUsdt;
    treasury.balanceUsdt = 1000;

    try {
      const regRoom = {
        id: 'rm_pct_reg',
        code: 'PCT001',
        gameId: 'tictactoe',
        gameTitle: 'Tic Tac Toe',
        hostId: regWinner.id,
        isPublic: false,
        maxPlayers: 2,
        lifecycle: 'GAME_COMPLETED' as const,
        participants: [],
        spectators: [],
        createdAt: Date.now(),
        startedAt: Date.now(),
        completedAt: Date.now(),
        expiresAt: Date.now() + 60_000,
        paused: false,
        winnerIds: [regWinner.id],
        gameState: null,
        entryFeeUsdt: 10,
        escrowPoolUsdt: 20,
        escrowSettled: false,
        paidEntryUserIds: [regWinner.id, opponent.id],
      };
      const regMatchPayout = store.settlePaidMatchPayout(regRoom, [regWinner.id]);
      expect(regMatchPayout.settled).toBe(true);
      expect(regMatchPayout.winningPrizeUsdt).toBe(16); // 80% of 20 USDT
      expect(regMatchPayout.platformFeeUsdt).toBe(4);

      const teamRoom = {
        ...regRoom,
        id: 'rm_pct_team',
        hostId: teamWinner.id,
        escrowSettled: false,
        paidEntryUserIds: [teamWinner.id, opponent.id],
      };
      const teamMatchPayout = store.settlePaidMatchPayout(teamRoom, [teamWinner.id]);
      expect(teamMatchPayout.settled).toBe(true);
      expect(teamMatchPayout.winningPrizeUsdt).toBe(19); // 95% of 20 USDT
      expect(teamMatchPayout.platformFeeUsdt).toBe(1);

      const regTour = {
        id: 'tour_pct_reg',
        title: 'Reg Cup',
        gameId: 'tictactoe',
        gameTitle: 'Tic Tac Toe',
        description: '',
        termsAndConditions: '',
        visibility: 'global' as const,
        entryType: 'free' as const,
        entryFeeUsdt: 25,
        escrowPoolUsdt: 100,
        escrowSettled: false,
        paidEntryUserIds: [regWinner.id, opponent.id],
        maxParticipants: 4,
        prizeCoins: 500,
        prizeXp: 500,
        status: 'IN_PROGRESS' as const,
        participants: [],
        matches: [],
        startsAt: Date.now(),
        championId: null,
        createdAt: Date.now(),
      };
      const regTourSettle = store.settleTournamentPrizePool(regTour, regWinner.id);
      expect(regTourSettle.settled).toBe(true);
      expect(regTourSettle.prizeUsdt).toBe(75); // 75% of 100 USDT
      expect(regTourSettle.platformFeeUsdt).toBe(25);

      const teamTour = { ...regTour, id: 'tour_pct_team', escrowSettled: false };
      const teamTourSettle = store.settleTournamentPrizePool(teamTour, teamWinner.id);
      expect(teamTourSettle.settled).toBe(true);
      expect(teamTourSettle.prizeUsdt).toBe(92); // 92% of 100 USDT
      expect(teamTourSettle.platformFeeUsdt).toBe(8);
    } finally {
      Object.assign(store.paymentSettings, prevSettings);
      treasury.balanceUsdt = prevTreasuryBal;
      treasury.totalSentUsdt = prevTreasurySent;
      store.usdtWallets.delete(regWinner.id);
      store.usdtWallets.delete(teamWinner.id);
    }
  });
});

