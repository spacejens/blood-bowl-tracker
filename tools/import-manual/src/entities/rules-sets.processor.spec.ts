import type { ImportError } from '@blood-bowl-tracker/import';
import { RulesSetsImportService } from '@blood-bowl-tracker/import';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { ManualDataFile } from '../data-file/manual-data-file.schema';
import type { ProcessContext } from '../references/process-context';
import { ReferenceResolverService } from '../references/reference-resolver.service';
import { RulesSetsProcessor } from './rules-sets.processor';

function emptyData(): ManualDataFile {
  return {
    externalSystems: [],
    rulesSets: [],
    leagues: [],
    eras: [],
    races: [],
    positions: [],
    positionRulesSets: [],
    positionRulesSetSkills: [],
    positionRulesSetSkillCategories: [],
    skills: [],
    skillRulesSets: [],
    keywords: [],
    coaches: [],
    teams: [],
    competitions: [],
    sppAwardValues: [],
    advancementCosts: [],
    trophies: [],
    competitionGroups: [],
    trophyAwards: [],
    playerAdvancementOrders: [],
    incompletePlayerFills: [],
    lastingInjuryRepairs: [],
  };
}

function makeContext(data: ManualDataFile): ProcessContext {
  return {
    data,
    systemIds: new Map([['Name', 2]]),
    errors: [],
  };
}

describe('RulesSetsProcessor', () => {
  let processor: RulesSetsProcessor;
  let rulesSets: MockProxy<RulesSetsImportService>;
  let refResolver: MockProxy<ReferenceResolverService>;

  beforeEach(async () => {
    rulesSets = mock<RulesSetsImportService>();
    refResolver = mock<ReferenceResolverService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        RulesSetsProcessor,
        { provide: RulesSetsImportService, useValue: rulesSets },
        { provide: ReferenceResolverService, useValue: refResolver },
      ],
    }).compile();
    processor = moduleRef.get(RulesSetsProcessor);
  });

  it('upserts each rules set and counts it', async () => {
    rulesSets.upsert.mockResolvedValue({
      id: 7,
      name: 'CRP',
      moveFormat: 'bare',
      strengthFormat: 'bare',
      agilityFormat: 'bare',
      passingFormat: 'absent',
      armourFormat: 'bare',
      lastingInjuriesNeverHeal: false,
      createdAt: new Date(),
      created: true,
    });
    const cannedExternalIds = [
      { externalSystemId: 99, externalId: 'canned:crp' },
    ];
    refResolver.toExternalIds.mockReturnValue(cannedExternalIds);
    const data = emptyData();
    data.rulesSets = [
      {
        name: 'CRP',
        moveFormat: 'bare',
        strengthFormat: 'bare',
        agilityFormat: 'bare',
        passingFormat: 'absent',
        armourFormat: 'bare',
        externalIds: [{ system: 'Name', id: 'name:crp' }],
      },
    ];
    const ctx = makeContext(data);

    const count = await processor.process(ctx);

    expect(count).toBe(1);
    expect(refResolver.toExternalIds).toHaveBeenCalledWith(
      defined(data.rulesSets[0]).externalIds,
      ctx.systemIds,
    );
    expect(rulesSets.upsert).toHaveBeenCalledWith(
      {
        name: 'CRP',
        moveFormat: 'bare',
        strengthFormat: 'bare',
        agilityFormat: 'bare',
        passingFormat: 'absent',
        armourFormat: 'bare',
        externalIds: cannedExternalIds,
      },
      ctx.errors,
    );
  });

  it('does not count when the upsert fails', async () => {
    rulesSets.upsert.mockImplementation(
      (_data: unknown, errors: ImportError[]) => {
        errors.push({ item: {}, message: 'boom' });
        return Promise.resolve(undefined);
      },
    );
    const data = emptyData();
    data.rulesSets = [
      { name: 'CRP', externalIds: [{ system: 'Name', id: 'name:crp' }] },
    ];
    const ctx = makeContext(data);

    const count = await processor.process(ctx);

    expect(count).toBe(0);
  });

  it('forwards a stated lastingInjuriesNeverHeal to the rules set upsert', async () => {
    refResolver.toExternalIds.mockReturnValue([
      { externalSystemId: 2, externalId: 'CRP' },
    ]);
    const data = emptyData();
    data.rulesSets = [
      {
        name: 'CRP',
        lastingInjuriesNeverHeal: true,
        externalIds: [{ system: 'Name', id: 'CRP' }],
      },
    ];

    await processor.process(makeContext(data));

    expect(rulesSets.upsert.mock.calls[0]?.[0].lastingInjuriesNeverHeal).toBe(
      true,
    );
  });

  it('passes an omitted lastingInjuriesNeverHeal through undefined, leaving the stored flag alone', async () => {
    refResolver.toExternalIds.mockReturnValue([
      { externalSystemId: 2, externalId: 'CRP' },
    ]);
    const data = emptyData();
    data.rulesSets = [
      { name: 'CRP', externalIds: [{ system: 'Name', id: 'CRP' }] },
    ];

    await processor.process(makeContext(data));

    expect(
      defined(rulesSets.upsert.mock.calls[0]?.[0]).lastingInjuriesNeverHeal,
    ).toBeUndefined();
  });
});
