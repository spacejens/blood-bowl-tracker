import type { ImportError } from '@blood-bowl-tracker/api-contract';
import type { ExternalSystem } from '@blood-bowl-tracker/db';
import { TP_EXTERNAL_SYSTEM } from '@blood-bowl-tracker/domain-enums';
import {
  CompetitionsService,
  ExternalSystemsService,
  TeamsService,
} from '@blood-bowl-tracker/game-data';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import-shared';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import {
  AWAY_ROSTER_ID,
  AWAY_TEAM_ERA_ID,
  COMPETITION_ID,
  COMPETITION_TP_ID,
  ERA_ID,
  HOME_ROSTER_ID,
  HOME_TEAM_ERA_ID,
  MATCH_TP_ID,
  matchContext,
  TP_SYSTEM_ID,
  tpMatch,
} from './tp-match.test-helpers';
import { TpMatchContextService } from './tp-match-context.service';

const COMPETITION_ROW = {
  id: COMPETITION_ID,
  name: 'tLoEGBBL Säsong 30',
  type: 'season' as const,
  eraId: ERA_ID,
  startDate: '2026-01-10',
  endDate: '2026-06-20',
};

describe('TpMatchContextService', () => {
  let service: TpMatchContextService;
  let externalSystems: MockProxy<ExternalSystemsService>;
  let competitions: MockProxy<CompetitionsService>;
  let teams: MockProxy<TeamsService>;
  let errors: ImportError[];

  beforeEach(async () => {
    externalSystems = mock<ExternalSystemsService>();
    competitions = mock<CompetitionsService>();
    teams = mock<TeamsService>();
    errors = [];
    externalSystems.upsert.mockResolvedValue({
      system: mock<ExternalSystem>({ id: TP_SYSTEM_ID }),
      created: false,
    });
    competitions.resolve.mockResolvedValue({ found: true, id: COMPETITION_ID });
    competitions.findById.mockResolvedValue(COMPETITION_ROW);
    teams.resolveBatch.mockResolvedValue([
      { found: true, id: 501 },
      { found: true, id: 502 },
    ]);
    teams.findTeamEraId
      .mockResolvedValueOnce(HOME_TEAM_ERA_ID)
      .mockResolvedValueOnce(AWAY_TEAM_ERA_ID);
    teams.findExternalIds.mockResolvedValue(new Map());
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpMatchContextService,
        ImportResultService,
        UpsertRecorderService,
        TpIdShapeService,
        { provide: ExternalSystemsService, useValue: externalSystems },
        { provide: CompetitionsService, useValue: competitions },
        { provide: TeamsService, useValue: teams },
      ],
    }).compile();
    service = moduleRef.get(TpMatchContextService);
  });

  const resolve = () =>
    service.resolve({
      match: tpMatch(),
      competitionTpId: COMPETITION_TP_ID,
      errors,
    });

  it('resolves the TP system, competition, era and both team eras', async () => {
    await expect(resolve()).resolves.toEqual(matchContext());
    expect(externalSystems.upsert).toHaveBeenCalledWith(TP_EXTERNAL_SYSTEM);
    expect(competitions.resolve).toHaveBeenCalledWith({
      externalSystemId: TP_SYSTEM_ID,
      externalId: String(COMPETITION_TP_ID),
    });
    expect(competitions.findById).toHaveBeenCalledWith(COMPETITION_ID);
    expect(teams.resolveBatch).toHaveBeenCalledWith([
      { externalSystemId: TP_SYSTEM_ID, externalId: HOME_ROSTER_ID },
      { externalSystemId: TP_SYSTEM_ID, externalId: AWAY_ROSTER_ID },
    ]);
    expect(teams.findTeamEraId).toHaveBeenNthCalledWith(1, 501, ERA_ID);
    expect(teams.findTeamEraId).toHaveBeenNthCalledWith(2, 502, ERA_ID);
    expect(errors).toEqual([]);
  });

  it("never reads a numeric-id team's stored ids", async () => {
    await resolve();

    expect(teams.findExternalIds).not.toHaveBeenCalled();
  });

  it('records one error and resolves nothing when the TP system cannot be set up', async () => {
    externalSystems.upsert.mockRejectedValue(new Error('db down'));

    await expect(resolve()).resolves.toBeUndefined();
    expect(errors).toEqual([
      {
        item: { externalSystems: [TP_EXTERNAL_SYSTEM.name] },
        message: 'db down',
      },
    ]);
    expect(competitions.resolve).not.toHaveBeenCalled();
  });

  it('records one error naming the competition when it is not imported', async () => {
    competitions.resolve.mockResolvedValue({ found: false });

    await expect(resolve()).resolves.toBeUndefined();
    expect(errors).toEqual([
      {
        item: { match: MATCH_TP_ID, competition: COMPETITION_TP_ID },
        message: `Skipping match ${MATCH_TP_ID}: its competition (TP id ${COMPETITION_TP_ID}) is not imported.`,
      },
    ]);
    expect(competitions.findById).not.toHaveBeenCalled();
  });

  it('records the same error when the resolved competition row cannot be read', async () => {
    competitions.findById.mockResolvedValue(undefined);

    await expect(resolve()).resolves.toBeUndefined();
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toContain('is not imported');
  });

  it('records one error naming every roster whose team era is missing', async () => {
    teams.resolveBatch.mockResolvedValue([
      { found: false },
      { found: true, id: 502 },
    ]);
    teams.findTeamEraId.mockReset();
    teams.findTeamEraId.mockResolvedValue(undefined);

    await expect(resolve()).resolves.toBeUndefined();
    expect(errors).toEqual([
      {
        item: { match: MATCH_TP_ID, rosters: [HOME_ROSTER_ID, AWAY_ROSTER_ID] },
        message: `Skipping match ${MATCH_TP_ID}: could not resolve the team era of roster(s) ${HOME_ROSTER_ID}, ${AWAY_ROSTER_ID} in its competition's era.`,
      },
    ]);
  });

  it('names only the home roster when only the home team era is missing', async () => {
    teams.findTeamEraId.mockReset();
    teams.findTeamEraId
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(AWAY_TEAM_ERA_ID);

    await expect(resolve()).resolves.toBeUndefined();
    expect(errors[0]?.item).toEqual({
      match: MATCH_TP_ID,
      rosters: [HOME_ROSTER_ID],
    });
  });

  it('names only the away roster when only the away team is not found', async () => {
    teams.resolveBatch.mockResolvedValue([
      { found: true, id: 501 },
      { found: false },
    ]);

    await expect(resolve()).resolves.toBeUndefined();
    expect(teams.findTeamEraId).toHaveBeenCalledTimes(1);
    expect(errors[0]?.item).toEqual({
      match: MATCH_TP_ID,
      rosters: [AWAY_ROSTER_ID],
    });
  });

  it('names only the roster whose team era is missing', async () => {
    teams.findTeamEraId.mockReset();
    teams.findTeamEraId
      .mockResolvedValueOnce(HOME_TEAM_ERA_ID)
      .mockResolvedValueOnce(undefined);

    await expect(resolve()).resolves.toBeUndefined();
    expect(errors[0]?.item).toEqual({
      match: MATCH_TP_ID,
      rosters: [AWAY_ROSTER_ID],
    });
  });

  describe('a team TP names by UUID', () => {
    const UUID = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
    const resolveUuidHome = (legacyId?: string) =>
      service.resolve({
        match: tpMatch({
          homeTeamTpId: UUID,
          ...(legacyId === undefined ? {} : { homeTeamLegacyTpId: legacyId }),
        }),
        competitionTpId: COMPETITION_TP_ID,
        errors,
      });

    it('is looked up again by its old numeric id when its UUID is unknown', async () => {
      teams.resolveBatch
        .mockResolvedValueOnce([{ found: false }, { found: true, id: 502 }])
        .mockResolvedValueOnce([{ found: true, id: 501 }]);

      await expect(resolveUuidHome('220540')).resolves.toEqual(matchContext());
      expect(teams.resolveBatch).toHaveBeenNthCalledWith(2, [
        { externalSystemId: TP_SYSTEM_ID, externalId: '220540' },
      ]);
      expect(teams.findTeamEraId).toHaveBeenNthCalledWith(1, 501, ERA_ID);
      expect(errors).toEqual([]);
    });

    it('is not looked up again when its UUID is found', async () => {
      await expect(resolveUuidHome('220540')).resolves.toEqual(matchContext());
      expect(teams.resolveBatch).toHaveBeenCalledTimes(1);
    });

    it('carries the old numeric ids its team row stores, even when the match names none', async () => {
      teams.findExternalIds.mockResolvedValue(
        new Map([[501, ['220540', UUID, '220541']]]),
      );

      await expect(resolveUuidHome()).resolves.toEqual(
        matchContext({ homeTeamLegacyTpIds: ['220540', '220541'] }),
      );
      expect(teams.findExternalIds).toHaveBeenCalledTimes(1);
      expect(teams.findExternalIds).toHaveBeenCalledWith([501], TP_SYSTEM_ID);
    });

    it('carries no old id when its team row stores none', async () => {
      teams.findExternalIds.mockResolvedValue(new Map([[501, [UUID]]]));

      await expect(resolveUuidHome()).resolves.toEqual(matchContext());
    });

    it('is not looked up again without an old numeric id', async () => {
      teams.resolveBatch.mockResolvedValueOnce([
        { found: false },
        { found: true, id: 502 },
      ]);
      teams.findTeamEraId.mockReset();
      teams.findTeamEraId.mockResolvedValue(AWAY_TEAM_ERA_ID);

      await expect(resolveUuidHome()).resolves.toBeUndefined();
      expect(teams.resolveBatch).toHaveBeenCalledTimes(1);
      expect(errors[0]?.item).toEqual({ match: MATCH_TP_ID, rosters: [UUID] });
    });

    it('is reported by its UUID when its old numeric id is unknown too', async () => {
      teams.resolveBatch
        .mockResolvedValueOnce([{ found: false }, { found: true, id: 502 }])
        .mockResolvedValueOnce([{ found: false }]);
      teams.findTeamEraId.mockReset();
      teams.findTeamEraId.mockResolvedValue(AWAY_TEAM_ERA_ID);

      await expect(resolveUuidHome('220540')).resolves.toBeUndefined();
      expect(errors[0]?.item).toEqual({ match: MATCH_TP_ID, rosters: [UUID] });
    });

    it('keeps each side its own team when both are looked up again', async () => {
      const AWAY_UUID = 'f0000000-0000-4000-8000-000000000000';
      teams.resolveBatch
        .mockResolvedValueOnce([{ found: false }, { found: false }])
        .mockResolvedValueOnce([
          { found: true, id: 501 },
          { found: true, id: 502 },
        ]);
      teams.findExternalIds.mockResolvedValue(
        new Map([
          [501, ['220540']],
          [502, ['220524']],
        ]),
      );

      await expect(
        service.resolve({
          match: tpMatch({
            homeTeamTpId: UUID,
            homeTeamLegacyTpId: '220540',
            awayTeamTpId: AWAY_UUID,
            awayTeamLegacyTpId: '220524',
          }),
          competitionTpId: COMPETITION_TP_ID,
          errors,
        }),
      ).resolves.toEqual(
        matchContext({
          homeTeamLegacyTpIds: ['220540'],
          awayTeamLegacyTpIds: ['220524'],
        }),
      );
      expect(teams.findExternalIds).toHaveBeenCalledWith(
        [501, 502],
        TP_SYSTEM_ID,
      );
      expect(teams.resolveBatch).toHaveBeenNthCalledWith(2, [
        { externalSystemId: TP_SYSTEM_ID, externalId: '220540' },
        { externalSystemId: TP_SYSTEM_ID, externalId: '220524' },
      ]);
      expect(teams.findTeamEraId).toHaveBeenNthCalledWith(1, 501, ERA_ID);
      expect(teams.findTeamEraId).toHaveBeenNthCalledWith(2, 502, ERA_ID);
      expect(errors).toEqual([]);
    });
  });

  it('never looks a numeric-id team up again by another numeric id', async () => {
    teams.resolveBatch.mockResolvedValueOnce([
      { found: false },
      { found: true, id: 502 },
    ]);
    teams.findTeamEraId.mockReset();
    teams.findTeamEraId.mockResolvedValue(AWAY_TEAM_ERA_ID);

    await expect(
      service.resolve({
        match: tpMatch({ homeTeamLegacyTpId: '220540' }),
        competitionTpId: COMPETITION_TP_ID,
        errors,
      }),
    ).resolves.toBeUndefined();
    expect(teams.resolveBatch).toHaveBeenCalledTimes(1);
    expect(errors[0]?.item).toEqual({
      match: MATCH_TP_ID,
      rosters: [HOME_ROSTER_ID],
    });
  });
});
