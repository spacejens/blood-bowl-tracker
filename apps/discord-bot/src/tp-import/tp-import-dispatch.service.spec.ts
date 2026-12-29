import type { ImportResult } from '@blood-bowl-tracker/api-contract';
import { GameEventOriginContextService } from '@blood-bowl-tracker/game-events';
import type {
  TpFetchCompetitionImportResult,
  TpFetchMatchImportResult,
  TpFetchMatchTeamsImportResult,
  TpFetchOfficialTeamsImportResult,
  TpFetchTeamImportResult,
  TpImportProgress,
} from '@blood-bowl-tracker/import-tp-server';
import {
  TpFetchCompetitionImportService,
  TpFetchMatchImportService,
  TpFetchMatchTeamsImportService,
  TpFetchOfficialTeamsImportService,
  TpFetchTeamImportService,
} from '@blood-bowl-tracker/import-tp-server';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { NominationImportService } from '../nominations/nomination-import.service';
import type { TpImportTarget } from './tp-import-dispatch.service';
import { TpImportDispatchService } from './tp-import-dispatch.service';

const one: ImportResult = { success: true, imported: 1, errors: [] };
const TEAM_RESULT: TpFetchTeamImportResult = {
  team: one,
  players: one,
  era: 'Fourth era',
  teamEra: { id: 31, eraId: 40 },
  sppPlayers: [],
};
const COMPETITION_RESULT: TpFetchCompetitionImportResult = {
  competition: one,
  teams: [],
  participation: one,
  trophyAwards: one,
  extraTrophyAwards: one,
  sppAdjustments: one,
  era: 'Fourth era',
};
const MATCH_RESULT: TpFetchMatchImportResult = {
  competition: one,
  homeTeam: TEAM_RESULT,
  awayTeam: TEAM_RESULT,
  starPlayerHires: one,
  match: one,
  participation: one,
  events: one,
  outcome: one,
  sppAdjustments: one,
};
const MATCH_TEAMS_RESULT: TpFetchMatchTeamsImportResult = {
  match: { success: true, imported: 0, errors: [] },
  homeTeam: TEAM_RESULT,
  awayTeam: TEAM_RESULT,
};
const OFFICIAL_TEAMS_RESULT: TpFetchOfficialTeamsImportResult = {
  rulesSets: [],
};

