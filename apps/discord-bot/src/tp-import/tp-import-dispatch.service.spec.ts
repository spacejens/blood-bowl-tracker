import type { ImportResult } from '@blood-bowl-tracker/api-contract';
import { TP_EXTERNAL_SYSTEM_NAME } from '@blood-bowl-tracker/domain-enums';
import { GameEventOriginContextService } from '@blood-bowl-tracker/game-events';
import type {
  TpImportProgress,
  TpLiveCompetitionImportResult,
  TpLiveMatchImportResult,
  TpLiveMatchTeamsImportResult,
  TpLiveOfficialTeamsImportResult,
  TpLiveTeamImportResult,
} from '@blood-bowl-tracker/import-tp-live';
import {
  TpLiveCompetitionImportService,
  TpLiveMatchImportService,
  TpLiveMatchTeamsImportService,
  TpLiveOfficialTeamsImportService,
  TpLiveTeamImportService,
} from '@blood-bowl-tracker/import-tp-live';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { TpImportDispatchService } from './tp-import-dispatch.service';

const one: ImportResult = { success: true, imported: 1, errors: [] };
const TEAM_RESULT: TpLiveTeamImportResult = {
  team: one,
  players: one,
  era: 'Fourth era',
  teamEra: { id: 31, eraId: 40 },
  sppPlayers: [],
};
const COMPETITION_RESULT: TpLiveCompetitionImportResult = {
  competition: one,
  teams: [],
  participation: one,
  trophyAwards: one,
  extraTrophyAwards: one,
  sppAdjustments: one,
  era: 'Fourth era',
};
const MATCH_RESULT: TpLiveMatchImportResult = {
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
const MATCH_TEAMS_RESULT: TpLiveMatchTeamsImportResult = {
  match: { success: true, imported: 0, errors: [] },
  homeTeam: TEAM_RESULT,
  awayTeam: TEAM_RESULT,
};
const OFFICIAL_TEAMS_RESULT: TpLiveOfficialTeamsImportResult = {
  rulesSets: [],
};

describe('TpImportDispatchService', () => {
  let service: TpImportDispatchService;
  let competitionImport: MockProxy<TpLiveCompetitionImportService>;
  let matchImport: MockProxy<TpLiveMatchImportService>;
  let matchTeamsImport: MockProxy<TpLiveMatchTeamsImportService>;
  let teamImport: MockProxy<TpLiveTeamImportService>;
  let officialTeamsImport: MockProxy<TpLiveOfficialTeamsImportService>;
  let originContext: MockProxy<GameEventOriginContextService>;

  beforeEach(async () => {
    competitionImport = mock<TpLiveCompetitionImportService>();
    matchImport = mock<TpLiveMatchImportService>();
    matchTeamsImport = mock<TpLiveMatchTeamsImportService>();
    teamImport = mock<TpLiveTeamImportService>();
    officialTeamsImport = mock<TpLiveOfficialTeamsImportService>();
    originContext = mock<GameEventOriginContextService>();
    originContext.run.mockImplementation((_origin, work) => work());
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpImportDispatchService,
        {
          provide: TpLiveCompetitionImportService,
          useValue: competitionImport,
        },
        { provide: TpLiveMatchImportService, useValue: matchImport },
        { provide: TpLiveMatchTeamsImportService, useValue: matchTeamsImport },
        { provide: TpLiveTeamImportService, useValue: teamImport },
        {
          provide: TpLiveOfficialTeamsImportService,
          useValue: officialTeamsImport,
        },
        { provide: GameEventOriginContextService, useValue: originContext },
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
      externalSystemName: TP_EXTERNAL_SYSTEM_NAME,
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
      era: undefined,
      externalSystemName: TP_EXTERNAL_SYSTEM_NAME,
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
      era: undefined,
      externalSystemName: TP_EXTERNAL_SYSTEM_NAME,
      onlyIfNew: true,
      forceMatchBackfill: false,
      onProgress: undefined,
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
      externalSystemName: TP_EXTERNAL_SYSTEM_NAME,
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
      externalSystemName: TP_EXTERNAL_SYSTEM_NAME,
    });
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
      externalSystemName: TP_EXTERNAL_SYSTEM_NAME,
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
      externalSystemName: TP_EXTERNAL_SYSTEM_NAME,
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
      externalSystemName: TP_EXTERNAL_SYSTEM_NAME,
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
      externalSystemName: TP_EXTERNAL_SYSTEM_NAME,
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
    expect(officialTeamsImport.importOfficialTeams).toHaveBeenCalledWith({
      externalSystemName: TP_EXTERNAL_SYSTEM_NAME,
    });
  });
});
