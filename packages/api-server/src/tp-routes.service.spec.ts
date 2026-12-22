import {
  TpCompetitionImportService,
  TpMatchImportService,
  TpOfficialTeamsImportService,
  TpRosterImportService,
} from '@blood-bowl-tracker/import-tp-server';
import { Test } from '@nestjs/testing';
import { call } from '@orpc/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { TpRoutesService } from './tp-routes.service';

const one = { success: true, imported: 1, errors: [] };

describe('TpRoutesService', () => {
  let service: TpRoutesService;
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
        TpRoutesService,
        { provide: TpRosterImportService, useValue: rosterImport },
        { provide: TpMatchImportService, useValue: matchImport },
        { provide: TpCompetitionImportService, useValue: competitionImport },
        {
          provide: TpOfficialTeamsImportService,
          useValue: officialTeamsImport,
        },
      ],
    }).compile();
    service = moduleRef.get(TpRoutesService);
  });

  it('renames the roster input fields for TpRosterImportService', async () => {
    const outcome = {
      team: one,
      players: { success: true, imported: 2, errors: [] },
      teamEras: [{ id: 31, eraId: 40 }],
      importedPlayers: [
        { lineUpId: 5001, playerId: 700, created: true, reportedSppTotal: 12 },
      ],
    };
    rosterImport.importRawRoster.mockResolvedValue(outcome);
    const raw = { id: 163386 };
    const aliasTpId = '0f8e4a52-6d3b-4c1e-9a7f-2b5c8d9e1f30';

    await expect(
      call(service.tpRosters().import, {
        roster: raw,
        era: 'Fourth era',
        deferSppTotal: true,
        legacyTpId: '220540',
        aliasTpIds: [aliasTpId],
        eraAliasTpIds: [aliasTpId],
      }),
    ).resolves.toEqual(outcome);
    expect(rosterImport.importRawRoster).toHaveBeenCalledWith({
      content: raw,
      era: 'Fourth era',
      matchEmbeddedPlayers: [],
      deferSppTotal: true,
      legacyTpId: '220540',
      aliasTpIds: [aliasTpId],
      eraAliasTpIds: [aliasTpId],
    });
  });

  it('renames the match input field for TpMatchImportService', async () => {
    const outcome = {
      match: one,
      participation: one,
      starPlayerHires: one,
      events: { success: true, imported: 14, errors: [] },
      outcome: one,
      hiredStarPlayers: [{ playerId: 900, created: true }],
    };
    matchImport.importRawMatch.mockResolvedValue(outcome);
    const raw = { matchId: 662796 };
    const bracket = [
      {
        id: '662796',
        phaseOrder: 1,
        round: 2,
        homeTeamTpId: '163386',
        awayTeamTpId: '179769',
        winner: 'away' as const,
      },
    ];

    await expect(
      call(service.tpMatches().import, {
        match: raw,
        bracket,
        playoffPlaces: 6,
        stagesUncertain: true,
        competitionTpId: 18442,
      }),
    ).resolves.toEqual(outcome);
    expect(matchImport.importRawMatch).toHaveBeenCalledWith({
      content: raw,
      bracket,
      playoffPlaces: 6,
      stagesUncertain: true,
      competitionTpId: 18442,
    });
  });

  it('imports a competition with its dates as dates and returns only the contract stages', async () => {
    const stages = { competition: one, participation: one, trophyAwards: one };
    competitionImport.importCompetition.mockResolvedValue({
      ...stages,
      competitionCreated: true,
      competitionId: 12,
    });
    const awards = [{ id: 24112, awardType: 1, rosterId: '179769' }];

    await expect(
      call(service.tpCompetitions().import, {
        tournament: { id: 18442, name: 'Säsong 30', slug: 's30' },
        playedDates: ['2026-01-10T00:00:00.000Z'],
        era: 'Fourth era',
        participantRosterIds: ['179769'],
        awards,
      }),
    ).resolves.toEqual(stages);
    expect(competitionImport.importCompetition).toHaveBeenCalledWith({
      tournament: { id: 18442, name: 'Säsong 30', slug: 's30' },
      playedDates: [new Date('2026-01-10T00:00:00.000Z')],
      era: 'Fourth era',
      participantRosterIds: ['179769'],
      awards,
    });
  });

  it('imports one rules set of official teams', async () => {
    const outcome = {
      races: one,
      positions: one,
      characteristics: one,
      keywords: one,
      startingSkills: one,
      skillCategories: one,
      positionCharacteristics: [
        {
          positionId: 9,
          rulesSetId: 20,
          move: 5,
          strength: 3,
          agility: 3,
          passing: 4,
          armour: 9,
        },
      ],
    };
    officialTeamsImport.importOfficialTeams.mockResolvedValue(outcome);
    const races = [
      {
        name: 'Orc',
        teamRaceCode: 'orc25',
        isOfficial: true,
        positions: [
          {
            name: 'Blitzer',
            isStarPlayer: false,
            tpPositionId: 77,
            characteristics: {
              move: 5,
              strength: 3,
              agility: 3,
              passing: 4,
              armour: 9,
            },
            skills: [{ skillMasterId: 41 }, { name: 'Brutal Charge' }],
            keywordCodes: [4],
            skillCategories: { primary: [], secondary: [] },
          },
        ],
      },
    ];

    await expect(
      call(service.tpOfficialTeams().import, { rulesSet: 'BB2025', races }),
    ).resolves.toEqual(outcome);
    expect(officialTeamsImport.importOfficialTeams).toHaveBeenCalledWith({
      rulesSet: 'BB2025',
      races,
      skillMasters: [],
    });
  });
});
