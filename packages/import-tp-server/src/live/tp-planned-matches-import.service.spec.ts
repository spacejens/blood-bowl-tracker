import type { ExternalSystem } from '@blood-bowl-tracker/db';
import { TP_EXTERNAL_SYSTEM } from '@blood-bowl-tracker/domain-enums';
import {
  ExternalSystemsService,
  MatchesService,
} from '@blood-bowl-tracker/game-data';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import {
  bracketMatch,
  COMPETITION_ID,
  COMPETITION_TP_ID,
  plannedMatch,
  TP_SYSTEM_ID,
} from '../match/tp-match.test-helpers';
import { TpPlannedMatchUpsertService } from '../match/tp-planned-match-upsert.service';
import type { TpBracket } from './tp-bracket-fetch.service';
import { TpPlannedMatchesImportService } from './tp-planned-matches-import.service';

const nothing = { success: true, imported: 0, errors: [] };
const one = { success: true, imported: 1, errors: [] };
const FIRST = plannedMatch({ id: '10' });
const SECOND = plannedMatch({ id: '11' });
const BRACKET: TpBracket = {
  tournament: {
    id: COMPETITION_TP_ID,
    name: 'Säsong 30',
    ruleSet: 25,
    phases: [],
    categoryIds: [],
  },
  matches: [
    bracketMatch({ id: '1' }),
    bracketMatch({ id: '2', winner: 'draw' }),
    bracketMatch({ id: '10', winner: undefined }),
  ],
  unplayedMatches: [FIRST, SECOND],
  playedDates: [],
  complete: true,
  fetchStartedAt: new Date('2026-12-22T10:00:00Z'),
};

describe('TpPlannedMatchesImportService', () => {
  let service: TpPlannedMatchesImportService;
  let plannedMatches: MockProxy<TpPlannedMatchUpsertService>;
  let matches: MockProxy<MatchesService>;
  let externalSystems: MockProxy<ExternalSystemsService>;

  beforeEach(async () => {
    plannedMatches = mock<TpPlannedMatchUpsertService>();
    plannedMatches.importPlannedMatch.mockResolvedValue({
      match: one,
      participation: one,
    });
    matches = mock<MatchesService>();
    externalSystems = mock<ExternalSystemsService>();
    externalSystems.upsert.mockResolvedValue({
      system: mock<ExternalSystem>({ id: TP_SYSTEM_ID }),
      created: false,
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpPlannedMatchesImportService,
        ImportResultService,
        { provide: TpPlannedMatchUpsertService, useValue: plannedMatches },
        { provide: MatchesService, useValue: matches },
        { provide: ExternalSystemsService, useValue: externalSystems },
      ],
    }).compile();
    service = moduleRef.get(TpPlannedMatchesImportService);
  });

  describe('importPlannedMatches', () => {
    it("writes every unplayed match of the bracket under the bracket's competition", async () => {
      await expect(service.importPlannedMatches(BRACKET)).resolves.toEqual({
        success: true,
        imported: 2,
        errors: [],
      });
      expect(
        plannedMatches.importPlannedMatch.mock.calls.map(([o]) => o),
      ).toEqual([
        { match: FIRST, competitionTpId: COMPETITION_TP_ID },
        { match: SECOND, competitionTpId: COMPETITION_TP_ID },
      ]);
    });

    it('counts only the matches written, and collects both stages of errors', async () => {
      const matchError = { item: 1, message: 'no team era' };
      const linkError = { item: 2, message: 'link failed' };
      plannedMatches.importPlannedMatch
        .mockResolvedValueOnce({
          match: { success: false, imported: 0, errors: [matchError] },
          participation: nothing,
        })
        .mockResolvedValueOnce({
          match: one,
          participation: { success: false, imported: 0, errors: [linkError] },
        });

      await expect(service.importPlannedMatches(BRACKET)).resolves.toEqual({
        success: false,
        imported: 1,
        errors: [matchError, linkError],
      });
    });

    it.each([
      ['an Error', new Error('db down')],
      ['a non-Error', 'db down'],
    ])(
      'reports a match that throws %s and carries on',
      async (_kind, thrown) => {
        plannedMatches.importPlannedMatch.mockRejectedValueOnce(thrown);

        await expect(service.importPlannedMatches(BRACKET)).resolves.toEqual({
          success: false,
          imported: 1,
          errors: [
            {
              item: { matchId: '10' },
              message: 'Unexpected error importing planned match 10: db down',
            },
          ],
        });
      },
    );
  });

  describe('completedMatchIds', () => {
    it('returns the matches stored as planned that TP now shows as played', async () => {
      matches.findUnplayedExternalIds.mockResolvedValue(['2', '10', '99']);

      await expect(
        service.completedMatchIds({
          bracket: BRACKET,
          competitionId: COMPETITION_ID,
        }),
      ).resolves.toEqual(new Set(['2']));
      expect(externalSystems.upsert).toHaveBeenCalledWith(TP_EXTERNAL_SYSTEM);
      expect(matches.findUnplayedExternalIds).toHaveBeenCalledWith({
        competitionId: COMPETITION_ID,
        externalSystemId: TP_SYSTEM_ID,
      });
    });
  });
});
