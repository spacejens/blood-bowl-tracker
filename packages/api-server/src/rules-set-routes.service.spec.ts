import {
  CharacteristicFormatMismatchError,
  KeywordValidationError,
  PositionRulesSetKeywordsService,
  PositionRulesSetSkillCategoriesService,
  PositionRulesSetSkillsService,
  PositionRulesSetsService,
  PositionSkillCategoryValidationError,
  PositionsService,
  PositionValidationError,
  SkillRulesSetsService,
  SkillValidationError,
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

  it('lets an unrelated race/era sync failure through untouched', async () => {
    positions.syncRaceEras.mockRejectedValue(new Error('connection lost'));

    await expect(
      call(service.positionSyncRaceEras().syncRaceEras, {
        positionId: 1,
        raceEras: [{ raceId: 7, eraId: 2 }],
      }),
    ).rejects.toThrow('connection lost');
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

    skillRulesSets.listBySkill.mockResolvedValue([
      {
        rulesSetId: 4,
        rulesSetName: 'BB2020',
        category: 'general',
        isElite: true,
      },
    ]);
    // The rules set's name is not in the contract's output schema.
    await expect(
      call(service.skillRulesSets().list, { skillId: 7 }),
    ).resolves.toEqual([{ rulesSetId: 4, category: 'general', isElite: true }]);
    expect(skillRulesSets.listBySkill).toHaveBeenCalledWith(7);
  });

  it('syncs and lists position starting skills', async () => {
    positionSkills.sync.mockResolvedValue({ positionRulesSetSkillIds: [51] });
    const input = { entries: [{ positionId: 3, rulesSetId: 4, skillId: 7 }] };
    await expect(
      call(service.positionRulesSetSkills().sync, input),
    ).resolves.toEqual({ positionRulesSetSkillIds: [51] });
    expect(positionSkills.sync).toHaveBeenCalledWith(input);

    positionSkills.listByPosition.mockResolvedValue([
      {
        rulesSetId: 4,
        rulesSetName: 'BB2020',
        skillId: 7,
        skillName: 'Block',
        attributeValue: null,
        category: 'general',
      },
    ]);
    // The rules set's and skill's names are not in the contract's output.
    await expect(
      call(service.positionRulesSetSkills().list, { positionId: 3 }),
    ).resolves.toEqual([{ rulesSetId: 4, skillId: 7, attributeValue: null }]);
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

    positionKeywords.listByPosition.mockResolvedValue([
      {
        rulesSetId: 2,
        rulesSetName: 'BB2025',
        keywordId: 3,
        keywordName: 'Goblin',
        kind: 'species',
      },
    ]);
    // The rules set's name is not in the contract's output schema.
    await expect(
      call(service.positionRulesSetKeywords().list, { positionId: 5 }),
    ).resolves.toEqual([
      { rulesSetId: 2, keywordId: 3, keywordName: 'Goblin', kind: 'species' },
    ]);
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
    'lets an unclassified %s sync error through untouched',
    async (_name, procedure, serviceSync) => {
      (
        serviceSync() as unknown as { mockRejectedValue: (e: Error) => void }
      ).mockRejectedValue(new Error('db down'));
      await expect(call(procedure() as never, { entries: [] })).rejects.toThrow(
        'db down',
      );
    },
  );

  it.each<{
    name: string;
    procedure: () => unknown;
    serviceSync: () => unknown;
    error: Error;
  }>([
    {
      name: 'positionRulesSets (format mismatch)',
      procedure: () => service.positionRulesSets().sync,
      serviceSync: () => positionRulesSets.sync,
      error: new CharacteristicFormatMismatchError(
        'Rules set 5 has no Passing',
      ),
    },
    {
      name: 'positionRulesSets (pair named twice)',
      procedure: () => service.positionRulesSets().sync,
      serviceSync: () => positionRulesSets.sync,
      error: new PositionValidationError(
        'Position 3 under rules set 4 appears more than once in the same batch',
      ),
    },
    {
      name: 'skillRulesSets',
      procedure: () => service.skillRulesSets().sync,
      serviceSync: () => skillRulesSets.sync,
      error: new SkillValidationError(
        'Skill 7 under rules set 4 appears twice',
      ),
    },
    {
      name: 'positionRulesSetSkills',
      procedure: () => service.positionRulesSetSkills().sync,
      serviceSync: () => positionSkills.sync,
      error: new SkillValidationError(
        'Skill 7 does not exist under rules set 4',
      ),
    },
    {
      name: 'positionRulesSetKeywords',
      procedure: () => service.positionRulesSetKeywords().sync,
      serviceSync: () => positionKeywords.sync,
      error: new KeywordValidationError(
        'Position 3 has no characteristics recorded under rules set 4, so it cannot carry keywords there',
      ),
    },
    {
      name: 'positionRulesSetSkillCategories',
      procedure: () => service.positionRulesSetSkillCategories().sync,
      serviceSync: () => positionSkillCategories.sync,
      error: new PositionSkillCategoryValidationError(
        'Position 1 under rules set 2 cannot take skill category trait',
      ),
    },
  ])(
    'reports a rejected $name batch as BAD_REQUEST with the service message',
    async ({ procedure, serviceSync, error }) => {
      (
        serviceSync() as { mockRejectedValue: (e: Error) => void }
      ).mockRejectedValue(error);
      await expect(
        call(procedure() as never, { entries: [] }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: error.message });
    },
  );
});
