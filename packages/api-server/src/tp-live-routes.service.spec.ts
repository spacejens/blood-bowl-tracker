import {
  TpCompetitionImportService,
  TpMatchImportService,
  TpOfficialTeamsImportService,
  TpRosterImportService,
} from '@blood-bowl-tracker/import-tp-live';
import { Test } from '@nestjs/testing';
import { call } from '@orpc/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { TpLiveRoutesService } from './tp-live-routes.service';

const one = { success: true, imported: 1, errors: [] };

describe('TpLiveRoutesService', () => {
  let service: TpLiveRoutesService;
  let rosterImport: MockProxy<TpRosterImportService>;
  let matchImport: MockProxy<TpMatchImportService>;
  let competitionImport: MockProxy<TpCompetitionImportService>;
  let officialTeamsImport: MockProxy<TpOfficialTeamsImportService>;

  beforeEach(async () => {
    rosterImport = mock<TpRosterImportService>();
    matchImport = mock<TpMatchImportService>();
    competitionImport = mock<TpCompetitionImportService>();
    officialTeamsImport = mock<TpOfficialTeamsImportService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpLiveRoutesService,
        { provide: TpRosterImportService, useValue: rosterImport },
        { provide: TpMatchImportService, useValue: matchImport },
        { provide: TpCompetitionImportService, useValue: competitionImport },
        {
          provide: TpOfficialTeamsImportService,
          useValue: officialTeamsImport,
        },
      ],
    }).compile();
    service = moduleRef.get(TpLiveRoutesService);
  });

  it('renames the roster input fields for TpRosterImportService', async () => {
    const outcome = {
      team: one,
      players: one,
      teamEras: [{ id: 31, eraId: 40 }],
      importedPlayers: [],
    };
    rosterImport.importRawRoster.mockResolvedValue(outcome);
    const raw = { id: 163386 };

    await expect(
      call(service.tpRosters().import, {
        roster: raw,
        era: 'Fourth era',
        deferSppTotal: true,
        legacyTpId: '220540',
        aliasTpIds: [],
        eraAliasTpIds: [],
      }),
    ).resolves.toEqual(outcome);
    expect(rosterImport.importRawRoster).toHaveBeenCalledWith({
      content: raw,
      era: 'Fourth era',
      matchEmbeddedPlayers: [],
      deferSppTotal: true,
      legacyTpId: '220540',
      aliasTpIds: [],
      eraAliasTpIds: [],
    });
  });

  it('renames the match input field for TpMatchImportService', async () => {
    const outcome = {
      match: one,
      participation: one,
      starPlayerHires: one,
      events: one,
      outcome: one,
      hiredStarPlayers: [],
    };
    matchImport.importRawMatch.mockResolvedValue(outcome);
    const raw = { matchId: 662796 };

    await expect(
      call(service.tpMatches().import, {
        match: raw,
        bracket: [],
        competitionTpId: 18442,
      }),
    ).resolves.toEqual(outcome);
    expect(matchImport.importRawMatch).toHaveBeenCalledWith({
      content: raw,
      bracket: [],
      competitionTpId: 18442,
    });
  });

  it('returns only the contract stages of a competition import', async () => {
    const stages = { competition: one, participation: one, trophyAwards: one };
    competitionImport.importCompetition.mockResolvedValue({
      ...stages,
      competitionCreated: true,
      competitionId: 12,
    });

    await expect(
      call(service.tpCompetitions().import, {
        tournament: { id: 18442, name: 'Säsong 30', slug: 's30' },
        playedDates: ['2026-01-10T00:00:00.000Z'],
        era: 'Fourth era',
        participantRosterIds: [],
        awards: [],
      }),
    ).resolves.toEqual(stages);
  });

  it('imports one rules set of official teams', async () => {
    const outcome = {
      races: one,
      positions: one,
      characteristics: one,
      keywords: one,
      startingSkills: one,
      skillCategories: one,
      positionCharacteristics: [],
    };
    officialTeamsImport.importOfficialTeams.mockResolvedValue(outcome);

    await expect(
      call(service.tpOfficialTeams().import, { rulesSet: 'BB2025', races: [] }),
    ).resolves.toEqual(outcome);
    expect(officialTeamsImport.importOfficialTeams).toHaveBeenCalledWith({
      rulesSet: 'BB2025',
      races: [],
      skillMasters: [],
    });
  });
});
