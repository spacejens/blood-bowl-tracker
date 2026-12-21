import {
  PositionRulesSetKeywordsService,
  PositionRulesSetSkillCategoriesService,
  PositionRulesSetSkillsService,
  PositionRulesSetsService,
  PositionsService,
  PositionValidationError,
  SkillRulesSetsService,
} from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import { call } from '@orpc/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { RulesSetRoutesService } from './rules-set-routes.service';
import { UpsertHandlerService } from './upsert-handler.service';

describe('RulesSetRoutesService', () => {
  let service: RulesSetRoutesService;
  let positionRulesSets: MockProxy<PositionRulesSetsService>;
  let positions: MockProxy<PositionsService>;
  let skillRulesSets: MockProxy<SkillRulesSetsService>;
  let positionSkills: MockProxy<PositionRulesSetSkillsService>;
  let positionKeywords: MockProxy<PositionRulesSetKeywordsService>;
  let positionSkillCategories: MockProxy<PositionRulesSetSkillCategoriesService>;

  beforeEach(async () => {
    positionRulesSets = mock<PositionRulesSetsService>();
    positions = mock<PositionsService>();
    skillRulesSets = mock<SkillRulesSetsService>();
    positionSkills = mock<PositionRulesSetSkillsService>();
    positionKeywords = mock<PositionRulesSetKeywordsService>();
    positionSkillCategories = mock<PositionRulesSetSkillCategoriesService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        RulesSetRoutesService,
        // Pure, dependency-free exception classification (CLAUDE.md carve-out).
        UpsertHandlerService,
        { provide: PositionRulesSetsService, useValue: positionRulesSets },
        { provide: PositionsService, useValue: positions },
        { provide: SkillRulesSetsService, useValue: skillRulesSets },
        { provide: PositionRulesSetSkillsService, useValue: positionSkills },
        {
          provide: PositionRulesSetKeywordsService,
          useValue: positionKeywords,
        },
        {
          provide: PositionRulesSetSkillCategoriesService,
          useValue: positionSkillCategories,
        },
      ],
    }).compile();
    service = moduleRef.get(RulesSetRoutesService);
  });

  it('syncs position characteristics per rules set', async () => {
    positionRulesSets.sync.mockResolvedValue({ positionRulesSetIds: [21] });
    const input = {
      entries: [
        {
          positionId: 3,
          rulesSetId: 4,
          move: 6,
          strength: 3,
          agility: 3,
          passing: 4,
          armour: 9,
        },
      ],
    };

    await expect(
      call(service.positionRulesSets().sync, input),
    ).resolves.toEqual({ positionRulesSetIds: [21] });
    expect(positionRulesSets.sync).toHaveBeenCalledWith(input);
  });

  it('syncs a position race/era join and reports a rejection as BAD_REQUEST', async () => {
    const input = { positionId: 1, raceEras: [{ raceId: 7, eraId: 2 }] };
    positions.syncRaceEras.mockResolvedValueOnce({
      positionId: 1,
      raceEraIds: [10],
    });
    await expect(
      call(service.positionSyncRaceEras().syncRaceEras, input),
    ).resolves.toEqual({ positionId: 1, raceEraIds: [10] });
    expect(positions.syncRaceEras).toHaveBeenCalledWith(input);

    positions.syncRaceEras.mockRejectedValueOnce(
      new PositionValidationError('Race 7 is not available in era 2'),
    );
    await expect(
      call(service.positionSyncRaceEras().syncRaceEras, input),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Race 7 is not available in era 2',
    });
  });

  it('syncs and lists skill rules sets', async () => {
    skillRulesSets.sync.mockResolvedValue({ skillRulesSetIds: [31] });
    const input = {
      entries: [
        {
          skillId: 7,
          rulesSetId: 4,
          category: 'general' as const,
          isElite: false,
        },
      ],
    };
    await expect(call(service.skillRulesSets().sync, input)).resolves.toEqual({
      skillRulesSetIds: [31],
    });
    expect(skillRulesSets.sync).toHaveBeenCalledWith(input);

    skillRulesSets.listBySkill.mockResolvedValue([]);
    await expect(
      call(service.skillRulesSets().list, { skillId: 7 }),
    ).resolves.toEqual([]);
    expect(skillRulesSets.listBySkill).toHaveBeenCalledWith(7);
  });

  it('syncs and lists position starting skills', async () => {
    positionSkills.sync.mockResolvedValue({ positionRulesSetSkillIds: [51] });
    const input = { entries: [{ positionId: 3, rulesSetId: 4, skillId: 7 }] };
    await expect(
      call(service.positionRulesSetSkills().sync, input),
    ).resolves.toEqual({ positionRulesSetSkillIds: [51] });
    expect(positionSkills.sync).toHaveBeenCalledWith(input);

    positionSkills.listByPosition.mockResolvedValue([]);
    await expect(
      call(service.positionRulesSetSkills().list, { positionId: 3 }),
    ).resolves.toEqual([]);
    expect(positionSkills.listByPosition).toHaveBeenCalledWith(3);
  });

  it('syncs and lists position keywords', async () => {
    positionKeywords.sync.mockResolvedValue({
      positionRulesSetKeywordIds: [90],
    });
    const input = { entries: [{ positionId: 3, rulesSetId: 4, keywordId: 7 }] };
    await expect(
      call(service.positionRulesSetKeywords().sync, input),
    ).resolves.toEqual({ positionRulesSetKeywordIds: [90] });
    expect(positionKeywords.sync).toHaveBeenCalledWith(input);

    positionKeywords.listByPosition.mockResolvedValue([]);
    await expect(
      call(service.positionRulesSetKeywords().list, { positionId: 5 }),
    ).resolves.toEqual([]);
    expect(positionKeywords.listByPosition).toHaveBeenCalledWith(5);
  });

  it('syncs position skill categories', async () => {
    positionSkillCategories.sync.mockResolvedValue({
      positionRulesSetSkillCategoryIds: [70],
    });
    const input = {
      entries: [
        {
          positionId: 1,
          rulesSetId: 2,
          primary: ['general' as const],
          secondary: ['agility' as const],
        },
      ],
    };

    await expect(
      call(service.positionRulesSetSkillCategories().sync, input),
    ).resolves.toEqual({ positionRulesSetSkillCategoryIds: [70] });
    expect(positionSkillCategories.sync).toHaveBeenCalledWith(input);
  });

  it.each([
    [
      'positionRulesSets',
      () => service.positionRulesSets().sync,
      () => positionRulesSets.sync,
    ],
    [
      'skillRulesSets',
      () => service.skillRulesSets().sync,
      () => skillRulesSets.sync,
    ],
    [
      'positionRulesSetSkills',
      () => service.positionRulesSetSkills().sync,
      () => positionSkills.sync,
    ],
    [
      'positionRulesSetKeywords',
      () => service.positionRulesSetKeywords().sync,
      () => positionKeywords.sync,
    ],
    [
      'positionRulesSetSkillCategories',
      () => service.positionRulesSetSkillCategories().sync,
      () => positionSkillCategories.sync,
    ],
  ])(
    'does not map an unclassified %s sync error to BAD_REQUEST',
    async (_name, procedure, serviceSync) => {
      (
        serviceSync() as unknown as { mockRejectedValue: (e: Error) => void }
      ).mockRejectedValue(new Error('db down'));
      await expect(
        call(procedure() as never, { entries: [] }),
      ).rejects.not.toMatchObject({ code: 'BAD_REQUEST' });
    },
  );
});
