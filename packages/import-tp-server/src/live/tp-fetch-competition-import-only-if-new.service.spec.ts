import type { ImportResult } from '@blood-bowl-tracker/api-contract';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import { TpFetcherService } from '@blood-bowl-tracker/scrape-tp';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { TpCompetitionImportService } from '../competition/tp-competition-import.service';
import { TpCompetitionSlugLookupService } from '../competition/tp-competition-slug-lookup.service';
import { TpAwardsFetchService } from './tp-awards-fetch.service';
import type { TpBracket } from './tp-bracket-fetch.service';
import { TpBracketFetchService } from './tp-bracket-fetch.service';
import { TpCompetitionMatchesBackfillService } from './tp-competition-matches-backfill.service';
import type { TpRegisteredTeamsImport } from './tp-competition-participants-backfill.service';
import { TpCompetitionParticipantsBackfillService } from './tp-competition-participants-backfill.service';
import { TpExtraTrophyAwardsService } from './tp-extra-trophy-awards.service';
import { TpFetchCompetitionImportService } from './tp-fetch-competition-import.service';
import type { TpFetchTeamImportResult } from './tp-fetch-team-import.service';
import { TpPlannedMatchesImportService } from './tp-planned-matches-import.service';
import { TpSppAdjustmentsService } from './tp-spp-adjustments.service';

const nothing: ImportResult = { success: true, imported: 0, errors: [] };
const one: ImportResult = { success: true, imported: 1, errors: [] };
const BRACKET: TpBracket = {
  tournament: {
    id: 18443,
    name: 'Säsong 31',
    ruleSet: 25,
    phases: [],
    categoryIds: [22309],
  },
  matches: [],
  unplayedMatches: [],
  playedDates: [],
  complete: true,
  stagesUncertain: false,
  fetchStartedAt: new Date('2026-12-22T10:00:00Z'),
};
const NONE_REGISTERED: TpRegisteredTeamsImport = {
  rosterIds: [],
  inscriptionTeams: [],
  teams: [],
  errors: [],
};
const teamWithEra = (era: string | undefined): TpFetchTeamImportResult => ({
  team: one,
  players: one,
  era,
  teamEra: era === undefined ? undefined : { id: 31, eraId: 40 },
  sppPlayers: [],
});

