import type {
  ImportError,
  ImportResult,
  TpCompetitionAward,
} from '@blood-bowl-tracker/api-contract';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import type { TpInscriptionTeam } from '@blood-bowl-tracker/parse-tp';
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

import type { TpCoreCompetitionImportResult } from '../competition/tp-competition-import.service';
import { TpCompetitionImportService } from '../competition/tp-competition-import.service';
import { TpCompetitionSlugLookupService } from '../competition/tp-competition-slug-lookup.service';
import { bracketMatch } from '../match/tp-match.test-helpers';
import { TpAwardsFetchService } from './tp-awards-fetch.service';
import type { TpBracket } from './tp-bracket-fetch.service';
import { TpBracketFetchService } from './tp-bracket-fetch.service';
import { TpCompetitionMatchesBackfillService } from './tp-competition-matches-backfill.service';
import type { TpRegisteredTeamsImport } from './tp-competition-participants-backfill.service';
import { TpCompetitionParticipantsBackfillService } from './tp-competition-participants-backfill.service';
import { TpExtraTrophyAwardsService } from './tp-extra-trophy-awards.service';
import { TpFetchCache } from './tp-fetch-cache';
import { TpFetchCompetitionImportService } from './tp-fetch-competition-import.service';
import type { TpFetchTeamImportResult } from './tp-fetch-team-import.service';
import type { TpImportProgress } from './tp-import-progress';
import {
  TpPlannedMatchesImportService,
  type TpPlannedMatchesResult,
} from './tp-planned-matches-import.service';
import { TpSppAdjustmentsService } from './tp-spp-adjustments.service';

const nothing: ImportResult = { success: true, imported: 0, errors: [] };
const one: ImportResult = { success: true, imported: 1, errors: [] };
const PLANNED: TpPlannedMatchesResult = {
  success: true,
  imported: 3,
  errors: [],
  removed: 1,
};
const EXTRAS: ImportResult = { success: true, imported: 2, errors: [] };
const SETTLED: ImportResult = { success: true, imported: 4, errors: [] };
const FIRST_SPP = { playerId: 501, reportedSppTotal: 12 };
const SECOND_SPP = { playerId: 601, reportedSppTotal: 7 };
const BACKFILLED_SPP = { playerId: 801, reportedSppTotal: 5 };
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
const BRACKET: TpBracket = {
  tournament: {
    id: 18442,
    name: 'Säsong 30',
    ruleSet: 25,
    phases: [],
    categoryIds: [22308],
    playoffPlaces: 6,
  },
  matches: [
    bracketMatch({ id: '1' }),
    bracketMatch({ id: '2', winner: undefined }),
  ],
  unplayedMatches: [],
  playedDates: [new Date('2026-01-10'), new Date('2026-06-20')],
  complete: true,
  stagesUncertain: false,
  fetchStartedAt: new Date('2026-12-22T10:00:00Z'),
};
const AWARD: TpCompetitionAward = {
  id: 24112,
  awardType: 1,
  rosterId: '179769',
};
const CORE: TpCoreCompetitionImportResult = {
  competition: one,
  participation: { success: true, imported: 2, errors: [] },
  trophyAwards: one,
  competitionCreated: false,
  competitionId: 12,
};
const fetchFailure: ImportError = { item: 1, message: 'status 429' };
const CLEAN_MATCHES_BACKFILL: ImportResult = {
  success: true,
  imported: 2,
  errors: [],
};
const MATCHES_BACKFILL: ImportResult = {
  success: false,
  imported: 1,
  errors: [{ item: { matchId: '3' }, message: 'status 403' }],
};

const INSCRIPTION_TEAMS: TpInscriptionTeam[] = [
  { inscriptionId: 1, rosterId: '163386' },
  { inscriptionId: 2, rosterId: '179769' },
];

/** Both registered teams, imported with the given results. */
function registered(
  first: TpFetchTeamImportResult,
  second: TpFetchTeamImportResult,
): TpRegisteredTeamsImport {
  return {
    rosterIds: ['163386', '179769'],
    inscriptionTeams: INSCRIPTION_TEAMS,
    teams: [
      { rosterId: '163386', ...first },
      { rosterId: '179769', ...second },
    ],
    errors: [],
  };
}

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

