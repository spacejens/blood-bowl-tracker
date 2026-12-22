import type { ImportResult } from '@blood-bowl-tracker/api-contract';
import type {
  TpFetchCompetitionImportResult,
  TpFetchTeamImportResult,
} from '@blood-bowl-tracker/import-tp-server';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { NumberFormatterService } from '../shared/number-formatter.service';
import type { TpImportAssessment } from './tp-import-failure.service';
import { TpImportFailureService } from './tp-import-failure.service';

const imported = (count: number): ImportResult => ({
  success: true,
  imported: count,
  errors: [],
});
const failedWith = (message: string): ImportResult => ({
  success: false,
  imported: 0,
  errors: [{ item: 1, message }],
});
const team = (players: number): TpFetchTeamImportResult => ({
  team: imported(1),
  players: imported(players),
  era: 'Fourth era',
  teamEra: { id: 31, eraId: 40 },
  sppPlayers: [],
});
const assessment = (
  status: TpImportAssessment['status'],
): TpImportAssessment => ({
  subject: 'team 1',
  status,
  notes: [],
  rows: [],
  errors: [],
});

describe('TpImportFailureService', () => {
  let service: TpImportFailureService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpImportFailureService, NumberFormatterService],
    }).compile();
    service = moduleRef.get(TpImportFailureService);
  });

  describe('assess', () => {
    const skippedCompetition = (
      skipped: 'already-imported' | 'deferred',
    ): TpFetchCompetitionImportResult => ({
      competition:
        skipped === 'deferred'
          ? failedWith('Could not resolve an era for competition s31')
          : imported(0),
      teams: [],
      participation: imported(0),
      trophyAwards: imported(0),
      extraTrophyAwards: imported(0),
      sppAdjustments: imported(0),
      era: undefined,
      skipped,
    });

    it.each([
      ['already-imported', 'Already imported: nothing to do'],
      ['deferred', 'Deferred: no teams are registered yet'],
    ] as const)(
      'assesses a competition import skipped as %s as completed, with no errors',
      (skipped, note) => {
        const result = service.assess({
          kind: 'competition',
          tournamentSlug: 's31',
          result: skippedCompetition(skipped),
        });

        expect(result).toEqual({
          subject: 'competition s31',
          status: 'completed',
          notes: [note],
          rows: [],
          errors: [],
        });
        expect(service.isRealFailure(result)).toBe(false);
      },
    );

    it('assesses a clean team import as completed, with its rows and era', () => {
      expect(
        service.assess({
          kind: 'roster',
          rosterId: '163386',
          result: team(12),
        }),
      ).toEqual({
        subject: 'team 163386',
        status: 'completed',
        notes: ['Era: Fourth era'],
        rows: [
          { label: 'Team', summary: '1 imported' },
          { label: 'Players', summary: '12 imported' },
        ],
        errors: [],
      });
    });

    it('assesses a team that was not imported as failed, labelling its error', () => {
      const result = service.assess({
        kind: 'roster',
        rosterId: '163386',
        result: {
          team: failedWith('could not resolve race for code "orc"'),
          players: imported(0),
          era: undefined,
          teamEra: undefined,
          sppPlayers: [],
        },
      });

      expect(result.status).toBe('failed');
      expect(result.notes).toEqual(['Era: not resolved']);
      expect(result.errors).toEqual([
        { label: 'Team', message: 'could not resolve race for code "orc"' },
      ]);
    });

    it('assesses a match TP reports as not completed as failed', () => {
      const result = service.assess({
        kind: 'match',
        tournamentSlug: 's30',
        matchId: '576264',
        result: {
          competition: imported(0),
          homeTeam: team(0),
          awayTeam: team(0),
          starPlayerHires: imported(0),
          match: failedWith('TP match 576264 is not completed yet'),
          participation: imported(0),
          events: imported(0),
          outcome: imported(0),
          sppAdjustments: imported(0),
        },
      });

      expect(result.subject).toBe('match 576264 (s30)');
      expect(result.status).toBe('failed');
      expect(result.errors).toEqual([
        { label: 'Match', message: 'TP match 576264 is not completed yet' },
      ]);
    });

    describe('a planned match whose playoff stage cannot be told', () => {
      const MESSAGE =
        'Skipping match 576264: its playoff stage could not be told: its tournament gives 8 playoff places, and only 2, 4 and 6 are known';

      it('fails the import of that match', () => {
        const result = service.assess({
          kind: 'match',
          tournamentSlug: 's30',
          matchId: '576264',
          result: {
            competition: imported(1),
            homeTeam: team(12),
            awayTeam: team(11),
            starPlayerHires: imported(0),
            match: failedWith(MESSAGE),
            participation: imported(0),
            events: imported(0),
            outcome: imported(0),
            sppAdjustments: imported(0),
          },
        });

        expect(result.status).toBe('failed');
        expect(result.notes).toEqual(['Era: Fourth era']);
        expect(result.errors).toEqual([{ label: 'Match', message: MESSAGE }]);
        expect(service.isRealFailure(result)).toBe(true);
      });

      it('is a real failure of the competition import that met it', () => {
        const result = service.assess({
          kind: 'competition',
          tournamentSlug: 's30',
          result: {
            competition: imported(1),
            teams: [],
            participation: imported(0),
            trophyAwards: imported(0),
            extraTrophyAwards: imported(0),
            plannedMatches: { ...failedWith(MESSAGE), removed: 0 },
            sppAdjustments: imported(0),
            era: 'Fourth era',
          },
        });

        expect(result.status).toBe('completedWithErrors');
        expect(result.errors).toEqual([
          { label: 'Planned matches', message: MESSAGE },
        ]);
        expect(service.isRealFailure(result)).toBe(true);
      });
    });

    it('names a UUID match by its UUID in the subject', () => {
      const result = service.assess({
        kind: 'match',
        tournamentSlug: 'ogretoberfest-14',
        matchId: '400a295c-6de6-4f14-bea8-422dfd85cf4e',
        result: {
          competition: imported(1),
          homeTeam: team(12),
          awayTeam: team(11),
          starPlayerHires: imported(0),
          match: imported(1),
          participation: imported(2),
          events: imported(40),
          outcome: imported(1),
          sppAdjustments: imported(0),
        },
      });

      expect(result.subject).toBe(
        'match 400a295c-6de6-4f14-bea8-422dfd85cf4e (ogretoberfest-14)',
      );
    });

    it('assesses a match with a stage error but the match imported as completed with errors', () => {
      const result = service.assess({
        kind: 'match',
        tournamentSlug: 's30',
        matchId: '576264',
        result: {
          competition: imported(1),
          homeTeam: team(12),
          awayTeam: team(11),
          starPlayerHires: failedWith('no catalog characteristics'),
          match: imported(1),
          participation: imported(2),
          events: imported(40),
          outcome: imported(1),
          sppAdjustments: imported(0),
        },
      });

      expect(result.status).toBe('completedWithErrors');
      expect(result.errors).toEqual([
        { label: 'Star player hires', message: 'no catalog characteristics' },
      ]);
    });

    it("reports a match's SPP adjustments as its last row, with their errors", () => {
      const result = service.assess({
        kind: 'match',
        tournamentSlug: 's30',
        matchId: '576264',
        result: {
          competition: imported(1),
          homeTeam: team(12),
          awayTeam: team(11),
          starPlayerHires: imported(0),
          match: imported(1),
          participation: imported(2),
          events: imported(40),
          outcome: imported(1),
          matchesBackfill: imported(3),
          sppAdjustments: failedWith('database down'),
        },
      });

      expect(result.rows.at(-1)).toEqual({
        label: 'SPP adjustments',
        summary: '0 imported',
      });
      expect(result.status).toBe('completedWithErrors');
      expect(result.errors).toEqual([
        { label: 'SPP adjustments', message: 'database down' },
      ]);
    });

    it("reports a competition's SPP adjustments as its last row", () => {
      const result = service.assess({
        kind: 'competition',
        tournamentSlug: 's30',
        result: {
          competition: imported(1),
          teams: [],
          participation: imported(0),
          trophyAwards: imported(0),
          extraTrophyAwards: imported(0),
          sppAdjustments: imported(23),
          era: 'Fourth era',
          matchesBackfill: imported(5),
        },
      });

      expect(result.rows.at(-1)).toEqual({
        label: 'SPP adjustments',
        summary: '23 imported',
      });
      expect(result.status).toBe('completed');
    });

    it("reports a competition's extra trophy awards next to its TP awards, with their errors", () => {
      const result = service.assess({
        kind: 'competition',
        tournamentSlug: 's30',
        result: {
          competition: imported(1),
          teams: [],
          participation: imported(0),
          trophyAwards: imported(3),
          extraTrophyAwards: failedWith('database down'),
          sppAdjustments: imported(0),
          era: 'Fourth era',
        },
      });

      const labels = result.rows.map((row) => row.label);
      expect(labels.indexOf('Extra trophy awards')).toBe(
        labels.indexOf('Trophy awards') + 1,
      );
      expect(result.status).toBe('completedWithErrors');
      expect(result.errors).toEqual([
        { label: 'Extra trophy awards', message: 'database down' },
      ]);
    });

    it("reports a match import's backfilled extra trophy awards, with their errors", () => {
      const team = {
        team: imported(1),
        players: imported(12),
        era: 'Fourth era',
        teamEra: undefined,
        sppPlayers: [],
      };
      const result = service.assess({
        kind: 'match',
        tournamentSlug: 's30',
        matchId: '1',
        result: {
          competition: imported(1),
          homeTeam: team,
          awayTeam: team,
          starPlayerHires: imported(0),
          match: imported(1),
          participation: imported(2),
          events: imported(0),
          outcome: imported(1),
          sppAdjustments: imported(0),
          participantsBackfill: {
            teams: [],
            participation: imported(0),
            trophyAwards: imported(3),
            awardsFetched: 3,
          },
          extraTrophyAwards: failedWith('database down'),
        },
      });

      const labels = result.rows.map((row) => row.label);
      expect(labels.indexOf('Backfilled extra trophy awards')).toBe(
        labels.indexOf('Backfilled trophy awards') + 1,
      );
      expect(result.errors).toEqual([
        { label: 'Backfilled extra trophy awards', message: 'database down' },
      ]);
    });

    it("labels a competition's team errors by roster id", () => {
      const result = service.assess({
        kind: 'competition',
        tournamentSlug: 's30',
        result: {
          competition: imported(1),
          teams: [
            {
              rosterId: '7',
              team: failedWith('no coach'),
              players: failedWith('unknown position'),
              era: undefined,
              teamEra: undefined,
              sppPlayers: [],
            },
          ],
          participation: imported(0),
          trophyAwards: imported(0),
          extraTrophyAwards: imported(0),
          sppAdjustments: imported(0),
          era: 'Fourth era',
        },
      });

      expect(result.subject).toBe('competition s30');
      expect(result.status).toBe('completedWithErrors');
      expect(result.rows).toContainEqual({
        label: 'Teams',
        summary: '0 of 1 imported, 0 players',
      });
      expect(result.errors).toEqual([
        { label: 'Team 7', message: 'no coach' },
        { label: 'Team 7 players', message: 'unknown position' },
      ]);
    });

    it('uses singular nouns for a single imported player and a single team', () => {
      const result = service.assess({
        kind: 'competition',
        tournamentSlug: 's30',
        result: {
          competition: imported(1),
          teams: [{ ...team(1), rosterId: '7' }],
          participation: imported(0),
          trophyAwards: imported(0),
          extraTrophyAwards: imported(0),
          sppAdjustments: imported(0),
          era: 'Fourth era',
        },
      });

      expect(result.rows).toContainEqual({
        label: 'Teams',
        summary: '1 of 1 imported, 1 player',
      });
    });

    it('describes an official team list with one of each stage written in the singular', () => {
      const result = service.assess({
        kind: 'officialTeams',
        result: {
          rulesSets: [
            {
              rulesSet: 'BB2025',
              fetch: imported(1),
              write: {
                races: imported(1),
                positions: imported(1),
                characteristics: imported(1),
                keywords: imported(1),
                startingSkills: imported(1),
                skillCategories: imported(1),
                positionCharacteristics: [],
              },
            },
          ],
        },
      });

      expect(result.rows).toEqual([
        {
          label: 'Rules set BB2025',
          summary:
            'fetched 1 race; wrote 1 race, 1 position, 1 characteristic, 1 keyword, 1 starting skill, 1 skill category',
        },
      ]);
    });

    it('groups thousands in a stage row', () => {
      const result = service.assess({
        kind: 'roster',
        rosterId: '7',
        result: team(1234),
      });

      expect(result.rows).toContainEqual({
        label: 'Players',
        summary: '1,234 imported',
      });
    });

    it('assesses an official team list with no rules set written as failed', () => {
      const result = service.assess({
        kind: 'officialTeams',
        result: {
          rulesSets: [
            {
              rulesSet: 'BB2025',
              fetch: failedWith('status 429'),
              write: undefined,
            },
          ],
        },
      });

      expect(result).toEqual({
        subject: 'official teams',
        status: 'failed',
        notes: [],
        rows: [
          {
            label: 'Rules set BB2025',
            summary: 'fetched 0 races, nothing written',
          },
        ],
        errors: [{ label: 'Rules set BB2025 fetch', message: 'status 429' }],
      });
    });

    describe('match teams', () => {
      const notImported: TpFetchTeamImportResult = {
        team: failedWith('no coach'),
        players: imported(0),
        era: undefined,
        teamEra: undefined,
        sppPlayers: [],
      };

      it('assesses both teams of an unfinished match imported as completed', () => {
        expect(
          service.assess({
            kind: 'matchTeams',
            tournamentSlug: 's31',
            matchId: '670570',
            result: {
              match: imported(0),
              homeTeam: team(12),
              awayTeam: team(11),
            },
          }),
        ).toEqual({
          subject: 'teams of match 670570 (s31)',
          status: 'completed',
          notes: ['Era: Fourth era'],
          rows: [
            { label: 'Home team', summary: '1 imported' },
            { label: 'Home players', summary: '12 imported' },
            { label: 'Away team', summary: '1 imported' },
            { label: 'Away players', summary: '11 imported' },
          ],
          errors: [],
        });
      });

      it('assesses a failed match fetch as failed, labelled Match', () => {
        const result = service.assess({
          kind: 'matchTeams',
          tournamentSlug: 's31',
          matchId: '670570',
          result: {
            match: failedWith('Could not fetch TP match 670570: status 429'),
            homeTeam: { ...notImported, team: imported(0) },
            awayTeam: { ...notImported, team: imported(0) },
          },
        });

        expect(result.status).toBe('failed');
        expect(result.errors).toEqual([
          {
            label: 'Match',
            message: 'Could not fetch TP match 670570: status 429',
          },
        ]);
      });

      it('assesses an away team that was not imported as failed', () => {
        const result = service.assess({
          kind: 'matchTeams',
          tournamentSlug: 's31',
          matchId: '670570',
          result: {
            match: imported(0),
            homeTeam: team(12),
            awayTeam: notImported,
          },
        });

        expect(result.status).toBe('failed');
        expect(result.errors).toEqual([
          { label: 'Away team', message: 'no coach' },
        ]);
      });

      it('assesses a home team that was not imported as failed', () => {
        const result = service.assess({
          kind: 'matchTeams',
          tournamentSlug: 's31',
          matchId: '670570',
          result: {
            match: imported(0),
            homeTeam: notImported,
            awayTeam: team(12),
          },
        });

        expect(result.status).toBe('failed');
        expect(result.errors).toEqual([
          { label: 'Home team', message: 'no coach' },
        ]);
      });

      it('assesses a player error with both teams imported as completed with errors', () => {
        const result = service.assess({
          kind: 'matchTeams',
          tournamentSlug: 's31',
          matchId: '670570',
          result: {
            match: imported(0),
            homeTeam: { ...team(0), players: failedWith('unknown position') },
            awayTeam: team(11),
          },
        });

        expect(result.status).toBe('completedWithErrors');
        expect(result.errors).toEqual([
          { label: 'Home players', message: 'unknown position' },
        ]);
      });
    });
  });

  describe('isRealFailure', () => {
    it('is not a failure when completed', () => {
      expect(service.isRealFailure(assessment('completed'))).toBe(false);
    });

    it('is a failure when completed with errors', () => {
      expect(service.isRealFailure(assessment('completedWithErrors'))).toBe(
        true,
      );
    });

    it('is a failure when failed', () => {
      expect(service.isRealFailure(assessment('failed'))).toBe(true);
    });
  });
});