describe('TpFetchCompetitionImportService with onlyIfNew', () => {
  let service: TpFetchCompetitionImportService;
  let fetcher: MockProxy<TpFetcherService>;
  let bracketFetch: MockProxy<TpBracketFetchService>;
  let awardsFetch: MockProxy<TpAwardsFetchService>;
  let participantsBackfill: MockProxy<TpCompetitionParticipantsBackfillService>;
  let competitionImport: MockProxy<TpCompetitionImportService>;
  let matchesBackfill: MockProxy<TpCompetitionMatchesBackfillService>;
  let sppAdjustments: MockProxy<TpSppAdjustmentsService>;
  let plannedMatches: MockProxy<TpPlannedMatchesImportService>;
  let slugLookup: MockProxy<TpCompetitionSlugLookupService>;

  beforeEach(async () => {
    fetcher = mock<TpFetcherService>();
    fetcher.createSession.mockReturnValue(mock<TpFetchSession>());
    bracketFetch = mock<TpBracketFetchService>();
    bracketFetch.fetchBracket.mockResolvedValue(BRACKET);
    awardsFetch = mock<TpAwardsFetchService>();
    awardsFetch.fetchAwards.mockResolvedValue([]);
    participantsBackfill = mock<TpCompetitionParticipantsBackfillService>();
    participantsBackfill.importRegisteredTeams.mockResolvedValue(
      NONE_REGISTERED,
    );
    competitionImport = mock<TpCompetitionImportService>();
    matchesBackfill = mock<TpCompetitionMatchesBackfillService>();
    matchesBackfill.backfill.mockResolvedValue({
      result: nothing,
      sppPlayers: [],
      eventFailedPlayerIds: [],
      awardsBlocked: false,
    });
    sppAdjustments = mock<TpSppAdjustmentsService>();
    sppAdjustments.settle.mockResolvedValue(nothing);
    slugLookup = mock<TpCompetitionSlugLookupService>();
    slugLookup.isImportedWithTeams.mockResolvedValue(false);
    plannedMatches = mock<TpPlannedMatchesImportService>();
    plannedMatches.syncPlannedMatches.mockResolvedValue({
      ...nothing,
      removed: 0,
    });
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
        {
          provide: TpExtraTrophyAwardsService,
          useValue: mock<TpExtraTrophyAwardsService>(),
        },
        { provide: TpSppAdjustmentsService, useValue: sppAdjustments },
        { provide: TpCompetitionSlugLookupService, useValue: slugLookup },
      ],
    }).compile();
    service = moduleRef.get(TpFetchCompetitionImportService);
  });

  const importIfNew = () =>
    service.importCompetition({
      tournamentSlug: 's31',
      onlyIfNew: true,
    });

  it('reports a competition already imported with teams as skipped, without any TP request', async () => {
    slugLookup.isImportedWithTeams.mockResolvedValue(true);

    await expect(importIfNew()).resolves.toEqual({
      competition: nothing,
      teams: [],
      participation: nothing,
      trophyAwards: nothing,
      extraTrophyAwards: nothing,
      sppAdjustments: nothing,
      era: undefined,
      skipped: 'already-imported',
    });
    expect(slugLookup.isImportedWithTeams).toHaveBeenCalledWith({
      tournamentSlug: 's31',
    });
    expect(fetcher.createSession).not.toHaveBeenCalled();
    expect(bracketFetch.fetchBracket).not.toHaveBeenCalled();
  });

  it('defers a new competition with no registered teams yet, keeping the reason in its competition stage', async () => {
    const result = await importIfNew();

    expect(result.skipped).toBe('deferred');
    expect(result.competition.imported).toBe(0);
    expect(result.competition.errors).toEqual([
      {
        item: { tournamentSlug: 's31' },
        message:
          'Could not resolve an era for competition s31: no registered teams were found to resolve an era from. Pass an era explicitly.',
      },
    ]);
    expect(competitionImport.importCompetition).not.toHaveBeenCalled();
  });

  it('does not defer when the registered teams disagree on the era', async () => {
    participantsBackfill.importRegisteredTeams.mockResolvedValue({
      rosterIds: ['1', '2'],
      inscriptionTeams: [],
      teams: [
        { rosterId: '1', ...teamWithEra('Fourth era') },
        { rosterId: '2', ...teamWithEra('Third era') },
      ],
      errors: [],
    });

    const result = await importIfNew();

    expect(result.skipped).toBeUndefined();
    expect(result.competition.errors).toHaveLength(1);
  });

  it('does not defer when the registered teams resolved no era', async () => {
    participantsBackfill.importRegisteredTeams.mockResolvedValue({
      rosterIds: ['1'],
      inscriptionTeams: [],
      teams: [{ rosterId: '1', ...teamWithEra(undefined) }],
      errors: [],
    });

    const result = await importIfNew();

    expect(result.skipped).toBeUndefined();
    expect(result.competition.errors).toHaveLength(1);
  });

  it('does not defer when the inscriptions fetch failed', async () => {
    participantsBackfill.importRegisteredTeams.mockResolvedValue({
      rosterIds: undefined,
      inscriptionTeams: undefined,
      teams: [],
      errors: [{ item: 1, message: 'status 500' }],
    });

    const result = await importIfNew();

    expect(result.skipped).toBeUndefined();
  });

  it('does not defer a competition with no registered teams without onlyIfNew', async () => {
    const result = await service.importCompetition({
      tournamentSlug: 's31',
    });

    expect(result.skipped).toBeUndefined();
    expect(slugLookup.isImportedWithTeams).not.toHaveBeenCalled();
  });

  it('runs the normal import for a competition that is stored but has no teams yet', async () => {
    slugLookup.isImportedWithTeams.mockResolvedValue(false);
    participantsBackfill.importRegisteredTeams.mockResolvedValue({
      rosterIds: ['1'],
      inscriptionTeams: [],
      teams: [{ rosterId: '1', ...teamWithEra('Fourth era') }],
      errors: [],
    });
    competitionImport.importCompetition.mockResolvedValue({
      competition: one,
      participation: one,
      trophyAwards: nothing,
      competitionCreated: false,
      competitionId: 13,
    });

    const result = await importIfNew();

    expect(result.skipped).toBeUndefined();
    expect(bracketFetch.fetchBracket).toHaveBeenCalled();
    expect(competitionImport.importCompetition).toHaveBeenCalled();
  });

  it('runs the normal import for a competition never imported', async () => {
    participantsBackfill.importRegisteredTeams.mockResolvedValue({
      rosterIds: ['1'],
      inscriptionTeams: [],
      teams: [{ rosterId: '1', ...teamWithEra('Fourth era') }],
      errors: [],
    });
    competitionImport.importCompetition.mockResolvedValue({
      competition: one,
      participation: one,
      trophyAwards: nothing,
      competitionCreated: true,
      competitionId: 13,
    });

    const result = await importIfNew();

    expect(result.skipped).toBeUndefined();
    expect(result.era).toBe('Fourth era');
    expect(competitionImport.importCompetition).toHaveBeenCalledWith(
      expect.objectContaining({
        tournament: { id: 18443, name: 'Säsong 31', slug: 's31' },
        era: 'Fourth era',
      }),
    );
  });

  it('turns a failed lookup into an unexpected-error result instead of rejecting', async () => {
    slugLookup.isImportedWithTeams.mockRejectedValue(new Error('db down'));

    const result = await importIfNew();

    expect(result.skipped).toBeUndefined();
    expect(result.competition.errors).toEqual([
      {
        item: { tournamentSlug: 's31' },
        message: 'Unexpected error importing competition s31: db down',
      },
    ]);
  });
});
