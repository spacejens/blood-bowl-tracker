import type { ExternalSystem } from '@blood-bowl-tracker/db';
import { TP_EXTERNAL_SYSTEM } from '@blood-bowl-tracker/domain-enums';
import {
  ExternalSystemsService,
  MatchesService,
  PlannedMatchesService,
} from '@blood-bowl-tracker/game-data';
import { ImportResultService } from '@blood-bowl-tracker/import-shared';
import { defined } from '@blood-bowl-tracker/test-support';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { MockInstance } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
    playoffPlaces: 6,
  },
  matches: [
    bracketMatch({ id: '1' }),
    bracketMatch({ id: '2', winner: 'draw' }),
    bracketMatch({ id: '10', winner: undefined }),
  ],
  unplayedMatches: [FIRST, SECOND],
  playedDates: [],
  complete: true,
  stagesUncertain: true,
  fetchStartedAt: new Date('2026-12-22T10:00:00Z'),
};

describe('TpPlannedMatchesImportService', () => {
  let service: TpPlannedMatchesImportService;
  let plannedMatches: MockProxy<TpPlannedMatchUpsertService>;
  let matches: MockProxy<MatchesService>;
  let externalSystems: MockProxy<ExternalSystemsService>;
  let removal: MockProxy<PlannedMatchesService>;
  let log: MockInstance<Logger['log']>;
  let warn: MockInstance<Logger['warn']>;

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
    removal = mock<PlannedMatchesService>();
    removal.removeUnlisted.mockResolvedValue([]);
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpPlannedMatchesImportService,
        ImportResultService,
        { provide: TpPlannedMatchUpsertService, useValue: plannedMatches },
        { provide: MatchesService, useValue: matches },
        { provide: ExternalSystemsService, useValue: externalSystems },
        { provide: PlannedMatchesService, useValue: removal },
      ],
    }).compile();
    service = moduleRef.get(TpPlannedMatchesImportService);
    // Compiling the testing module logs too.
    log.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('importPlannedMatches', () => {
    it("writes every unplayed match of the bracket under the bracket's competition", async () => {
      await expect(service.importPlannedMatches(BRACKET)).resolves.toEqual({
        success: true,
        imported: 2,
        errors: [],
      });
      const shared = {
        bracket: BRACKET.matches,
        playoffPlaces: 6,
        stagesUncertain: true,
        competitionTpId: COMPETITION_TP_ID,
      };
      expect(
        plannedMatches.importPlannedMatch.mock.calls.map(([o]) => o),
      ).toEqual([
        { match: FIRST, ...shared },
        { match: SECOND, ...shared },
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

  describe('syncPlannedMatches', () => {
    const sync = (bracket: TpBracket = BRACKET) =>
      service.syncPlannedMatches({
        bracket,
        competitionId: COMPETITION_ID,
        tournamentSlug: 's30',
      });

    it('stores the planned matches, then removes those the bracket does not list', async () => {
      removal.removeUnlisted.mockResolvedValue([
        { matchId: 901, externalIds: ['98'] },
        { matchId: 902, externalIds: ['99', 'a-uuid'] },
      ]);

      await expect(sync()).resolves.toEqual({
        success: true,
        imported: 2,
        errors: [],
        removed: 2,
      });
      // Played and unplayed fixtures of every phase count as listed.
      expect(removal.removeUnlisted).toHaveBeenCalledWith({
        competitionId: COMPETITION_ID,
        externalSystemId: TP_SYSTEM_ID,
        listedExternalIds: new Set(['1', '2', '10']),
        storedBefore: BRACKET.fetchStartedAt,
      });
      const [lastStored] =
        plannedMatches.importPlannedMatch.mock.invocationCallOrder.slice(-1);
      expect(lastStored).toBeLessThan(
        defined(removal.removeUnlisted.mock.invocationCallOrder[0]),
      );
      expect(log.mock.calls).toEqual([
        ['Removed planned match 98 of competition s30: TP no longer lists it'],
        [
          'Removed planned match 99, a-uuid of competition s30: TP no longer lists it',
        ],
      ]);
      expect(warn).not.toHaveBeenCalled();
    });

    it('removes nothing, with a warning and no error, when the bracket is incomplete', async () => {
      await expect(sync({ ...BRACKET, complete: false })).resolves.toEqual({
        success: true,
        imported: 2,
        errors: [],
        removed: 0,
      });
      expect(removal.removeUnlisted).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith(
        'Not removing planned matches of competition s30: its fixture lists are incomplete',
      );
    });

    it.each([
      ['an Error', new Error('db down')],
      ['a non-Error', 'db down'],
    ])(
      'reports a removal that fails with %s beside the stored matches',
      async (_kind, thrown) => {
        removal.removeUnlisted.mockRejectedValue(thrown);

        await expect(sync()).resolves.toEqual({
          success: false,
          imported: 2,
          errors: [
            {
              item: { tournamentSlug: 's30' },
              message:
                'Unexpected error removing the planned matches TP no longer lists of competition s30: db down',
            },
          ],
          removed: 0,
        });
      },
    );
  });
});
