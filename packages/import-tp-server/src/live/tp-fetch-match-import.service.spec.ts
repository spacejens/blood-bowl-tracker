import type {
  ImportResult,
  TpMatchImportResult,
} from '@blood-bowl-tracker/api-contract';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import {
  TpBlockedError,
  TpFetcherService,
} from '@blood-bowl-tracker/scrape-tp';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { upsertedCompetition } from '../competition/tp-competition.test-helpers';
import { TpCompetitionUpsertService } from '../competition/tp-competition-upsert.service';
import {
  bracketMatch,
  MATCH_TP_ID,
  tpMatch,
  unplayedTpMatch,
} from '../match/tp-match.test-helpers';
import type { TpMatchCoreImportResult } from '../match/tp-match-import.service';
import type { TpBracket } from './tp-bracket-fetch.service';
import { TpBracketFetchService } from './tp-bracket-fetch.service';
import { TpCompetitionMatchesBackfillService } from './tp-competition-matches-backfill.service';
import type { TpParticipantsBackfillResult } from './tp-competition-participants-backfill.service';
import { TpCompetitionParticipantsBackfillService } from './tp-competition-participants-backfill.service';
import { TpExtraTrophyAwardsService } from './tp-extra-trophy-awards.service';
import { TpFetchCache } from './tp-fetch-cache';
import { TpFetchMatchImportService } from './tp-fetch-match-import.service';
import type { TpFetchTeamImportResult } from './tp-fetch-team-import.service';
import type { TpImportProgress } from './tp-import-progress';
import type { TpMatchTeamsImport } from './tp-match-data-import.service';
import { TpMatchDataImportService } from './tp-match-data-import.service';
import { TpMatchEventsImportedService } from './tp-match-events-imported.service';
import { TpPlannedMatchesImportService } from './tp-planned-matches-import.service';
import { TpSppAdjustmentsService } from './tp-spp-adjustments.service';

const nothing: ImportResult = { success: true, imported: 0, errors: [] };
const one: ImportResult = { success: true, imported: 1, errors: [] };
const teamImported: TpFetchTeamImportResult = {
  team: one,
  players: one,
  era: 'Fourth era',
  teamEra: { id: 31, eraId: 40 },
  sppPlayers: [],
};
const teamNotImported: TpFetchTeamImportResult = {
  team: {
    success: false,
    imported: 0,
    errors: [{ item: 1, message: 'no coach' }],
  },
  players: nothing,
  era: undefined,
  teamEra: undefined,
  sppPlayers: [],
};
const notAttemptedTeam: TpFetchTeamImportResult = {
  team: nothing,
  players: nothing,
  era: undefined,
  teamEra: undefined,
  sppPlayers: [],
};
const TEAMS_READY: TpMatchTeamsImport = {
  matchFetch: nothing,
  homeTeam: teamImported,
  awayTeam: teamImported,
  ready: { match: tpMatch(), era: 'Fourth era' },
};
const BRACKET: TpBracket = {
  tournament: {
    id: 18442,
    name: 'Säsong 30',
    ruleSet: 25,
    phases: [],
    categoryIds: [22308],
    playoffPlaces: 6,
  },
  matches: [bracketMatch(), bracketMatch({ id: '662797', winner: undefined })],
  unplayedMatches: [],
  playedDates: [new Date('2026-06-13')],
  complete: true,
  stagesUncertain: false,
  fetchStartedAt: new Date('2026-12-22T10:00:00Z'),
};
const CORE: TpMatchImportResult = {
  match: one,
  participation: one,
  starPlayerHires: one,
  events: { success: true, imported: 14, errors: [] },
  outcome: one,
  hiredStarPlayers: [{ playerId: 900, created: true }],
};
/** The shared core's stages: the live result leaves out the hired players. */
const { hiredStarPlayers: _hired, ...CORE_STAGES } = CORE;
const PARTICIPANTS_BACKFILL: TpParticipantsBackfillResult = {
  teams: [{ rosterId: '163386', ...teamImported }],
  participation: one,
  trophyAwards: nothing,
  awardsFetched: 0,
};
const AWARDED_BACKFILL: TpParticipantsBackfillResult = {
  ...PARTICIPANTS_BACKFILL,
  trophyAwards: one,
  awardsFetched: 1,
};
const UNKNOWN_AWARDS_BACKFILL: TpParticipantsBackfillResult = {
  ...PARTICIPANTS_BACKFILL,
  trophyAwards: {
    success: false,
    imported: 0,
    errors: [{ item: 1, message: 'status 429' }],
  },
  awardsFetched: undefined,
};
const FAILED_MATCHES_BACKFILL: ImportResult = {
  success: false,
  imported: 1,
  errors: [{ item: { matchId: '3' }, message: 'status 403' }],
};
const SETTLED: ImportResult = { success: true, imported: 3, errors: [] };
const HOME_SPP = { playerId: 501, reportedSppTotal: 12 };
const AWAY_SPP = { playerId: 601, reportedSppTotal: 7 };
const REGISTERED_SPP = { playerId: 701, reportedSppTotal: 30 };
const BACKFILLED_SPP = { playerId: 801, reportedSppTotal: 5 };
const PLANNED: ImportResult = { success: true, imported: 3, errors: [] };
const EXTRAS: ImportResult = { success: true, imported: 2, errors: [] };
const MATCHES_BACKFILL: ImportResult = {
  success: true,
  imported: 1,
  errors: [],
};