describe('TpFetchCompetitionImportService', () => {
  let service: TpFetchCompetitionImportService;
  let fetcher: MockProxy<TpFetcherService>;
  let session: MockProxy<TpFetchSession>;
  let bracketFetch: MockProxy<TpBracketFetchService>;
  let awardsFetch: MockProxy<TpAwardsFetchService>;
  let participantsBackfill: MockProxy<TpCompetitionParticipantsBackfillService>;
  let competitionImport: MockProxy<TpCompetitionImportService>;
  let matchesBackfill: MockProxy<TpCompetitionMatchesBackfillService>;
  let extraTrophyAwards: MockProxy<TpExtraTrophyAwardsService>;
  let sppAdjustments: MockProxy<TpSppAdjustmentsService>;
  let plannedMatches: MockProxy<TpPlannedMatchesImportService>;
  let slugLookup: MockProxy<TpCompetitionSlugLookupService>;

  beforeEach(async () => {
    fetcher = mock<TpFetcherService>();
    session = mock<TpFetchSession>();
    fetcher.createSession.mockReturnValue(session);
    bracketFetch = mock<TpBracketFetchService>();
    awardsFetch = mock<TpAwardsFetchService>();
    participantsBackfill = mock<TpCompetitionParticipantsBackfillService>();
    competitionImport = mock<TpCompetitionImportService>();
    bracketFetch.fetchBracket.mockResolvedValue(BRACKET);
    participantsBackfill.importRegisteredTeams.mockResolvedValue(
      registered(teamImported, teamImported),
    );
    awardsFetch.fetchAwards.mockResolvedValue([AWARD]);
    competitionImport.importCompetition.mockResolvedValue(CORE);
    matchesBackfill = mock<TpCompetitionMatchesBackfillService>();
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
    slugLookup = mock<TpCompetitionSlugLookupService>();
    plannedMatches = mock<TpPlannedMatchesImportService>();
    plannedMatches.syncPlannedMatches.mockResolvedValue(PLANNED);
    plannedMatches.completedMatchIds.mockResolvedValue(new Set());
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpFetchCompetitionImportService,
        { provide: TpPlannedMatchesImportService, useValue: plannedMatches },
        ImportResultService,
        { provide: TpFetcherService, useValue: fetcher },
        { provide: TpBracketFetchService, useValue: bracketFetch },
        { provide: TpAwardsFetchService, useValue: awardsFetch },
        {
          provide: TpCompetitionParticipantsBackfillService,
          useValue: participantsBackfill,
        },
        { provide: TpCompetitionImportService, useValue: competitionImport },
        {
          provide: TpCompetitionMatchesBackfillService,
          useValue: matchesBackfill,
        },
        { provide: TpExtraTrophyAwardsService, useValue: extraTrophyAwards },
        { provide: TpSppAdjustmentsService, useValue: sppAdjustments },
        { provide: TpCompetitionSlugLookupService, useValue: slugLookup },
      ],
    }).compile();
    service = moduleRef.get(TpFetchCompetitionImportService);
  });

  const importCompetition = () =>
    service.importCompetition({
      tournamentSlug: 's30',
      era: 'Fourth era',
    });

  it('fetches the bracket, imports the registered teams, fetches the awards, then imports the competition, through one session', async () => {
    await expect(importCompetition()).resolves.toEqual({
      competition: one,
      teams: [
        { rosterId: '163386', ...teamImported },
        { rosterId: '179769', ...teamImported },
      ],
      participation: CORE.participation,
      trophyAwards: one,
      extraTrophyAwards: EXTRAS,
      sppAdjustments: SETTLED,
      era: 'Fourth era',
      plannedMatches: PLANNED,
    });
    expect(slugLookup.isImportedWithTeams).not.toHaveBeenCalled();
    expect(bracketFetch.fetchBracket).toHaveBeenCalledWith({
      tournamentSlug: 's30',
      errors: [],
      session,
    });
    expect(participantsBackfill.importRegisteredTeams).toHaveBeenCalledWith({
      tournamentSlug: 's30',
      categoryIds: [22308],
      era: 'Fourth era',
      session,
      fetchCache: anyFetchCache(),
    });
    expect(awardsFetch.fetchAwards).toHaveBeenCalledWith({
      tournamentSlug: 's30',
      errors: [],
      session,
      inscriptionTeams: INSCRIPTION_TEAMS,
    });
    expect(competitionImport.importCompetition).toHaveBeenCalledWith({
      tournament: {
        id: 18442,
        name: 'Säsong 30',
        slug: 's30',
        playoffPlaces: 6,
      },
      playedDates: BRACKET.playedDates,
      era: 'Fourth era',
      participantRosterIds: ['163386', '179769'],
      awards: [AWARD],
    });
  });

  it('fetches through a given session', async () => {
    const given = mock<TpFetchSession>();

    await service.importCompetition({
      tournamentSlug: 's30',
      era: 'Fourth era',
      session: given,
    });

    expect(fetcher.createSession).not.toHaveBeenCalled();
    expect(bracketFetch.fetchBracket).toHaveBeenCalledWith(
      expect.objectContaining({ session: given }),
    );
    expect(participantsBackfill.importRegisteredTeams).toHaveBeenCalledWith(
      expect.objectContaining({ session: given }),
    );
  });

  it('starts a fresh fetch cache for every import, even through one shared session', async () => {
    const given = mock<TpFetchSession>();
    const run = () =>
      service.importCompetition({
        tournamentSlug: 's30',
        era: 'Fourth era',
        session: given,
      });

    await run();
    await run();

    const [first, second] =
      participantsBackfill.importRegisteredTeams.mock.calls.map(
        ([options]) => options.fetchCache,
      );
    expect(first).toBeInstanceOf(TpFetchCache);
    expect(second).toBeInstanceOf(TpFetchCache);
    expect(second).not.toBe(first);
  });

  it('reports a bracket fetch failure and attempts nothing else', async () => {
    bracketFetch.fetchBracket.mockImplementation(({ errors }) => {
      errors.push(fetchFailure);
      return Promise.resolve(undefined);
    });

    await expect(importCompetition()).resolves.toEqual({
      competition: { success: false, imported: 0, errors: [fetchFailure] },
      teams: [],
      participation: nothing,
      trophyAwards: nothing,
      extraTrophyAwards: nothing,
      sppAdjustments: nothing,
      era: undefined,
    });
    expect(participantsBackfill.importRegisteredTeams).not.toHaveBeenCalled();
    expect(competitionImport.importCompetition).not.toHaveBeenCalled();
  });

  it('still imports the competition when the inscriptions fetch fails, with no teams and unknown awards', async () => {
    participantsBackfill.importRegisteredTeams.mockResolvedValue({
      rosterIds: undefined,
      inscriptionTeams: undefined,
      teams: [],
      errors: [fetchFailure],
    });
    competitionImport.importCompetition.mockResolvedValue({
      competition: one,
      participation: nothing,
      trophyAwards: nothing,
      competitionCreated: false,
      competitionId: 12,
    });

    const result = await importCompetition();

    expect(awardsFetch.fetchAwards).not.toHaveBeenCalled();
    expect(competitionImport.importCompetition).toHaveBeenCalledWith(
      expect.objectContaining({ participantRosterIds: [] }),
    );
    expect(
      defined(competitionImport.importCompetition.mock.calls[0]?.[0]).awards,
    ).toBeUndefined();
    expect(result.teams).toEqual([]);
    expect(result.participation).toEqual({
      success: false,
      imported: 0,
      errors: [fetchFailure],
    });
  });

  it('still imports the competition when the awards fetch fails, with unknown awards', async () => {
    awardsFetch.fetchAwards.mockImplementation(({ errors }) => {
      errors.push(fetchFailure);
      return Promise.resolve(undefined);
    });
    competitionImport.importCompetition.mockResolvedValue({
      ...CORE,
      trophyAwards: nothing,
    });

    const result = await importCompetition();

    expect(
      defined(competitionImport.importCompetition.mock.calls[0]?.[0]).awards,
    ).toBeUndefined();
    expect(result.trophyAwards).toEqual({
      success: false,
      imported: 0,
      errors: [fetchFailure],
    });
  });

  it('keeps going when a team cannot be imported, reporting it in teams', async () => {
    participantsBackfill.importRegisteredTeams.mockResolvedValue(
      registered(teamNotImported, teamImported),
    );

    const result = await importCompetition();

    expect(result.teams).toEqual([
      { rosterId: '163386', ...teamNotImported },
      { rosterId: '179769', ...teamImported },
    ]);
    expect(competitionImport.importCompetition).toHaveBeenCalledWith(
      expect.objectContaining({ participantRosterIds: ['163386', '179769'] }),
    );
  });

  it('catches an unexpected exception instead of throwing, keeping already-imported teams', async () => {
    competitionImport.importCompetition.mockRejectedValue(new Error('db down'));

    await expect(importCompetition()).resolves.toEqual({
      competition: {
        success: false,
        imported: 0,
        errors: [
          {
            item: { tournamentSlug: 's30' },
            message: 'Unexpected error importing competition s30: db down',
          },
        ],
      },
      teams: [
        { rosterId: '163386', ...teamImported },
        { rosterId: '179769', ...teamImported },
      ],
      participation: nothing,
      trophyAwards: nothing,
      extraTrophyAwards: nothing,
      sppAdjustments: nothing,
      era: undefined,
    });
  });

  it('stops at a TP block on the bracket instead of reporting it', async () => {
    const blocked = new TpBlockedError(new Date('2026-09-29T12:05:00Z'));
    bracketFetch.fetchBracket.mockRejectedValue(blocked);

    await expect(importCompetition()).rejects.toBe(blocked);
    expect(participantsBackfill.importRegisteredTeams).not.toHaveBeenCalled();
    expect(blocked.backfillInterrupted).toBeUndefined();
  });

  it('stops at a TP block while importing registered teams, importing no competition', async () => {
    const blocked = new TpBlockedError(new Date('2026-09-29T12:05:00Z'));
    participantsBackfill.importRegisteredTeams.mockRejectedValue(blocked);

    await expect(importCompetition()).rejects.toBe(blocked);
    expect(competitionImport.importCompetition).not.toHaveBeenCalled();
    expect(blocked.backfillInterrupted).toBeUndefined();
  });

  it('does not mark a block on the awards as interrupting a backfill', async () => {
    const blocked = new TpBlockedError(new Date('2026-09-29T12:05:00Z'));
    awardsFetch.fetchAwards.mockRejectedValue(blocked);

    await expect(importCompetition()).rejects.toBe(blocked);
    expect(blocked.backfillInterrupted).toBeUndefined();
  });

  describe('extra trophy awards', () => {
    it('computes the extra trophy awards of a finished competition', async () => {
      const result = await importCompetition();

      expect(extraTrophyAwards.computeExtras).toHaveBeenCalledWith({
        competitionId: 12,
        tournamentSlug: 's30',
      });
      expect(result.extraTrophyAwards).toEqual(EXTRAS);
    });

    it('computes nothing for a competition with no awards yet', async () => {
      awardsFetch.fetchAwards.mockResolvedValue([]);

      const result = await importCompetition();

      expect(extraTrophyAwards.computeExtras).not.toHaveBeenCalled();
      expect(result.extraTrophyAwards).toEqual(nothing);
    });

    it('computes nothing when the awards fetch failed', async () => {
      awardsFetch.fetchAwards.mockResolvedValue(undefined);

      const result = await importCompetition();

      expect(extraTrophyAwards.computeExtras).not.toHaveBeenCalled();
      expect(result.extraTrophyAwards).toEqual(nothing);
    });

    it('computes nothing when the competition itself was not imported', async () => {
      competitionImport.importCompetition.mockResolvedValue({
        competition: { success: false, imported: 0, errors: [fetchFailure] },
        participation: nothing,
        trophyAwards: nothing,
        competitionCreated: false,
        competitionId: undefined,
      });

      await importCompetition();

      expect(extraTrophyAwards.computeExtras).not.toHaveBeenCalled();
    });

    it('computes the extras after backfilling the matches', async () => {
      matchesBackfill.backfill.mockResolvedValue({
        result: CLEAN_MATCHES_BACKFILL,
        sppPlayers: [],
        eventFailedPlayerIds: [],
        awardsBlocked: false,
      });
      competitionImport.importCompetition.mockResolvedValue({
        ...CORE,
        competitionCreated: true,
      });

      await importCompetition();

      const [backfillOrder] = matchesBackfill.backfill.mock.invocationCallOrder;
      const extrasOrder = defined(
        extraTrophyAwards.computeExtras.mock.invocationCallOrder[0],
      );
      expect(backfillOrder).toBeLessThan(extrasOrder);
    });

    it('keeps an extras failure in its own stage', async () => {
      const failed: ImportResult = {
        success: false,
        imported: 0,
        errors: [{ item: 1, message: 'database down' }],
      };
      extraTrophyAwards.computeExtras.mockResolvedValue(failed);

      const result = await importCompetition();

      expect(result.extraTrophyAwards).toEqual(failed);
      expect(result.trophyAwards).toEqual(one);
      expect(result.competition).toEqual(one);
      expect(result.participation).toEqual(CORE.participation);
      expect(result.era).toBe('Fourth era');
    });

    it('computes nothing, recording one error, when the match backfill of this import blocks the awards', async () => {
      matchesBackfill.backfill.mockResolvedValue({
        result: MATCHES_BACKFILL,
        sppPlayers: [],
        eventFailedPlayerIds: [],
        awardsBlocked: true,
      });
      competitionImport.importCompetition.mockResolvedValue({
        ...CORE,
        competitionCreated: true,
      });

      const result = await importCompetition();

      expect(extraTrophyAwards.computeExtras).not.toHaveBeenCalled();
      expect(extraTrophyAwards.skippedForMissingMatches).toHaveBeenCalledWith(
        's30',
      );
      expect(result.extraTrophyAwards).toEqual(SKIPPED);
      expect(result.matchesBackfill).toEqual(MATCHES_BACKFILL);
      expect(result.competition).toEqual(one);
    });

    it('computes the extras when the backfill errors do not block the awards', async () => {
      competitionImport.importCompetition.mockResolvedValue({
        ...CORE,
        competitionCreated: true,
      });

      const result = await importCompetition();

      expect(result.matchesBackfill?.errors).toHaveLength(1);
      expect(extraTrophyAwards.computeExtras).toHaveBeenCalledTimes(1);
      expect(result.extraTrophyAwards).toEqual(EXTRAS);
    });

    it('computes the extras when the match backfill of this import was clean', async () => {
      matchesBackfill.backfill.mockResolvedValue({
        result: CLEAN_MATCHES_BACKFILL,
        sppPlayers: [],
        eventFailedPlayerIds: [],
        awardsBlocked: false,
      });
      competitionImport.importCompetition.mockResolvedValue({
        ...CORE,
        competitionCreated: true,
      });

      const result = await importCompetition();

      expect(extraTrophyAwards.computeExtras).toHaveBeenCalledTimes(1);
      expect(result.extraTrophyAwards).toEqual(EXTRAS);
    });

    it('computes the extras when no match backfill ran', async () => {
      const result = await importCompetition();

      expect(matchesBackfill.backfill).not.toHaveBeenCalled();
      expect(result.extraTrophyAwards).toEqual(EXTRAS);
    });
  });

  describe('SPP adjustments', () => {
    beforeEach(() => {
      participantsBackfill.importRegisteredTeams.mockResolvedValue(
        registered(
          { ...teamImported, sppPlayers: [FIRST_SPP] },
          { ...teamImported, sppPlayers: [SECOND_SPP] },
        ),
      );
    });

    it("settles every registered team's players after the match backfill", async () => {
      competitionImport.importCompetition.mockResolvedValue({
        ...CORE,
        competitionCreated: true,
      });

      const result = await importCompetition();

      expect(sppAdjustments.settle).toHaveBeenCalledWith(
        [FIRST_SPP, SECOND_SPP],
        { excludePlayerIds: [] },
      );
      expect(result.sppAdjustments).toEqual(SETTLED);
      const [matchesOrder] = matchesBackfill.backfill.mock.invocationCallOrder;
      const settleOrder = defined(
        sppAdjustments.settle.mock.invocationCallOrder[0],
      );
      expect(matchesOrder).toBeLessThan(settleOrder);
    });

    it("also settles the players of the backfilled matches' teams", async () => {
      matchesBackfill.backfill.mockResolvedValue({
        result: CLEAN_MATCHES_BACKFILL,
        sppPlayers: [BACKFILLED_SPP],
        eventFailedPlayerIds: [],
        awardsBlocked: false,
      });
      competitionImport.importCompetition.mockResolvedValue({
        ...CORE,
        competitionCreated: true,
      });

      await importCompetition();

      expect(sppAdjustments.settle).toHaveBeenCalledWith(
        [FIRST_SPP, SECOND_SPP, BACKFILLED_SPP],
        { excludePlayerIds: [] },
      );
    });

    it('leaves out the players of backfilled matches whose events failed to import, whichever source they came from', async () => {
      matchesBackfill.backfill.mockResolvedValue({
        result: CLEAN_MATCHES_BACKFILL,
        sppPlayers: [BACKFILLED_SPP],
        eventFailedPlayerIds: [FIRST_SPP.playerId, BACKFILLED_SPP.playerId],
        awardsBlocked: false,
      });
      competitionImport.importCompetition.mockResolvedValue({
        ...CORE,
        competitionCreated: true,
      });

      await importCompetition();

      expect(sppAdjustments.settle).toHaveBeenCalledWith(
        [FIRST_SPP, SECOND_SPP, BACKFILLED_SPP],
        { excludePlayerIds: [FIRST_SPP.playerId, BACKFILLED_SPP.playerId] },
      );
    });

    it('still settles the players when the match backfill reported errors', async () => {
      matchesBackfill.backfill.mockResolvedValue({
        result: MATCHES_BACKFILL,
        sppPlayers: [],
        eventFailedPlayerIds: [],
        awardsBlocked: false,
      });
      competitionImport.importCompetition.mockResolvedValue({
        ...CORE,
        competitionCreated: true,
      });

      const result = await importCompetition();

      expect(result.matchesBackfill?.errors).toHaveLength(1);
      expect(sppAdjustments.settle).toHaveBeenCalledWith(
        [FIRST_SPP, SECOND_SPP],
        { excludePlayerIds: [] },
      );
      expect(result.sppAdjustments).toEqual(SETTLED);
    });

    it('settles the registered teams even when no match backfill ran', async () => {
      const result = await importCompetition();

      expect(matchesBackfill.backfill).not.toHaveBeenCalled();
      expect(sppAdjustments.settle).toHaveBeenCalledWith(
        [FIRST_SPP, SECOND_SPP],
        { excludePlayerIds: [] },
      );
      expect(result.sppAdjustments).toEqual(SETTLED);
    });

    it('settles nothing when the competition itself was not imported', async () => {
      competitionImport.importCompetition.mockResolvedValue({
        ...CORE,
        competition: {
          success: false,
          imported: 0,
          errors: [{ item: 1, message: 'no group' }],
        },
      });

      const result = await importCompetition();

      expect(sppAdjustments.settle).not.toHaveBeenCalled();
      expect(result.sppAdjustments).toEqual(nothing);
    });

    it('settles nothing when the bracket fetch fails', async () => {
      bracketFetch.fetchBracket.mockResolvedValue(undefined);

      const result = await importCompetition();

      expect(sppAdjustments.settle).not.toHaveBeenCalled();
      expect(result.sppAdjustments).toEqual(nothing);
    });

    it('reports a failed settle in its own stage without failing the competition', async () => {
      const failed: ImportResult = {
        success: false,
        imported: 0,
        errors: [{ item: { playerIds: [501] }, message: 'database down' }],
      };
      sppAdjustments.settle.mockResolvedValue(failed);

      const result = await importCompetition();

      expect(result.competition).toEqual(one);
      expect(result.sppAdjustments).toEqual(failed);
    });
  });

  describe('without an explicit era', () => {
    const importWithoutEra = () =>
      service.importCompetition({
        tournamentSlug: 's30',
      });
    const noEraFailure = (message: string): ImportResult => ({
      success: false,
      imported: 0,
      errors: [{ item: { tournamentSlug: 's30' }, message }],
    });
    const NO_TEAM_ERA =
      'Could not resolve an era for competition s30: none of its registered teams was imported under an era. Pass an era explicitly.';
    const NO_REGISTERED_TEAMS =
      'Could not resolve an era for competition s30: no registered teams were found to resolve an era from. Pass an era explicitly.';

    it('imports each team without forcing an era, then imports the competition under the era they agree on', async () => {
      const result = await importWithoutEra();

      expect(
        defined(participantsBackfill.importRegisteredTeams.mock.calls[0]?.[0]),
      ).not.toHaveProperty('era');
      expect(competitionImport.importCompetition).toHaveBeenCalledWith(
        expect.objectContaining({ era: 'Fourth era' }),
      );
      expect(result.era).toBe('Fourth era');
      expect(result.competition).toEqual(one);
    });

    it('ignores a team that resolved no era when the others agree', async () => {
      participantsBackfill.importRegisteredTeams.mockResolvedValue(
        registered(teamNotImported, teamImported),
      );

      const result = await importWithoutEra();

      expect(competitionImport.importCompetition).toHaveBeenCalledWith(
        expect.objectContaining({ era: 'Fourth era' }),
      );
      expect(result.era).toBe('Fourth era');
    });

    it('fails the competition stage when the teams resolved different eras, keeping the teams', async () => {
      const fifthEraTeam = { ...teamImported, era: 'Fifth era' };
      participantsBackfill.importRegisteredTeams.mockResolvedValue(
        registered(teamImported, fifthEraTeam),
      );

      await expect(importWithoutEra()).resolves.toEqual({
        competition: noEraFailure(
          'Could not resolve an era for competition s30: its registered teams were imported under different eras (Fourth era, Fifth era). Pass an era explicitly.',
        ),
        teams: [
          { rosterId: '163386', ...teamImported },
          { rosterId: '179769', ...fifthEraTeam },
        ],
        participation: nothing,
        trophyAwards: nothing,
        extraTrophyAwards: nothing,
        sppAdjustments: nothing,
        era: undefined,
      });
      expect(awardsFetch.fetchAwards).not.toHaveBeenCalled();
      expect(competitionImport.importCompetition).not.toHaveBeenCalled();
    });

    it('fails the competition stage when no team resolved an era', async () => {
      participantsBackfill.importRegisteredTeams.mockResolvedValue(
        registered(teamNotImported, teamNotImported),
      );

      const result = await importWithoutEra();

      expect(result.competition).toEqual(noEraFailure(NO_TEAM_ERA));
      expect(result.teams).toHaveLength(2);
      expect(competitionImport.importCompetition).not.toHaveBeenCalled();
    });

    it('fails the competition stage when the competition has no registered teams', async () => {
      participantsBackfill.importRegisteredTeams.mockResolvedValue({
        rosterIds: [],
        inscriptionTeams: [],
        teams: [],
        errors: [],
      });

      const result = await importWithoutEra();

      expect(result.competition).toEqual(noEraFailure(NO_REGISTERED_TEAMS));
      expect(result.era).toBeUndefined();
    });

    it('keeps an inscriptions fetch failure in participation when it leaves no era to resolve', async () => {
      participantsBackfill.importRegisteredTeams.mockResolvedValue({
        rosterIds: undefined,
        inscriptionTeams: undefined,
        teams: [],
        errors: [fetchFailure],
      });

      const result = await importWithoutEra();

      expect(result.participation).toEqual({
        success: false,
        imported: 0,
        errors: [fetchFailure],
      });
      expect(result.competition).toEqual(noEraFailure(NO_REGISTERED_TEAMS));
      expect(competitionImport.importCompetition).not.toHaveBeenCalled();
    });
  });

  describe('match backfill', () => {
    const importForced = () =>
      service.importCompetition({
        tournamentSlug: 's30',
        era: 'Fourth era',
        forceMatchBackfill: true,
      });

    it('passes its progress listener to the registered-teams import and the match backfill', async () => {
      const onProgress = vi.fn<(progress: TpImportProgress) => void>();

      await service.importCompetition({
        tournamentSlug: 's30',
        era: 'Fourth era',
        forceMatchBackfill: true,
        onProgress,
      });

      expect(participantsBackfill.importRegisteredTeams).toHaveBeenCalledWith(
        expect.objectContaining({ onProgress }),
      );
      expect(matchesBackfill.backfill).toHaveBeenCalledWith(
        expect.objectContaining({ onProgress }),
      );
    });

    it('backfills no match of a competition that was already imported', async () => {
      const result = await importCompetition();

      expect(matchesBackfill.backfill).not.toHaveBeenCalled();
      expect(result).not.toHaveProperty('matchesBackfill');
    });

    it("backfills every completed match of a newly created competition, under its era, through the import's session", async () => {
      competitionImport.importCompetition.mockResolvedValue({
        ...CORE,
        competitionCreated: true,
      });

      const result = await importCompetition();

      expect(matchesBackfill.backfill).toHaveBeenCalledWith({
        tournamentSlug: 's30',
        era: 'Fourth era',
        session,
        bracket: BRACKET,
        fetchCache: anyFetchCache(),
      });
      expect(result.matchesBackfill).toEqual(MATCHES_BACKFILL);
      expect(result.competition).toEqual(one);
    });

    it('shares one fetch cache between the registered teams and the match backfill', async () => {
      competitionImport.importCompetition.mockResolvedValue({
        ...CORE,
        competitionCreated: true,
      });

      await importCompetition();

      const teamsFetchCache = defined(
        participantsBackfill.importRegisteredTeams.mock.calls[0]?.[0],
      ).fetchCache;
      expect(teamsFetchCache).toBeInstanceOf(TpFetchCache);
      expect(matchesBackfill.backfill.mock.calls[0]?.[0].fetchCache).toBe(
        teamsFetchCache,
      );
    });

    it('backfills the matches of an already-imported competition when forced', async () => {
      const result = await importForced();

      expect(matchesBackfill.backfill).toHaveBeenCalledTimes(1);
      expect(result.matchesBackfill).toEqual(MATCHES_BACKFILL);
    });

    it('backfills under the era the teams agreed on when none is given', async () => {
      competitionImport.importCompetition.mockResolvedValue({
        ...CORE,
        competitionCreated: true,
      });

      await service.importCompetition({
        tournamentSlug: 's30',
      });

      expect(matchesBackfill.backfill).toHaveBeenCalledWith(
        expect.objectContaining({ era: 'Fourth era' }),
      );
    });

    it('marks a block while backfilling a newly created competition as interrupting the backfill', async () => {
      competitionImport.importCompetition.mockResolvedValue({
        ...CORE,
        competitionCreated: true,
      });
      const blocked = new TpBlockedError(new Date('2026-09-29T12:05:00Z'));
      matchesBackfill.backfill.mockRejectedValue(blocked);

      await expect(importCompetition()).rejects.toBe(blocked);
      expect(blocked.backfillInterrupted).toBe(true);
    });

    it("marks a block during an existing competition's forced backfill as interrupting it", async () => {
      const blocked = new TpBlockedError(new Date('2026-09-29T12:05:00Z'));
      matchesBackfill.backfill.mockRejectedValue(blocked);

      await expect(importForced()).rejects.toBe(blocked);
      expect(blocked.backfillInterrupted).toBe(true);
    });

    it('backfills no match when the competition itself was not imported, even when forced', async () => {
      competitionImport.importCompetition.mockResolvedValue({
        competition: { success: false, imported: 0, errors: [fetchFailure] },
        participation: nothing,
        trophyAwards: nothing,
        competitionCreated: false,
        competitionId: undefined,
      });

      const result = await importForced();

      expect(matchesBackfill.backfill).not.toHaveBeenCalled();
      expect(result).not.toHaveProperty('matchesBackfill');
    });
  });

  describe('the matches to nominate from', () => {
    const IDS = [71, 73];

    beforeEach(() => {
      matchesBackfill.backfill.mockResolvedValue({
        result: CLEAN_MATCHES_BACKFILL,
        sppPlayers: [],
        eventFailedPlayerIds: [],
        awardsBlocked: false,
        matchIdsToNominateFrom: IDS,
      });
    });

    const newCompetition = () =>
      competitionImport.importCompetition.mockResolvedValue({
        ...CORE,
        competitionCreated: true,
      });
    const completedPlannedMatches = () =>
      plannedMatches.completedMatchIds.mockResolvedValue(new Set(['1']));

    it.each([
      ['a full backfill', newCompetition],
      ['completing planned matches', completedPlannedMatches],
    ])('are those of %s', async (_source, arrange) => {
      arrange();

      const result = await importCompetition();

      expect(result.matchIdsToNominateFrom).toEqual(IDS);
    });

    it.each([
      ['a full backfill', newCompetition],
      ['completing planned matches', completedPlannedMatches],
    ])('are kept when a step after %s throws', async (_source, arrange) => {
      arrange();
      sppAdjustments.settle.mockRejectedValue(new Error('db down'));

      const result = await importCompetition();

      expect(result.competition.success).toBe(false);
      expect(result.matchIdsToNominateFrom).toEqual(IDS);
    });

    it('are left out when no match was backfilled', async () => {
      expect(await importCompetition()).not.toHaveProperty(
        'matchIdsToNominateFrom',
      );
    });
  });

  describe('planned matches', () => {
    it('stores them when re-importing an existing competition, without a backfill', async () => {
      const result = await importCompetition();

      expect(plannedMatches.syncPlannedMatches).toHaveBeenCalledWith({
        bracket: BRACKET,
        competitionId: 12,
        tournamentSlug: 's30',
      });
      expect(result.plannedMatches).toEqual(PLANNED);
      expect(matchesBackfill.backfill).not.toHaveBeenCalled();
    });

    it('stores them before backfilling a new competition, which backfills every completed match', async () => {
      competitionImport.importCompetition.mockResolvedValue({
        ...CORE,
        competitionCreated: true,
      });

      const result = await importCompetition();

      expect(result.plannedMatches).toEqual(PLANNED);
      const [plannedOrder] =
        plannedMatches.syncPlannedMatches.mock.invocationCallOrder;
      const backfillOrder = defined(
        matchesBackfill.backfill.mock.invocationCallOrder[0],
      );
      expect(plannedOrder).toBeLessThan(backfillOrder);
      expect(plannedMatches.completedMatchIds).not.toHaveBeenCalled();
      expect(
        defined(matchesBackfill.backfill.mock.calls[0]?.[0]).onlyMatchIds,
      ).toBeUndefined();
    });

    it('stores none when the competition itself was not imported', async () => {
      competitionImport.importCompetition.mockResolvedValue({
        competition: { success: false, imported: 0, errors: [fetchFailure] },
        participation: nothing,
        trophyAwards: nothing,
        competitionCreated: false,
        competitionId: undefined,
      });

      const result = await importCompetition();

      expect(plannedMatches.syncPlannedMatches).not.toHaveBeenCalled();
      expect(plannedMatches.completedMatchIds).not.toHaveBeenCalled();
      expect(result).not.toHaveProperty('plannedMatches');
    });

    it('imports only the stored planned matches TP now shows as played, and settles their players', async () => {
      const completed = new Set(['1']);
      plannedMatches.completedMatchIds.mockResolvedValue(completed);
      matchesBackfill.backfill.mockResolvedValue({
        result: CLEAN_MATCHES_BACKFILL,
        sppPlayers: [BACKFILLED_SPP],
        eventFailedPlayerIds: [],
        awardsBlocked: false,
      });

      const result = await importCompetition();

      expect(plannedMatches.completedMatchIds).toHaveBeenCalledWith({
        bracket: BRACKET,
        competitionId: 12,
      });
      expect(matchesBackfill.backfill).toHaveBeenCalledWith({
        tournamentSlug: 's30',
        era: 'Fourth era',
        session,
        bracket: BRACKET,
        fetchCache: anyFetchCache(),
        onlyMatchIds: completed,
      });
      expect(result.matchesBackfill).toEqual(CLEAN_MATCHES_BACKFILL);
      expect(sppAdjustments.settle).toHaveBeenCalledWith([BACKFILLED_SPP], {
        excludePlayerIds: [],
      });
    });

    it('keeps the report, skipping the extras, when looking up the completed planned matches fails', async () => {
      plannedMatches.completedMatchIds.mockRejectedValue(
        new Error('database down'),
      );

      const result = await importCompetition();

      expect(result.competition).toEqual(one);
      expect(result.plannedMatches).toEqual({
        success: false,
        imported: PLANNED.imported,
        removed: PLANNED.removed,
        errors: [
          ...PLANNED.errors,
          {
            item: { tournamentSlug: 's30' },
            message:
              'Unexpected error finding the planned matches since played of competition s30: database down',
          },
        ],
      });
      expect(matchesBackfill.backfill).not.toHaveBeenCalled();
      expect(extraTrophyAwards.computeExtras).not.toHaveBeenCalled();
      expect(result.extraTrophyAwards).toEqual(SKIPPED);
      expect(result.sppAdjustments).toEqual(SETTLED);
    });

    it('rethrows a block met while looking up the completed planned matches', async () => {
      const blocked = new TpBlockedError(new Date('2026-09-29T12:05:00Z'));
      plannedMatches.completedMatchIds.mockRejectedValue(blocked);

      await expect(importCompetition()).rejects.toBe(blocked);
    });

    it('does not mark a block while completing planned matches as interrupting a backfill', async () => {
      plannedMatches.completedMatchIds.mockResolvedValue(new Set(['1']));
      const blocked = new TpBlockedError(new Date('2026-09-29T12:05:00Z'));
      matchesBackfill.backfill.mockRejectedValue(blocked);

      await expect(importCompetition()).rejects.toBe(blocked);
      expect(blocked.backfillInterrupted).not.toBe(true);
    });
  });
});