describe('TpImportDispatchService', () => {
  let service: TpImportDispatchService;
  let competitionImport: MockProxy<TpFetchCompetitionImportService>;
  let matchImport: MockProxy<TpFetchMatchImportService>;
  let matchTeamsImport: MockProxy<TpFetchMatchTeamsImportService>;
  let teamImport: MockProxy<TpFetchTeamImportService>;
  let officialTeamsImport: MockProxy<TpFetchOfficialTeamsImportService>;
  let originContext: MockProxy<GameEventOriginContextService>;
  let nominations: MockProxy<NominationImportService>;

  beforeEach(async () => {
    nominations = mock<NominationImportService>();
    competitionImport = mock<TpFetchCompetitionImportService>();
    matchImport = mock<TpFetchMatchImportService>();
    matchTeamsImport = mock<TpFetchMatchTeamsImportService>();
    teamImport = mock<TpFetchTeamImportService>();
    officialTeamsImport = mock<TpFetchOfficialTeamsImportService>();
    originContext = mock<GameEventOriginContextService>();
    originContext.run.mockImplementation((_origin, work) => work());
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpImportDispatchService,
        {
          provide: TpFetchCompetitionImportService,
          useValue: competitionImport,
        },
        { provide: TpFetchMatchImportService, useValue: matchImport },
        { provide: TpFetchMatchTeamsImportService, useValue: matchTeamsImport },
        { provide: TpFetchTeamImportService, useValue: teamImport },
        {
          provide: TpFetchOfficialTeamsImportService,
          useValue: officialTeamsImport,
        },
        { provide: GameEventOriginContextService, useValue: originContext },
        { provide: NominationImportService, useValue: nominations },
      ],
    }).compile();
    service = moduleRef.get(TpImportDispatchService);
  });

  it('runs the import inside the tp-live game event origin', async () => {
    let insideOrigin = false;
    originContext.run.mockImplementation(async (_origin, work) => {
      insideOrigin = true;
      try {
        return await work();
      } finally {
        insideOrigin = false;
      }
    });
    let importedInside: boolean | undefined;
    competitionImport.importCompetition.mockImplementation(() => {
      importedInside = insideOrigin;
      return Promise.resolve(COMPETITION_RESULT);
    });

    await service.dispatch({
      page: { kind: 'competition', tournamentSlug: 's30' },
    });

    expect(originContext.run).toHaveBeenCalledWith(
      'tp-live',
      expect.any(Function),
    );
    expect(importedInside).toBe(true);
  });

  it('imports a competition page under the given era and the TP external system', async () => {
    competitionImport.importCompetition.mockResolvedValue(COMPETITION_RESULT);

    await expect(
      service.dispatch({
        page: { kind: 'competition', tournamentSlug: 's30' },
        era: 'Fourth era',
      }),
    ).resolves.toEqual({
      kind: 'competition',
      tournamentSlug: 's30',
      result: COMPETITION_RESULT,
    });
    expect(competitionImport.importCompetition).toHaveBeenCalledWith({
      tournamentSlug: 's30',
      era: 'Fourth era',
      forceMatchBackfill: false,
    });
  });

  it('leaves the era to auto-resolution when none is given', async () => {
    competitionImport.importCompetition.mockResolvedValue(COMPETITION_RESULT);

    await service.dispatch({
      page: { kind: 'competition', tournamentSlug: 's30' },
    });

    expect(competitionImport.importCompetition).toHaveBeenCalledWith({
      tournamentSlug: 's30',
      forceMatchBackfill: false,
    });
  });

  it('imports a new competition only if it was never imported', async () => {
    competitionImport.importCompetition.mockResolvedValue(COMPETITION_RESULT);

    await expect(
      service.dispatch({
        page: { kind: 'newCompetition', tournamentSlug: 's31' },
      }),
    ).resolves.toEqual({
      kind: 'competition',
      tournamentSlug: 's31',
      result: COMPETITION_RESULT,
    });
    expect(competitionImport.importCompetition).toHaveBeenCalledWith({
      tournamentSlug: 's31',
      onlyIfNew: true,
      forceMatchBackfill: false,
    });
  });

  it('drops onlyIfNew when a new competition import must redo its interrupted backfill', async () => {
    competitionImport.importCompetition.mockResolvedValue(COMPETITION_RESULT);

    await service.dispatch({
      page: { kind: 'newCompetition', tournamentSlug: 's31' },
      forceMatchBackfill: true,
    });

    expect(competitionImport.importCompetition).toHaveBeenCalledWith(
      expect.objectContaining({ onlyIfNew: false, forceMatchBackfill: true }),
    );
  });

  it("imports a competition's scores page as that competition, forcing its matches to be backfilled", async () => {
    competitionImport.importCompetition.mockResolvedValue(COMPETITION_RESULT);

    await expect(
      service.dispatch({
        page: { kind: 'competitionScores', tournamentSlug: 's30' },
        era: 'Fourth era',
      }),
    ).resolves.toEqual({
      kind: 'competition',
      tournamentSlug: 's30',
      result: COMPETITION_RESULT,
    });
    expect(competitionImport.importCompetition).toHaveBeenCalledWith({
      tournamentSlug: 's30',
      era: 'Fourth era',
      forceMatchBackfill: true,
    });
  });

  it('passes the progress listener to a competition import', async () => {
    const onProgress = vi.fn<(progress: TpImportProgress) => void>();
    competitionImport.importCompetition.mockResolvedValue(COMPETITION_RESULT);

    await service.dispatch({
      page: { kind: 'competition', tournamentSlug: 's30' },
      onProgress,
    });

    expect(competitionImport.importCompetition).toHaveBeenCalledWith(
      expect.objectContaining({ onProgress }),
    );
  });

  it('passes the progress listener to a match import', async () => {
    const onProgress = vi.fn<(progress: TpImportProgress) => void>();
    matchImport.importMatch.mockResolvedValue(MATCH_RESULT);

    await service.dispatch({
      page: { kind: 'match', tournamentSlug: 's30', matchId: '576264' },
      onProgress,
    });

    expect(matchImport.importMatch).toHaveBeenCalledWith(
      expect.objectContaining({ onProgress }),
    );
  });

  it('imports a match page', async () => {
    matchImport.importMatch.mockResolvedValue(MATCH_RESULT);

    await expect(
      service.dispatch({
        page: { kind: 'match', tournamentSlug: 's30', matchId: '576264' },
        era: 'Fourth era',
      }),
    ).resolves.toEqual({
      kind: 'match',
      tournamentSlug: 's30',
      matchId: '576264',
      result: MATCH_RESULT,
    });
    expect(matchImport.importMatch).toHaveBeenCalledWith({
      matchId: '576264',
      tournamentSlug: 's30',
      era: 'Fourth era',
    });
  });

  it('accepts an unplayed match only when the match target says so', async () => {
    matchImport.importMatch.mockResolvedValue(MATCH_RESULT);
    const page = {
      kind: 'match',
      tournamentSlug: 's30',
      matchId: '576264',
    } as const;

    await service.dispatch({ page: { ...page, acceptUnplayed: true } });
    await service.dispatch({ page });

    const [accepting] = defined(matchImport.importMatch.mock.calls[0]);
    const [refusing] = defined(matchImport.importMatch.mock.calls[1]);
    expect(accepting.acceptUnplayed).toBe(true);
    expect(refusing.acceptUnplayed).toBeUndefined();
  });

  it('imports a UUID match page by its UUID', async () => {
    const matchId = '400a295c-6de6-4f14-bea8-422dfd85cf4e';
    matchImport.importMatch.mockResolvedValue(MATCH_RESULT);

    await expect(
      service.dispatch({
        page: { kind: 'match', tournamentSlug: 'ogretoberfest-14', matchId },
      }),
    ).resolves.toEqual({
      kind: 'match',
      tournamentSlug: 'ogretoberfest-14',
      matchId,
      result: MATCH_RESULT,
    });
    expect(matchImport.importMatch).toHaveBeenCalledWith(
      expect.objectContaining({ matchId }),
    );
  });

  it('passes forceMatchBackfill on to a match import', async () => {
    matchImport.importMatch.mockResolvedValue(MATCH_RESULT);

    await service.dispatch({
      page: { kind: 'match', tournamentSlug: 's30', matchId: '576264' },
      forceMatchBackfill: true,
    });

    expect(matchImport.importMatch).toHaveBeenCalledWith({
      matchId: '576264',
      tournamentSlug: 's30',
      era: undefined,
      forceMatchBackfill: true,
    });
  });

  it('forces the matches of a plain competition page to be backfilled when asked to', async () => {
    competitionImport.importCompetition.mockResolvedValue(COMPETITION_RESULT);

    await service.dispatch({
      page: { kind: 'competition', tournamentSlug: 's30' },
      forceMatchBackfill: true,
    });

    expect(competitionImport.importCompetition).toHaveBeenCalledWith({
      tournamentSlug: 's30',
      era: undefined,
      forceMatchBackfill: true,
    });
  });

  it("imports a match's teams without the match itself", async () => {
    matchTeamsImport.importMatchTeams.mockResolvedValue(MATCH_TEAMS_RESULT);

    await expect(
      service.dispatch({
        page: { kind: 'matchTeams', tournamentSlug: 's31', matchId: '670570' },
      }),
    ).resolves.toEqual({
      kind: 'matchTeams',
      tournamentSlug: 's31',
      matchId: '670570',
      result: MATCH_TEAMS_RESULT,
    });
    expect(matchTeamsImport.importMatchTeams).toHaveBeenCalledWith({
      matchId: '670570',
      tournamentSlug: 's31',
      era: undefined,
    });
    expect(matchImport.importMatch).not.toHaveBeenCalled();
  });

  it('imports a roster page', async () => {
    teamImport.importTeam.mockResolvedValue(TEAM_RESULT);

    await expect(
      service.dispatch({ page: { kind: 'roster', rosterId: '163386' } }),
    ).resolves.toEqual({
      kind: 'roster',
      rosterId: '163386',
      result: TEAM_RESULT,
    });
    expect(teamImport.importTeam).toHaveBeenCalledWith({
      rosterId: '163386',
      era: undefined,
    });
  });

  it('imports the official teams page for every rules set, ignoring any era', async () => {
    officialTeamsImport.importOfficialTeams.mockResolvedValue(
      OFFICIAL_TEAMS_RESULT,
    );

    await expect(
      service.dispatch({ page: { kind: 'officialTeams' }, era: 'Fourth era' }),
    ).resolves.toEqual({
      kind: 'officialTeams',
      result: OFFICIAL_TEAMS_RESULT,
    });
    expect(officialTeamsImport.importOfficialTeams).toHaveBeenCalledWith();
  });

  it.each<TpImportTarget>([
    { kind: 'competition', tournamentSlug: 's30' },
    { kind: 'competitionScores', tournamentSlug: 's30' },
    { kind: 'newCompetition', tournamentSlug: 's30' },
    { kind: 'match', tournamentSlug: 's30', matchId: '576264' },
    { kind: 'matchTeams', tournamentSlug: 's30', matchId: '576264' },
  ])(
    'tells nominations about the competition once a $kind import finished',
    async (page) => {
      const steps: string[] = [];
      const finish = <T>(result: T) => {
        return async (): Promise<T> => {
          await Promise.resolve();
          steps.push('imported');
          return result;
        };
      };
      competitionImport.importCompetition.mockImplementation(
        finish(COMPETITION_RESULT),
      );
      matchImport.importMatch.mockImplementation(finish(MATCH_RESULT));
      matchTeamsImport.importMatchTeams.mockImplementation(
        finish(MATCH_TEAMS_RESULT),
      );
      nominations.afterImport.mockImplementation((slug) => {
        steps.push(`nominations ${String(slug)}`);
        return Promise.resolve();
      });

      await service.dispatch({ page });

      expect(steps).toEqual(['imported', 'nominations s30']);
    },
  );

  it('does not wait for nominations before returning the outcome', async () => {
    competitionImport.importCompetition.mockResolvedValue(COMPETITION_RESULT);
    nominations.afterImport.mockReturnValue(
      Promise.withResolvers<never>().promise,
    );

    await expect(
      service.dispatch({
        page: { kind: 'competition', tournamentSlug: 's30' },
      }),
    ).resolves.toMatchObject({ tournamentSlug: 's30' });
  });

  it.each<TpImportTarget>([
    { kind: 'roster', rosterId: '163386' },
    { kind: 'officialTeams' },
  ])(
    'tells nominations that a $kind import named no competition',
    async (page) => {
      teamImport.importTeam.mockResolvedValue(TEAM_RESULT);
      officialTeamsImport.importOfficialTeams.mockResolvedValue(
        OFFICIAL_TEAMS_RESULT,
      );

      await service.dispatch({ page });

      expect(nominations.afterImport.mock.calls).toEqual([[undefined, []]]);
    },
  );

  it.each<TpImportTarget>([
    { kind: 'competition', tournamentSlug: 's30' },
    { kind: 'match', tournamentSlug: 's30', matchId: '576264' },
  ])(
    'passes on the matches to nominate from after a $kind import',
    async (page) => {
      const matchIdsToNominateFrom = [7, 8];
      competitionImport.importCompetition.mockResolvedValue({
        ...COMPETITION_RESULT,
        matchIdsToNominateFrom,
      });
      matchImport.importMatch.mockResolvedValue({
        ...MATCH_RESULT,
        matchIdsToNominateFrom,
      });

      await service.dispatch({ page });

      expect(nominations.afterImport.mock.calls).toEqual([['s30', [7, 8]]]);
    },
  );

  it.each<TpImportTarget>([
    { kind: 'competition', tournamentSlug: 's30' },
    { kind: 'match', tournamentSlug: 's30', matchId: '576264' },
    { kind: 'matchTeams', tournamentSlug: 's30', matchId: '576264' },
  ])(
    'passes on no matches after a $kind import that names none',
    async (page) => {
      competitionImport.importCompetition.mockResolvedValue(COMPETITION_RESULT);
      matchImport.importMatch.mockResolvedValue(MATCH_RESULT);
      matchTeamsImport.importMatchTeams.mockResolvedValue(MATCH_TEAMS_RESULT);

      await service.dispatch({ page });

      expect(nominations.afterImport.mock.calls).toEqual([['s30', []]]);
    },
  );

  it('does not tell nominations about an import that threw', async () => {
    const error = new Error('boom');
    competitionImport.importCompetition.mockRejectedValue(error);

    await expect(
      service.dispatch({
        page: { kind: 'competition', tournamentSlug: 's30' },
      }),
    ).rejects.toThrow(error);
    expect(nominations.afterImport).not.toHaveBeenCalled();
  });
});
