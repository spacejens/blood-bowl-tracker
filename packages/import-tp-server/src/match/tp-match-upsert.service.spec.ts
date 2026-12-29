import type { ImportError } from '@blood-bowl-tracker/api-contract';
import type {
  CompetitionWithTeamEras,
  MatchWithTeamEras,
} from '@blood-bowl-tracker/game-data';
import {
  CompetitionsService,
  MatchesService,
  PlannedMatchesService,
  SurplusMatchTeamsError,
} from '@blood-bowl-tracker/game-data';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import {
  AWAY_TEAM_ERA_ID,
  bracketMatch,
  COMPETITION_ID,
  COMPETITION_TP_ID,
  HOME_TEAM_ERA_ID,
  MATCH_DB_ID,
  MATCH_TP_ID,
  matchContext,
  TP_SYSTEM_ID,
  tpMatch,
} from './tp-match.test-helpers';
import { TpMatchCategoryService } from './tp-match-category.service';
import { TpMatchIdentityService } from './tp-match-identity.service';
import type { UpsertTpMatchOptions } from './tp-match-upsert.service';
import { TpMatchUpsertService } from './tp-match-upsert.service';

const MATCH_EXTERNAL_IDS = [
  { externalSystemId: TP_SYSTEM_ID, externalId: MATCH_TP_ID },
];

const UPSERTED = { matchId: MATCH_DB_ID, awaitsBotNominations: false };