const SKIPPED = {
  success: false,
  imported: 0,
  errors: [
    {
      item: { tournamentSlug: 's30' },
      message: 'skipped by the extras service',
    },
  ],
};

const anyFetchCache = (): TpFetchCache =>
  expect.any(TpFetchCache) as TpFetchCache;

describe('TpFetchMatchImportService', () => {
  let service: TpFetchMatchImportService;
  let fetcher: MockProxy<TpFetcherService>;
  let session: MockProxy<TpFetchSession>;
  let bracketFetch: MockProxy<TpBracketFetchService>;
  let competitionUpsert: MockProxy<TpCompetitionUpsertService>;
  let matchData: MockProxy<TpMatchDataImportService>;
  let participantsBackfill: MockProxy<TpCompetitionParticipantsBackfillService>;
  let matchesBackfill: MockProxy<TpCompetitionMatchesBackfillService>;
  let extraTrophyAwards: MockProxy<TpExtraTrophyAwardsService>;
  let sppAdjustments: MockProxy<TpSppAdjustmentsService>;
  let plannedMatches: MockProxy<TpPlannedMatchesImportService>;

  beforeEach(async () => {
    fetcher = mock<TpFetcherService>();
    session = mock<TpFetchSession>();
    fetcher.createSession.mockReturnValue(session);
    bracketFetch = mock<TpBracketFetchService>();
    competitionUpsert = mock<TpCompetitionUpsertService>();
    matchData = mock<TpMatchDataImportService>();
    matchData.importTeams.mockResolvedValue(TEAMS_READY);
    bracketFetch.fetchBracket.mockResolvedValue(BRACKET);
    competitionUpsert.upsertCompetition.mockResolvedValue(
      upsertedCompetition(),
    );
    matchData.writeMatch.mockResolvedValue(CORE);
    participantsBackfill = mock<TpCompetitionParticipantsBackfillService>();
    matchesBackfill = mock<TpCompetitionMatchesBackfillService>();
    participantsBackfill.backfill.mockResolvedValue(PARTICIPANTS_BACKFILL);
    matchesBackfill.backfill.mockResolvedValue({
      result: MATCHES_BACKFILL,
      sppPlayers: [],
      eventFailedPlayerIds: [],
      awardsBlocked: false,
    });
    extraTrophyAwards = mock<TpExtraTrophyAwardsService>();
    extraTrophyAwards.computeExtras.mockResolvedValue(EXTRAS);
    extraTrophyAwards.skippedForMissingMatches.mockReturnValue(SKIPPED);
    sppAdjustments = mock<TpSppAdjustmentsService>();
    sppAdjustments.settle.mockResolvedValue(SETTLED);
    plannedMatches = mock<TpPlannedMatchesImportService>();
    plannedMatches.importPlannedMatches.mockResolvedValue(PLANNED);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpFetchMatchImportService,
        { provide: TpPlannedMatchesImportService, useValue: plannedMatches },
        ImportResultService,
        TpMatchEventsImportedService,
        { provide: TpFetcherService, useValue: fetcher },
        { provide: TpBracketFetchService, useValue: bracketFetch },
        {
          provide: TpCompetitionUpsertService,
          useValue: competitionUpsert,
        },
        { provide: TpMatchDataImportService, useValue: matchData },
        {
          provide: TpCompetitionParticipantsBackfillService,
          useValue: participantsBackfill,
        },
        {
          provide: TpCompetitionMatchesBackfillService,
          useValue: matchesBackfill,
        },
        { provide: TpExtraTrophyAwardsService, useValue: extraTrophyAwards },
        { provide: TpSppAdjustmentsService, useValue: sppAdjustments },
      ],
    }).compile();
    service = moduleRef.get(TpFetchMatchImportService);
  });

  const importMatch = (forceMatchBackfill?: boolean) =>
    service.importMatch({
      matchId: MATCH_TP_ID,
      tournamentSlug: 's30',
      ...(forceMatchBackfill !== undefined && { forceMatchBackfill }),
    });

  it("imports the match's teams, the competition, then the match (with its star player hires), through one session", async () => {
    await expect(importMatch()).resolves.toEqual({
      competition: one,
      homeTeam: teamImported,
      awayTeam: teamImported,
      ...CORE_STAGES,
      sppAdjustments: SETTLED,
    });
    expect(matchData.importTeams).toHaveBeenCalledWith({
      matchId: MATCH_TP_ID,
      tournamentSlug: 's30',
      era: undefined,
      session,
      fetchCache: anyFetchCache(),
    });
    expect(bracketFetch.fetchBracket).toHaveBeenCalledWith({
      tournamentSlug: 's30',
      errors: [],
      session,
    });
    expect(competitionUpsert.upsertCompetition).toHaveBeenCalledWith({
      tournament: {
        id: 18442,
        name: 'Säsong 30',
        slug: 's30',
        playoffPlaces: 6,
      },
      playedDates: BRACKET.playedDates,
      era: 'Fourth era',
      errors: [],
    });
    expect(matchData.writeMatch).toHaveBeenCalledWith({
      match: tpMatch(),
      bracket: BRACKET,
    });
  });

  it('passes its progress listener to both backfills of the competition', async () => {
    const onProgress = vi.fn<(progress: TpImportProgress) => void>();

    await service.importMatch({
      matchId: MATCH_TP_ID,
      tournamentSlug: 's30',
      forceMatchBackfill: true,
      onProgress,
    });

    expect(participantsBackfill.backfill).toHaveBeenCalledWith(
      expect.objectContaining({ onProgress }),
    );
    expect(matchesBackfill.backfill).toHaveBeenCalledWith(
      expect.objectContaining({ onProgress }),
    );
  });

  it('passes an explicit era and a given session through', async () => {
    const given = mock<TpFetchSession>();

    await service.importMatch({
      matchId: MATCH_TP_ID,
      tournamentSlug: 's30',
      era: 'Fourth era',
      session: given,
    });

    expect(fetcher.createSession).not.toHaveBeenCalled();
    expect(matchData.importTeams).toHaveBeenCalledWith(
      expect.objectContaining({ era: 'Fourth era', session: given }),
    );
  });

  it('starts a fresh fetch cache for every import, even through one shared session', async () => {
    const given = mock<TpFetchSession>();
    const run = () =>
      service.importMatch({
        matchId: MATCH_TP_ID,
        tournamentSlug: 's30',
        session: given,
      });

    await run();
    await run();

    const [first, second] = matchData.importTeams.mock.calls.map(
      ([options]) => options.fetchCache,
    );
    expect(first).toBeInstanceOf(TpFetchCache);
    expect(second).toBeInstanceOf(TpFetchCache);
    expect(second).not.toBe(first);
  });

  it("reports the shared core's star player hires stage", async () => {
    const partial: ImportResult = {
      success: false,
      imported: 1,
      errors: [{ item: 1, message: 'no catalog characteristics' }],
    };
    matchData.writeMatch.mockResolvedValue({
      ...CORE,
      starPlayerHires: partial,
    });

    const result = await importMatch();

    expect(result.starPlayerHires).toEqual(partial);
    expect(result.match).toEqual(one);
  });

  it("reports the match fetch on the match stage, and attempts nothing else, when the match's teams are not ready", async () => {
    const failedFetch: ImportResult = {
      success: false,
      imported: 0,
      errors: [{ item: { matchId: MATCH_TP_ID }, message: 'status 403' }],
    };
    matchData.importTeams.mockResolvedValue({
      matchFetch: failedFetch,
      homeTeam: notAttemptedTeam,
      awayTeam: notAttemptedTeam,
      ready: undefined,
    });

    await expect(importMatch()).resolves.toEqual({
      competition: nothing,
      homeTeam: notAttemptedTeam,
      awayTeam: notAttemptedTeam,
      starPlayerHires: nothing,
      match: failedFetch,
      participation: nothing,
      events: nothing,
      outcome: nothing,
      sppAdjustments: nothing,
    });
    expect(bracketFetch.fetchBracket).not.toHaveBeenCalled();
    expect(matchData.writeMatch).not.toHaveBeenCalled();
  });

  it('keeps a team that was not imported in the result, and fetches no bracket', async () => {
    matchData.importTeams.mockResolvedValue({
      matchFetch: nothing,
      homeTeam: teamImported,
      awayTeam: teamNotImported,
      ready: undefined,
    });

    const result = await importMatch();

    expect(result.homeTeam).toEqual(teamImported);
    expect(result.awayTeam).toEqual(teamNotImported);
    expect(result.starPlayerHires).toEqual(nothing);
    expect(result.competition).toEqual(nothing);
    expect(bracketFetch.fetchBracket).not.toHaveBeenCalled();
  });

  it('reports a bracket fetch failure on the competition and imports no match data', async () => {
    bracketFetch.fetchBracket.mockImplementation(({ errors }) => {
      errors.push({ item: 1, message: 'status 429' });
      return Promise.resolve(undefined);
    });

    const result = await importMatch();

    expect(result.competition).toEqual({
      success: false,
      imported: 0,
      errors: [{ item: 1, message: 'status 429' }],
    });
    expect(result.starPlayerHires).toEqual(nothing);
    expect(result.match).toEqual(nothing);
    expect(competitionUpsert.upsertCompetition).not.toHaveBeenCalled();
    expect(matchData.writeMatch).not.toHaveBeenCalled();
  });

  it('reports a competition upsert failure and imports no match data', async () => {
    competitionUpsert.upsertCompetition.mockImplementation(({ errors }) => {
      errors.push({ item: 1, message: 'no group' });
      return Promise.resolve(undefined);
    });

    const result = await importMatch();

    expect(result.competition.success).toBe(false);
    expect(matchData.writeMatch).not.toHaveBeenCalled();
  });

  it('catches an unexpected exception instead of throwing, reporting it on the match', async () => {
    matchData.writeMatch.mockRejectedValue(new Error('db down'));

    const result = await importMatch();

    expect(result.match).toEqual({
      success: false,
      imported: 0,
      errors: [
        {
          item: { matchId: MATCH_TP_ID },
          message: `Unexpected error importing match ${MATCH_TP_ID}: db down`,
        },
      ],
    });
  });

  it('backfills nothing when the competition was already imported', async () => {
    const result = await importMatch();

    expect(participantsBackfill.backfill).not.toHaveBeenCalled();
    expect(matchesBackfill.backfill).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty('participantsBackfill');
    expect(result).not.toHaveProperty('matchesBackfill');
    expect(plannedMatches.importPlannedMatches).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty('plannedMatches');
    expect(extraTrophyAwards.computeExtras).not.toHaveBeenCalled();
    expect(competitionUpsert.upsertCompetition).toHaveBeenCalledTimes(1);
    expect(
      defined(competitionUpsert.upsertCompetition.mock.calls[0]?.[0]),
    ).not.toHaveProperty('overlayExisting');
  });

  it('backfills nothing for an existing competition when forceMatchBackfill is false', async () => {
    await importMatch(false);

    expect(participantsBackfill.backfill).not.toHaveBeenCalled();
    expect(matchesBackfill.backfill).not.toHaveBeenCalled();
  });

  it('backfills an existing competition when forceMatchBackfill is set', async () => {
    const result = await importMatch(true);

    expect(participantsBackfill.backfill).toHaveBeenCalledTimes(1);
    expect(matchesBackfill.backfill).toHaveBeenCalledTimes(1);
    expect(result.participantsBackfill).toEqual(PARTICIPANTS_BACKFILL);
    expect(result.matchesBackfill).toEqual(MATCHES_BACKFILL);
  });

  it('stops at a TP block instead of reporting it', async () => {
    const blocked = new TpBlockedError(new Date('2026-09-29T12:05:00Z'));
    matchData.importTeams.mockRejectedValue(blocked);

    await expect(importMatch()).rejects.toBe(blocked);
    expect(bracketFetch.fetchBracket).not.toHaveBeenCalled();
    expect(blocked.backfillInterrupted).toBeUndefined();
  });

  it('does not mark a block on the bracket as interrupting a backfill', async () => {
    const blocked = new TpBlockedError(new Date('2026-09-29T12:05:00Z'));
    bracketFetch.fetchBracket.mockRejectedValue(blocked);

    await expect(importMatch()).rejects.toBe(blocked);
    expect(blocked.backfillInterrupted).toBeUndefined();
  });

  it("marks a block during an existing competition's forced backfill as interrupting it", async () => {
    const blocked = new TpBlockedError(new Date('2026-09-29T12:05:00Z'));
    matchesBackfill.backfill.mockRejectedValue(blocked);

    await expect(importMatch(true)).rejects.toBe(blocked);
    expect(blocked.backfillInterrupted).toBe(true);
  });

  describe('an unplayed match', () => {
    const UNPLAYED = {
      ...unplayedTpMatch(),
      scheduledDate: new Date('2027-01-05T19:00:00Z'),
    };
    const PLANNED_CORE: TpMatchImportResult = {
      match: one,
      participation: one,
      starPlayerHires: nothing,
      events: nothing,
      outcome: nothing,
      hiredStarPlayers: [],
    };

    beforeEach(() => {
      matchData.importTeams.mockResolvedValue({
        ...TEAMS_READY,
        ready: { match: UNPLAYED, era: 'Fourth era' },
      });
      matchData.writeMatch.mockResolvedValue(PLANNED_CORE);
    });

    const importUnplayed = () =>
      service.importMatch({
        matchId: MATCH_TP_ID,
        tournamentSlug: 's30',
        acceptUnplayed: true,
      });

    it('is accepted when asked to, and written with its competition', async () => {
      const result = await importUnplayed();

      expect(matchData.importTeams).toHaveBeenCalledWith(
        expect.objectContaining({ acceptUnplayed: true }),
      );
      expect(matchData.writeMatch).toHaveBeenCalledWith({
        match: UNPLAYED,
        bracket: BRACKET,
      });
      expect(result.competition).toEqual(one);
      expect(result.match).toEqual(one);
    });

    it('settles no SPP, since it has no events', async () => {
      const result = await importUnplayed();

      expect(sppAdjustments.settle).not.toHaveBeenCalled();
      expect(result.sppAdjustments).toEqual(nothing);
    });

    it('still backfills a competition it creates', async () => {
      competitionUpsert.upsertCompetition.mockResolvedValue(
        upsertedCompetition({ created: true }),
      );

      const result = await importUnplayed();

      expect(result.participantsBackfill).toEqual(PARTICIPANTS_BACKFILL);
      expect(result.plannedMatches).toEqual(PLANNED);
      expect(result.matchesBackfill).toEqual(MATCHES_BACKFILL);
      expect(sppAdjustments.settle).toHaveBeenCalledTimes(1);
    });

    it('reports that it could not be stored, keeping its teams and competition', async () => {
      const failed: ImportResult = {
        success: false,
        imported: 0,
        errors: [{ item: 1, message: 'its playoff stage could not be told' }],
      };
      matchData.writeMatch.mockResolvedValue({
        ...PLANNED_CORE,
        match: failed,
        participation: nothing,
      });

      const result = await importUnplayed();

      expect(result.match).toEqual(failed);
      expect(result.competition).toEqual(one);
      expect(result.homeTeam).toEqual(teamImported);
      expect(result.awayTeam).toEqual(teamImported);
    });
  });

  describe('the matches to nominate from', () => {
    const AWAITING: TpMatchCoreImportResult = {
      ...CORE,
      awaitingNominationsMatchId: 7,
    };
    const EVENTS_FAILED: ImportResult = {
      success: false,
      imported: 0,
      errors: [{ item: 1, message: 'unknown player' }],
    };
    const backfillReturns = (matchIdsToNominateFrom: number[]) =>
      matchesBackfill.backfill.mockResolvedValue({
        result: MATCHES_BACKFILL,
        sppPlayers: [],
        eventFailedPlayerIds: [],
        awardsBlocked: false,
        matchIdsToNominateFrom,
      });

    beforeEach(() => {
      matchData.writeMatch.mockResolvedValue(AWAITING);
    });

    it('are the requested match alone without a backfill', async () => {
      const result = await importMatch();

      expect(result.matchIdsToNominateFrom).toEqual([7]);
      expect(result).not.toHaveProperty('awaitingNominationsMatchId');
    });

    it('are left out when its events failed to import', async () => {
      matchData.writeMatch.mockResolvedValue({
        ...AWAITING,
        events: EVENTS_FAILED,
      });

      expect(await importMatch()).not.toHaveProperty('matchIdsToNominateFrom');
    });

    it("are the backfill's, in bracket order and without repeats", async () => {
      backfillReturns([6, 7]);

      const result = await importMatch(true);

      expect(result.matchIdsToNominateFrom).toEqual([6, 7]);
      expect(result).not.toHaveProperty('awaitingNominationsMatchId');
    });

    it('end with the requested match when the backfill lacks it', async () => {
      backfillReturns([9]);

      const result = await importMatch(true);

      expect(result.matchIdsToNominateFrom).toEqual([9, 7]);
    });

    it.each([
      ['without a backfill', false, [7]],
      ['after a backfill', true, [6, 7]],
    ])(
      'are kept when a later step throws %s',
      async (_when, forceMatchBackfill, expected) => {
        backfillReturns([6, 7]);
        sppAdjustments.settle.mockRejectedValue(new Error('db down'));

        const result = await importMatch(forceMatchBackfill);

        expect(result.match.success).toBe(false);
        expect(result.matchIdsToNominateFrom).toEqual(expected);
      },
    );
  });

  describe('SPP adjustments', () => {
    beforeEach(() => {
      matchData.importTeams.mockResolvedValue({
        ...TEAMS_READY,
        homeTeam: { ...teamImported, sppPlayers: [HOME_SPP] },
        awayTeam: { ...teamImported, sppPlayers: [AWAY_SPP] },
      });
    });

    it("settles both teams' players once the match is written", async () => {
      const result = await importMatch();

      expect(sppAdjustments.settle).toHaveBeenCalledWith([HOME_SPP, AWAY_SPP]);
      expect(result.sppAdjustments).toEqual(SETTLED);
      const [writeOrder] = matchData.writeMatch.mock.invocationCallOrder;
      const settleOrder = defined(
        sppAdjustments.settle.mock.invocationCallOrder[0],
      );
      expect(writeOrder).toBeLessThan(settleOrder);
    });

    it('settles nothing when the match row could not be written', async () => {
      matchData.writeMatch.mockResolvedValue({
        ...CORE,
        match: {
          success: false,
          imported: 0,
          errors: [{ item: 1, message: 'no context' }],
        },
      });

      const result = await importMatch();

      expect(sppAdjustments.settle).not.toHaveBeenCalled();
      expect(result.sppAdjustments).toEqual(nothing);
    });

    it("settles nothing when the match's teams are not ready", async () => {
      matchData.importTeams.mockResolvedValue({
        ...TEAMS_READY,
        ready: undefined,
      });

      const result = await importMatch();

      expect(sppAdjustments.settle).not.toHaveBeenCalled();
      expect(result.sppAdjustments).toEqual(nothing);
    });

    it('settles nothing when the competition upsert fails', async () => {
      competitionUpsert.upsertCompetition.mockResolvedValue(undefined);

      const result = await importMatch();

      expect(sppAdjustments.settle).not.toHaveBeenCalled();
      expect(result.sppAdjustments).toEqual(nothing);
    });

    it('reports a failed settle in its own stage without failing the match', async () => {
      const failed: ImportResult = {
        success: false,
        imported: 0,
        errors: [{ item: { playerIds: [501] }, message: 'database down' }],
      };
      sppAdjustments.settle.mockResolvedValue(failed);

      const result = await importMatch();

      expect(result.match).toEqual(CORE.match);
      expect(result.sppAdjustments).toEqual(failed);
    });

    it("settles the match's and every backfilled team's players after both backfills and the extras", async () => {
      competitionUpsert.upsertCompetition.mockResolvedValue(
        upsertedCompetition({ created: true }),
      );
      participantsBackfill.backfill.mockResolvedValue({
        ...AWARDED_BACKFILL,
        teams: [
          { rosterId: '163386', ...teamImported, sppPlayers: [REGISTERED_SPP] },
        ],
      });

      const result = await importMatch();

      expect(sppAdjustments.settle).toHaveBeenCalledTimes(1);
      expect(sppAdjustments.settle).toHaveBeenCalledWith(
        [HOME_SPP, AWAY_SPP, REGISTERED_SPP],
        { excludePlayerIds: [] },
      );
      expect(result.sppAdjustments).toEqual(SETTLED);
      const [matchesOrder] = matchesBackfill.backfill.mock.invocationCallOrder;
      const [extrasOrder] =
        extraTrophyAwards.computeExtras.mock.invocationCallOrder;
      const settleOrder = defined(
        sppAdjustments.settle.mock.invocationCallOrder[0],
      );
      expect(matchesOrder).toBeLessThan(settleOrder);
      expect(extrasOrder).toBeLessThan(settleOrder);
    });

    it("also settles the players of the backfilled matches' teams", async () => {
      competitionUpsert.upsertCompetition.mockResolvedValue(
        upsertedCompetition({ created: true }),
      );
      matchesBackfill.backfill.mockResolvedValue({
        result: MATCHES_BACKFILL,
        sppPlayers: [BACKFILLED_SPP],
        eventFailedPlayerIds: [],
        awardsBlocked: false,
      });

      await importMatch();

      expect(sppAdjustments.settle).toHaveBeenCalledWith(
        [HOME_SPP, AWAY_SPP, BACKFILLED_SPP],
        { excludePlayerIds: [] },
      );
    });

    it('leaves out the players of backfilled matches whose events failed to import, whichever source they came from', async () => {
      competitionUpsert.upsertCompetition.mockResolvedValue(
        upsertedCompetition({ created: true }),
      );
      matchesBackfill.backfill.mockResolvedValue({
        result: MATCHES_BACKFILL,
        sppPlayers: [BACKFILLED_SPP],
        eventFailedPlayerIds: [HOME_SPP.playerId, BACKFILLED_SPP.playerId],
        awardsBlocked: false,
      });

      await importMatch();

      expect(sppAdjustments.settle).toHaveBeenCalledWith(
        [HOME_SPP, AWAY_SPP, BACKFILLED_SPP],
        { excludePlayerIds: [HOME_SPP.playerId, BACKFILLED_SPP.playerId] },
      );
    });

    it('settles nothing when the events of the written match failed to import and no backfill runs', async () => {
      matchData.writeMatch.mockResolvedValue({
        ...CORE,
        events: {
          success: false,
          imported: 0,
          errors: [{ item: 1, message: 'unknown player' }],
        },
      });

      const result = await importMatch();

      expect(sppAdjustments.settle).not.toHaveBeenCalled();
      expect(result.sppAdjustments).toEqual(nothing);
    });

    it('still settles when only another stage of the written match failed and no backfill runs', async () => {
      matchData.writeMatch.mockResolvedValue({
        ...CORE,
        outcome: {
          success: false,
          imported: 0,
          errors: [{ item: 1, message: 'bad outcome' }],
        },
      });

      await importMatch();

      expect(sppAdjustments.settle).toHaveBeenCalledWith([HOME_SPP, AWAY_SPP]);
    });

    it('settles nothing when participation was not linked, so the events were never attempted, and no backfill runs', async () => {
      matchData.writeMatch.mockResolvedValue({
        match: one,
        participation: {
          success: false,
          imported: 0,
          errors: [{ item: 1, message: 'bad participation' }],
        },
        starPlayerHires: nothing,
        events: nothing,
        outcome: nothing,
        hiredStarPlayers: [],
      });

      const result = await importMatch();

      expect(sppAdjustments.settle).not.toHaveBeenCalled();
      expect(result.sppAdjustments).toEqual(nothing);
    });

    it('settles after a backfill even when its own match row could not be written', async () => {
      competitionUpsert.upsertCompetition.mockResolvedValue(
        upsertedCompetition({ created: true }),
      );
      matchData.writeMatch.mockResolvedValue({
        ...CORE,
        match: { success: false, imported: 0, errors: [] },
      });

      await importMatch();

      expect(sppAdjustments.settle).toHaveBeenCalledTimes(1);
    });
  });

  describe('when its competition upsert created the competition', () => {
    beforeEach(() => {
      competitionUpsert.upsertCompetition.mockResolvedValue(
        upsertedCompetition({ created: true }),
      );
    });

    it("shares one fetch cache across the match's teams and both backfills", async () => {
      await importMatch();

      const fetchCache = defined(
        matchData.importTeams.mock.calls[0]?.[0],
      ).fetchCache;
      expect(fetchCache).toBeInstanceOf(TpFetchCache);
      expect(participantsBackfill.backfill.mock.calls[0]?.[0].fetchCache).toBe(
        fetchCache,
      );
      expect(matchesBackfill.backfill.mock.calls[0]?.[0].fetchCache).toBe(
        fetchCache,
      );
    });

    it("backfills the competition's registered teams, then every completed match, after importing its own match", async () => {
      await expect(importMatch()).resolves.toEqual({
        competition: one,
        homeTeam: teamImported,
        awayTeam: teamImported,
        ...CORE_STAGES,
        participantsBackfill: PARTICIPANTS_BACKFILL,
        plannedMatches: PLANNED,
        matchesBackfill: MATCHES_BACKFILL,
        extraTrophyAwards: nothing,
        sppAdjustments: SETTLED,
      });
      expect(participantsBackfill.backfill).toHaveBeenCalledWith({
        tournamentSlug: 's30',
        categoryIds: [22308],
        era: 'Fourth era',
        session,
        competition: upsertedCompetition({ created: true }),
        fetchCache: anyFetchCache(),
      });
      expect(matchesBackfill.backfill).toHaveBeenCalledWith({
        tournamentSlug: 's30',
        era: 'Fourth era',
        session,
        bracket: BRACKET,
        fetchCache: anyFetchCache(),
      });
      const [writeOrder] = matchData.writeMatch.mock.invocationCallOrder;
      const participantsOrder = defined(
        participantsBackfill.backfill.mock.invocationCallOrder[0],
      );
      const matchesOrder = defined(
        matchesBackfill.backfill.mock.invocationCallOrder[0],
      );
      expect(writeOrder).toBeLessThan(participantsOrder);
      expect(plannedMatches.importPlannedMatches).toHaveBeenCalledWith(BRACKET);
      const plannedOrder = defined(
        plannedMatches.importPlannedMatches.mock.invocationCallOrder[0],
      );
      expect(participantsOrder).toBeLessThan(plannedOrder);
      expect(plannedOrder).toBeLessThan(matchesOrder);
    });

    it.each([
      ['registered teams', () => participantsBackfill.backfill],
      ['completed matches', () => matchesBackfill.backfill],
    ])(
      'marks a block while backfilling its %s as interrupting the backfill',
      async (_stage, backfill) => {
        const blocked = new TpBlockedError(new Date('2026-09-29T12:05:00Z'));
        backfill().mockRejectedValue(blocked);

        await expect(importMatch()).rejects.toBe(blocked);
        expect(blocked.backfillInterrupted).toBe(true);
      },
    );

    it('creates the competition as unfinished', async () => {
      await importMatch();

      expect(competitionUpsert.upsertCompetition).toHaveBeenCalledTimes(1);
      expect(
        defined(competitionUpsert.upsertCompetition.mock.calls[0]?.[0]),
      ).not.toHaveProperty('finished');
    });

    it('computes no extras when the backfill recorded no TP award', async () => {
      const result = await importMatch();

      expect(extraTrophyAwards.computeExtras).not.toHaveBeenCalled();
      expect(result.extraTrophyAwards).toEqual(nothing);
    });

    it('settles the end date and awards the extras once the backfill recorded TP awards, after both backfills', async () => {
      participantsBackfill.backfill.mockResolvedValue(AWARDED_BACKFILL);

      const result = await importMatch();

      expect(competitionUpsert.upsertCompetition).toHaveBeenLastCalledWith({
        tournament: {
          id: 18442,
          name: 'Säsong 30',
          slug: 's30',
          playoffPlaces: 6,
        },
        playedDates: BRACKET.playedDates,
        era: 'Fourth era',
        overlayExisting: true,
        finished: true,
        errors: [],
      });
      expect(extraTrophyAwards.computeExtras).toHaveBeenCalledWith({
        competitionId: 12,
        tournamentSlug: 's30',
      });
      expect(result.extraTrophyAwards).toEqual(EXTRAS);
      const [matchesOrder] = matchesBackfill.backfill.mock.invocationCallOrder;
      const finishOrder = defined(
        competitionUpsert.upsertCompetition.mock.invocationCallOrder[1],
      );
      const extrasOrder = defined(
        extraTrophyAwards.computeExtras.mock.invocationCallOrder[0],
      );
      expect(matchesOrder).toBeLessThan(finishOrder);
      expect(finishOrder).toBeLessThan(extrasOrder);
    });

    it('finishes the competition when TP returned awards, even if none was recorded', async () => {
      participantsBackfill.backfill.mockResolvedValue({
        ...PARTICIPANTS_BACKFILL,
        awardsFetched: 3,
      });

      const result = await importMatch();

      expect(competitionUpsert.upsertCompetition).toHaveBeenLastCalledWith(
        expect.objectContaining({ overlayExisting: true, finished: true }),
      );
      expect(result.extraTrophyAwards).toEqual(EXTRAS);
    });

    it('neither settles the end date nor awards extras when the awards are unknown', async () => {
      participantsBackfill.backfill.mockResolvedValue(UNKNOWN_AWARDS_BACKFILL);

      const result = await importMatch();

      expect(competitionUpsert.upsertCompetition).toHaveBeenCalledTimes(1);
      expect(extraTrophyAwards.computeExtras).not.toHaveBeenCalled();
      expect(result.extraTrophyAwards).toEqual(nothing);
    });

    it('settles the end date but awards no extras, recording one error, when the match backfill reported errors', async () => {
      participantsBackfill.backfill.mockResolvedValue(AWARDED_BACKFILL);
      matchesBackfill.backfill.mockResolvedValue({
        result: FAILED_MATCHES_BACKFILL,
        sppPlayers: [],
        eventFailedPlayerIds: [],
        awardsBlocked: true,
      });

      const result = await importMatch();

      expect(competitionUpsert.upsertCompetition).toHaveBeenLastCalledWith(
        expect.objectContaining({ overlayExisting: true, finished: true }),
      );
      expect(extraTrophyAwards.computeExtras).not.toHaveBeenCalled();
      expect(extraTrophyAwards.skippedForMissingMatches).toHaveBeenCalledWith(
        's30',
      );
      expect(result.extraTrophyAwards).toEqual(SKIPPED);
      expect(result.matchesBackfill).toEqual(FAILED_MATCHES_BACKFILL);
    });

    it('awards the extras, still reporting the errors, when the match backfill reported only errors that do not block the awards', async () => {
      participantsBackfill.backfill.mockResolvedValue(AWARDED_BACKFILL);
      matchesBackfill.backfill.mockResolvedValue({
        result: FAILED_MATCHES_BACKFILL,
        sppPlayers: [],
        eventFailedPlayerIds: [],
        awardsBlocked: false,
      });

      const result = await importMatch();

      expect(extraTrophyAwards.computeExtras).toHaveBeenCalledTimes(1);
      expect(extraTrophyAwards.skippedForMissingMatches).not.toHaveBeenCalled();
      expect(result.matchesBackfill).toEqual(FAILED_MATCHES_BACKFILL);
    });

    it('awards the extras when the match backfill was clean', async () => {
      participantsBackfill.backfill.mockResolvedValue(AWARDED_BACKFILL);

      await importMatch();

      expect(extraTrophyAwards.computeExtras).toHaveBeenCalledTimes(1);
    });

    it('still awards the extras, reporting the error, when settling the end date fails', async () => {
      participantsBackfill.backfill.mockResolvedValue(AWARDED_BACKFILL);
      competitionUpsert.upsertCompetition
        .mockResolvedValueOnce(upsertedCompetition({ created: true }))
        .mockImplementationOnce(({ errors }) => {
          errors.push({ item: 1, message: 'upsert failed' });
          return Promise.resolve(undefined);
        });

      const result = await importMatch();

      expect(extraTrophyAwards.computeExtras).toHaveBeenCalledTimes(1);
      expect(result.extraTrophyAwards).toEqual({
        success: false,
        imported: 2,
        errors: [{ item: 1, message: 'upsert failed' }],
      });
    });

    it('still backfills when its own match row could not be written', async () => {
      matchData.writeMatch.mockResolvedValue({
        match: {
          success: false,
          imported: 0,
          errors: [{ item: 1, message: 'unclassifiable' }],
        },
        participation: nothing,
        starPlayerHires: nothing,
        events: nothing,
        outcome: nothing,
        hiredStarPlayers: [],
      });

      const result = await importMatch();

      expect(result.match.imported).toBe(0);
      expect(result.matchesBackfill).toEqual(MATCHES_BACKFILL);
    });
  });
});