describe('TpMatchUpsertService', () => {
  let service: TpMatchUpsertService;
  let classifier: MockProxy<TpMatchCategoryService>;
  let matches: MockProxy<MatchesService>;
  let competitions: MockProxy<CompetitionsService>;
  let identity: MockProxy<TpMatchIdentityService>;
  let plannedMatches: MockProxy<PlannedMatchesService>;
  let errors: ImportError[];

  const stored = (awaitsBotNominations: boolean) => ({
    match: mock<MatchWithTeamEras>({ id: MATCH_DB_ID, awaitsBotNominations }),
    created: true,
  });

  beforeEach(async () => {
    classifier = mock<TpMatchCategoryService>();
    matches = mock<MatchesService>();
    competitions = mock<CompetitionsService>();
    identity = mock<TpMatchIdentityService>();
    identity.externalIds.mockResolvedValue(MATCH_EXTERNAL_IDS);
    matches.resolve.mockResolvedValue({ found: false });
    plannedMatches = mock<PlannedMatchesService>();
    plannedMatches.replaceTeams.mockResolvedValue({ applied: true });
    errors = [];
    matches.upsert.mockResolvedValue(stored(false));
    competitions.upsert.mockResolvedValue({
      competition: mock<CompetitionWithTeamEras>({ id: COMPETITION_ID }),
      created: false,
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpMatchUpsertService,
        ImportResultService,
        UpsertRecorderService,
        { provide: TpMatchCategoryService, useValue: classifier },
        { provide: MatchesService, useValue: matches },
        { provide: CompetitionsService, useValue: competitions },
        { provide: TpMatchIdentityService, useValue: identity },
        { provide: PlannedMatchesService, useValue: plannedMatches },
      ],
    }).compile();
    service = moduleRef.get(TpMatchUpsertService);
  });

  describe('upsertMatch', () => {
    const bracket = [bracketMatch(), bracketMatch({ id: '1', round: 1 })];
    const upsertMatch = (
      options: Pick<UpsertTpMatchOptions, 'markForBotNominations'> = {},
    ) =>
      service.upsertMatch({
        ...options,
        match: tpMatch(),
        bracket,
        playoffPlaces: 6,
        stagesUncertain: true,
        context: matchContext(),
        errors,
      });

    it('classifies the match against its bracket and upserts it under its competition', async () => {
      classifier.classify.mockReturnValue('normal');

      await expect(upsertMatch()).resolves.toEqual(UPSERTED);
      expect(classifier.classify).toHaveBeenCalledWith({
        match: tpMatch(),
        competitionType: 'season',
        competitionMatches: bracket,
        playoffPlaces: 6,
        stagesUncertain: true,
      });
      expect(matches.upsert).toHaveBeenCalledWith(
        {
          competitionId: COMPETITION_ID,
          playedAt: tpMatch().playedDate,
          name: 'Matchday 2',
          category: 'normal',
          externalIds: MATCH_EXTERNAL_IDS,
          teamEraIds: [],
        },
        {},
      );
      expect(errors).toEqual([]);
    });

    it('upserts the match under the ids its identity resolves', async () => {
      classifier.classify.mockReturnValue('normal');
      const externalIds = [
        { externalSystemId: TP_SYSTEM_ID, externalId: '566088' },
        { externalSystemId: TP_SYSTEM_ID, externalId: MATCH_TP_ID },
      ];
      identity.externalIds.mockResolvedValue(externalIds);

      await expect(upsertMatch()).resolves.toEqual(UPSERTED);
      // A match reusing a stored predecessor must not end up with ids it was
      // not sent: a concurrent import may have given it another UUID.
      expect(matches.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ externalIds }),
        { exclusiveExternalSystemId: TP_SYSTEM_ID },
      );
      expect(identity.externalIds).toHaveBeenCalledWith({
        match: tpMatch(),
        context: matchContext(),
      });
    });

    describe('marking the match for bot nominations', () => {
      beforeEach(() => {
        classifier.classify.mockReturnValue('normal');
      });

      it('is asked of the match upsert, and the stored mark returned', async () => {
        matches.upsert.mockResolvedValue(stored(true));

        await expect(
          upsertMatch({ markForBotNominations: true }),
        ).resolves.toEqual({
          matchId: MATCH_DB_ID,
          awaitsBotNominations: true,
        });
        expect(matches.upsert).toHaveBeenCalledWith(expect.anything(), {
          markForBotNominations: true,
        });
      });

      it('is asked for together with the exclusive external system', async () => {
        identity.externalIds.mockResolvedValue([
          { externalSystemId: TP_SYSTEM_ID, externalId: '566088' },
          ...MATCH_EXTERNAL_IDS,
        ]);

        await upsertMatch({ markForBotNominations: true });

        expect(matches.upsert).toHaveBeenCalledWith(expect.anything(), {
          exclusiveExternalSystemId: TP_SYSTEM_ID,
          markForBotNominations: true,
        });
      });
    });

    it('records one error and upserts nothing when the match is not part of the given bracket', async () => {
      const foreignBracket = [bracketMatch({ id: '999', round: 1 })];

      await expect(
        service.upsertMatch({
          match: tpMatch(),
          bracket: foreignBracket,
          playoffPlaces: 6,
          stagesUncertain: true,
          context: matchContext(),
          errors,
        }),
      ).resolves.toBeUndefined();
      expect(errors).toEqual([
        {
          item: { match: MATCH_TP_ID },
          message: `Skipping match ${MATCH_TP_ID}: it is not part of the given bracket, so it does not belong to the imported competition.`,
        },
      ]);
      expect(classifier.classify).not.toHaveBeenCalled();
      expect(matches.upsert).not.toHaveBeenCalled();
    });

    it('records one error and upserts nothing when the match cannot be classified', async () => {
      classifier.classify.mockImplementation(() => {
        throw new Error('unanticipated bracket shape');
      });

      await expect(upsertMatch()).resolves.toBeUndefined();
      expect(errors).toEqual([
        {
          item: { match: MATCH_TP_ID },
          message: `Skipping match ${MATCH_TP_ID}: unanticipated bracket shape`,
        },
      ]);
      expect(matches.upsert).not.toHaveBeenCalled();
    });

    it('records one error when the upsert fails', async () => {
      classifier.classify.mockReturnValue('normal');
      matches.upsert.mockRejectedValue(new Error('category mismatch'));

      await expect(upsertMatch()).resolves.toBeUndefined();
      expect(errors).toEqual([
        {
          item: { match: MATCH_TP_ID },
          message: `Failed to upsert match ${MATCH_TP_ID}: category mismatch`,
        },
      ]);
    });

    it('records one error and upserts nothing when resolving its ids fails', async () => {
      classifier.classify.mockReturnValue('normal');
      identity.externalIds.mockRejectedValue(new Error('connection lost'));

      await expect(upsertMatch()).resolves.toBeUndefined();
      expect(errors).toEqual([
        {
          item: { match: MATCH_TP_ID },
          message: `Failed to upsert match ${MATCH_TP_ID}: connection lost`,
        },
      ]);
      expect(matches.upsert).not.toHaveBeenCalled();
    });

    describe('the teams of a match already stored', () => {
      const teamEraIds = [HOME_TEAM_ERA_ID, AWAY_TEAM_ERA_ID];

      beforeEach(() => {
        classifier.classify.mockReturnValue('normal');
        matches.resolve.mockResolvedValue({ found: true, id: MATCH_DB_ID });
      });

      it('are replaced before the match is stored as played', async () => {
        await expect(upsertMatch()).resolves.toEqual(UPSERTED);
        expect(matches.resolve).toHaveBeenCalledWith(MATCH_EXTERNAL_IDS[0]);
        expect(plannedMatches.replaceTeams).toHaveBeenCalledWith({
          matchId: MATCH_DB_ID,
          teamEraIds,
        });
        // Teams are only replaced while the match is unplayed.
        expect(
          plannedMatches.replaceTeams.mock.invocationCallOrder[0],
        ).toBeLessThan(defined(matches.upsert.mock.invocationCallOrder[0]));
        expect(errors).toEqual([]);
      });

      it('are looked up under every id the match is upserted under', async () => {
        const predecessor = {
          externalSystemId: TP_SYSTEM_ID,
          externalId: '566088',
        };
        const externalIds = [...MATCH_EXTERNAL_IDS, predecessor];
        identity.externalIds.mockResolvedValue(externalIds);
        matches.resolve
          .mockResolvedValueOnce({ found: false })
          .mockResolvedValueOnce({ found: true, id: MATCH_DB_ID });

        await expect(upsertMatch()).resolves.toEqual(UPSERTED);
        expect(matches.resolve.mock.calls).toEqual([
          [MATCH_EXTERNAL_IDS[0]],
          [predecessor],
        ]);
        expect(plannedMatches.replaceTeams).toHaveBeenCalledWith({
          matchId: MATCH_DB_ID,
          teamEraIds,
        });
      });

      it('are left alone, and the match still upserted, when it is already played', async () => {
        plannedMatches.replaceTeams.mockResolvedValue({ applied: false });

        await expect(upsertMatch()).resolves.toEqual(UPSERTED);
        expect(matches.upsert).toHaveBeenCalledTimes(1);
        expect(errors).toEqual([]);
      });

      it('are not replaced when the match is not stored yet', async () => {
        matches.resolve.mockResolvedValue({ found: false });

        await expect(upsertMatch()).resolves.toEqual(UPSERTED);
        expect(plannedMatches.replaceTeams).not.toHaveBeenCalled();
        expect(matches.upsert).toHaveBeenCalledTimes(1);
      });

      it('record one error, but still let the match be played, when it has surplus teams', async () => {
        plannedMatches.replaceTeams.mockRejectedValue(
          new SurplusMatchTeamsError('three teams'),
        );

        await expect(upsertMatch()).resolves.toEqual(UPSERTED);
        expect(errors).toEqual([
          {
            item: { match: MATCH_TP_ID, teamEraIds },
            message: `Failed to link the teams of match ${MATCH_TP_ID}: three teams`,
          },
        ]);
        expect(matches.upsert).toHaveBeenCalledWith(
          expect.objectContaining({ playedAt: tpMatch().playedDate }),
          {},
        );
      });

      it.each([
        [
          'replacing them',
          () =>
            plannedMatches.replaceTeams.mockRejectedValue(
              new Error('connection lost'),
            ),
        ],
        [
          'looking the match up',
          () => matches.resolve.mockRejectedValue(new Error('connection lost')),
        ],
      ])(
        'record one error, and leave the match unplayed, when %s fails',
        async (_step, fail) => {
          fail();

          await expect(upsertMatch()).resolves.toBeUndefined();
          expect(errors).toEqual([
            {
              item: { match: MATCH_TP_ID, teamEraIds },
              message: `Failed to link the teams of match ${MATCH_TP_ID}: connection lost`,
            },
          ]);
          expect(matches.upsert).not.toHaveBeenCalled();
        },
      );
    });
  });

  describe('syncParticipation', () => {
    const teamEraIds = [HOME_TEAM_ERA_ID, AWAY_TEAM_ERA_ID];
    const sync = () =>
      service.syncParticipation({
        match: tpMatch(),
        context: matchContext(),
        errors,
      });

    it('links both team eras to the match and to its competition', async () => {
      await expect(sync()).resolves.toBe(true);
      expect(matches.upsert).toHaveBeenCalledWith({
        externalIds: MATCH_EXTERNAL_IDS,
        teamEraIds,
      });
      expect(competitions.upsert).toHaveBeenCalledWith({
        externalIds: [
          {
            externalSystemId: TP_SYSTEM_ID,
            externalId: String(COMPETITION_TP_ID),
          },
        ],
        teamEraIds,
      });
      expect(plannedMatches.replaceTeams).not.toHaveBeenCalled();
      expect(errors).toEqual([]);
    });

    it('records one error and skips the competition when linking the match fails', async () => {
      matches.upsert.mockRejectedValue(new Error('boom'));

      await expect(sync()).resolves.toBe(false);
      expect(errors).toEqual([
        {
          item: { match: MATCH_TP_ID, teamEraIds },
          message: `Failed to link the teams of match ${MATCH_TP_ID}: boom`,
        },
      ]);
      expect(competitions.upsert).not.toHaveBeenCalled();
    });

    it('records one error when adding the teams to the competition fails', async () => {
      competitions.upsert.mockRejectedValue(new Error('boom'));

      await expect(sync()).resolves.toBe(false);
      expect(errors).toEqual([
        {
          item: { competition: COMPETITION_TP_ID, teamEraIds },
          message: `Failed to add the teams of match ${MATCH_TP_ID} to competition ${COMPETITION_TP_ID}: boom`,
        },
      ]);
    });
  });

  describe('syncPlannedParticipation', () => {
    const teamEraIds = [HOME_TEAM_ERA_ID, AWAY_TEAM_ERA_ID];
    const sync = () =>
      service.syncPlannedParticipation({
        match: tpMatch(),
        matchId: MATCH_DB_ID,
        context: matchContext(),
        errors,
      });

    it("replaces the match's teams and links both to its competition", async () => {
      await expect(sync()).resolves.toBe(true);
      expect(plannedMatches.replaceTeams).toHaveBeenCalledWith({
        matchId: MATCH_DB_ID,
        teamEraIds,
      });
      expect(matches.upsert).not.toHaveBeenCalled();
      expect(competitions.upsert).toHaveBeenCalledWith({
        externalIds: [
          {
            externalSystemId: TP_SYSTEM_ID,
            externalId: String(COMPETITION_TP_ID),
          },
        ],
        teamEraIds,
      });
      expect(errors).toEqual([]);
    });

    it('records one error naming the match, and skips the competition, when the teams cannot be replaced', async () => {
      plannedMatches.replaceTeams.mockRejectedValue(new Error('surplus teams'));

      await expect(sync()).resolves.toBe(false);
      expect(errors).toEqual([
        {
          item: { match: MATCH_TP_ID, teamEraIds },
          message: `Failed to link the teams of match ${MATCH_TP_ID}: surplus teams`,
        },
      ]);
      expect(competitions.upsert).not.toHaveBeenCalled();
    });
  });
});
