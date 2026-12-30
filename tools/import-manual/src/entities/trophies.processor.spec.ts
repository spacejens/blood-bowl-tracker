import { TrophiesImportService } from '@blood-bowl-tracker/import';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { ManualDataFile } from '../data-file/manual-data-file.schema';
import type { ProcessContext } from '../references/process-context';
import { ReferenceResolverService } from '../references/reference-resolver.service';
import { TrophiesProcessor } from './trophies.processor';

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
    systemIds: new Map([
      ['Name', 2],
      ['tloeg.bbleague.se', 1],
    ]),
    errors: [],
  };
}

type TrophyEntry = ManualDataFile['trophies'][number];

function gudarnas(overrides: Partial<TrophyEntry> = {}): TrophyEntry {
  return {
    name: 'Gudarnas Förkämpe',
    recipientKind: 'player',
    awardRuleKind: 'manual',
    awardProcedure: 'Rolled by hand.',
    awardRuleMatchEventTypes: [],
    awardRuleExcludedMatchEventTypes: [],
    awardRuleEligiblePositions: [],
    externalIds: [{ system: 'tloeg.bbleague.se', id: 'Gudarnas Förkämpe' }],
    ...overrides,
  };
}

describe('TrophiesProcessor', () => {
  let processor: TrophiesProcessor;
  let trophies: MockProxy<TrophiesImportService>;
  let refResolver: MockProxy<ReferenceResolverService>;

  beforeEach(async () => {
    trophies = mock<TrophiesImportService>();
    refResolver = mock<ReferenceResolverService>();
    refResolver.resolveOptionalRef.mockResolvedValue({
      ok: true,
      id: undefined,
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        TrophiesProcessor,
        { provide: TrophiesImportService, useValue: trophies },
        { provide: ReferenceResolverService, useValue: refResolver },
      ],
    }).compile();
    processor = moduleRef.get(TrophiesProcessor);
  });

  it('upserts a trophy', async () => {
    trophies.upsert.mockResolvedValue({
      id: 31,
      name: 'Chaos Cup',
      recipientKind: 'team',
      description: 'The team that wins after four matches.',
      competitionGroupId: 1,
      leagueId: null,
      awardRuleKind: 'direct_source',
      awardProcedure: null,
      awardRuleRole: null,
      awardRuleTieCutoff: null,
      awardRuleThreshold: null,
      awardRuleMeasure: null,
      grantsSkill: false,
      acceptsNominations: false,
      nominatesSeasonLeaders: false,
      sortOrder: 1000,
      createdAt: new Date(),
      created: true,
    });
    const cannedExternalIds = [
      { externalSystemId: 1, externalId: 'Chaos Cup' },
    ];
    refResolver.toExternalIds.mockReturnValue(cannedExternalIds);
    const data = emptyData();
    data.trophies = [
      {
        name: 'Chaos Cup',
        recipientKind: 'team',
        description: 'The team that wins after four matches.',
        awardRuleKind: 'direct_source',
        awardProcedure: 'Taken from the season standings.',
        awardRuleMatchEventTypes: [],
        awardRuleExcludedMatchEventTypes: [],
        awardRuleEligiblePositions: [],
        externalIds: [{ system: 'tloeg.bbleague.se', id: 'Chaos Cup' }],
      },
    ];
    const ctx = makeContext(data);

    const count = await processor.process(ctx);

    expect(count).toBe(1);
    expect(trophies.upsert).toHaveBeenCalledWith(
      {
        name: 'Chaos Cup',
        recipientKind: 'team',
        description: 'The team that wins after four matches.',
        competitionGroupId: undefined,
        leagueId: undefined,
        awardRuleKind: 'direct_source',
        awardProcedure: 'Taken from the season standings.',
        awardRuleRole: null,
        awardRuleTieCutoff: null,
        awardRuleThreshold: null,
        awardRuleMeasure: null,
        awardRuleMatchEventTypes: [],
        awardRuleExcludedMatchEventTypes: [],
        awardRuleEligiblePositions: [],
        externalIds: cannedExternalIds,
      },
      ctx.errors,
    );
  });

  it('forwards the curated award rule to the trophy upsert', async () => {
    trophies.upsert.mockResolvedValue({
      id: 1,
      name: 'Top Fouler',
      recipientKind: 'player',
      description: null,
      competitionGroupId: 1,
      leagueId: null,
      awardRuleKind: 'direct_source',
      awardProcedure: null,
      awardRuleRole: null,
      awardRuleTieCutoff: null,
      awardRuleThreshold: null,
      awardRuleMeasure: null,
      grantsSkill: false,
      acceptsNominations: false,
      nominatesSeasonLeaders: false,
      sortOrder: 2000,
      createdAt: new Date(),
      created: true,
    });
    refResolver.toExternalIds.mockReturnValue([]);
    const data = emptyData();
    data.trophies = [
      {
        name: 'Top Fouler',
        recipientKind: 'player',
        awardRuleKind: 'max_count',
        awardRuleRole: 'acting',
        awardRuleTieCutoff: 4,
        awardRuleMatchEventTypes: [
          { actionType: 'foul' },
          { consequenceType: 'casualty' },
        ],
        awardRuleExcludedMatchEventTypes: [],
        awardRuleEligiblePositions: [],
        externalIds: [],
      },
    ];

    await processor.process(makeContext(data));

    expect(trophies.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        awardRuleKind: 'max_count',
        awardRuleRole: 'acting',
        awardRuleTieCutoff: 4,
        awardRuleThreshold: null,
        awardRuleMeasure: null,
        awardProcedure: null,
        awardRuleMatchEventTypes: [
          { actionType: 'foul' },
          { consequenceType: 'casualty' },
        ],
        awardRuleExcludedMatchEventTypes: [],
        awardRuleEligiblePositions: [],
      }),
      expect.anything(),
    );
  });

  it('forwards a rule\u2019s eligible positions to the trophy upsert', async () => {
    trophies.upsert.mockResolvedValue({
      id: 2,
      name: 'Bierhallenführer',
      recipientKind: 'player',
      description: null,
      competitionGroupId: 1,
      leagueId: null,
      awardRuleKind: 'max_spp_sum',
      awardProcedure: null,
      awardRuleRole: 'acting',
      awardRuleTieCutoff: 4,
      awardRuleThreshold: null,
      awardRuleMeasure: null,
      grantsSkill: false,
      acceptsNominations: false,
      nominatesSeasonLeaders: false,
      sortOrder: 2000,
      createdAt: new Date(),
      created: true,
    });
    refResolver.toExternalIds.mockReturnValue([]);
    const data = emptyData();
    data.trophies = [
      {
        name: 'Bierhallenführer',
        recipientKind: 'player',
        awardRuleKind: 'max_spp_sum',
        awardRuleRole: 'acting',
        awardRuleTieCutoff: 4,
        awardRuleMatchEventTypes: [],
        awardRuleExcludedMatchEventTypes: [{ actionType: 'mvp_award' }],
        awardRuleEligiblePositions: [
          'Ogre: Ogre Blocker',
          'Ogre: Ogre Runt Punter',
        ],
        externalIds: [],
      },
    ];

    await processor.process(makeContext(data));

    // Passed straight through as curated strings: these are "Name"-system
    // external ids the award computation matches later, not cross-references
    // this processor resolves (no `positions` row exists in this batch).
    expect(trophies.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        awardRuleEligiblePositions: [
          'Ogre: Ogre Blocker',
          'Ogre: Ogre Runt Punter',
        ],
      }),
      expect.anything(),
    );
    expect(refResolver.resolveRef).not.toHaveBeenCalled();
  });

  it('does not count when the upsert fails', async () => {
    trophies.upsert.mockResolvedValue(undefined);
    refResolver.toExternalIds.mockReturnValue([
      { externalSystemId: 1, externalId: 'name:broken' },
    ]);
    const data = emptyData();
    data.trophies = [
      {
        name: 'Broken',
        recipientKind: 'player',
        awardRuleKind: 'manual',
        awardRuleMatchEventTypes: [],
        awardRuleExcludedMatchEventTypes: [],
        awardRuleEligiblePositions: [],
        externalIds: [{ system: 'Name', id: 'name:broken' }],
      },
    ];

    const count = await processor.process(makeContext(data));

    expect(count).toBe(0);
  });

  it('imports every trophy in the section', async () => {
    trophies.upsert.mockResolvedValue({
      id: 1,
      name: 'Major 1st',
      recipientKind: 'team',
      description: null,
      competitionGroupId: 1,
      leagueId: null,
      awardRuleKind: 'direct_source',
      awardProcedure: null,
      awardRuleRole: null,
      awardRuleTieCutoff: null,
      awardRuleThreshold: null,
      awardRuleMeasure: null,
      grantsSkill: false,
      acceptsNominations: false,
      nominatesSeasonLeaders: false,
      sortOrder: 1000,
      createdAt: new Date(),
      created: true,
    });
    refResolver.toExternalIds
      .mockReturnValueOnce([{ externalSystemId: 1, externalId: 'Major 1st' }])
      .mockReturnValueOnce([{ externalSystemId: 1, externalId: 'Season MVP' }]);
    const data = emptyData();
    data.trophies = [
      {
        name: 'Major 1st',
        recipientKind: 'team',
        awardRuleKind: 'direct_source',
        awardRuleMatchEventTypes: [],
        awardRuleExcludedMatchEventTypes: [],
        awardRuleEligiblePositions: [],
        externalIds: [{ system: 'tloeg.bbleague.se', id: 'Major 1st' }],
      },
      {
        name: 'Season MVP',
        recipientKind: 'player',
        awardRuleKind: 'manual',
        awardRuleMatchEventTypes: [],
        awardRuleExcludedMatchEventTypes: [],
        awardRuleEligiblePositions: [],
        externalIds: [{ system: 'tloeg.bbleague.se', id: 'Season MVP' }],
      },
    ];

    const count = await processor.process(makeContext(data));

    expect(count).toBe(2);
    expect(trophies.upsert).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        name: 'Major 1st',
        externalIds: [{ externalSystemId: 1, externalId: 'Major 1st' }],
      }),
      expect.anything(),
    );
    expect(trophies.upsert).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        name: 'Season MVP',
        externalIds: [{ externalSystemId: 1, externalId: 'Season MVP' }],
      }),
      expect.anything(),
    );
  });

  it('resolves the named competition group into the upsert payload', async () => {
    const groupRef = { system: 'Name', id: 'Major Season' };
    refResolver.resolveOptionalRef.mockResolvedValue({ ok: true, id: 4 });
    trophies.upsert.mockResolvedValue({
      id: 8,
      name: 'Major Gold',
      recipientKind: 'team',
      description: null,
      competitionGroupId: 4,
      leagueId: null,
      awardRuleKind: 'direct_source',
      awardProcedure: null,
      awardRuleRole: null,
      awardRuleTieCutoff: null,
      awardRuleThreshold: null,
      awardRuleMeasure: null,
      grantsSkill: false,
      acceptsNominations: false,
      nominatesSeasonLeaders: false,
      sortOrder: 1000,
      createdAt: new Date(),
      created: true,
    });
    refResolver.toExternalIds.mockReturnValue([
      { externalSystemId: 1, externalId: 'Major Gold' },
    ]);
    const data = emptyData();
    data.trophies = [
      {
        name: 'Major Gold',
        recipientKind: 'team',
        externalIds: [{ system: 'tloeg.bbleague.se', id: 'Major Gold' }],
        competitionGroup: groupRef,
        awardRuleKind: 'direct_source',
        awardRuleMatchEventTypes: [],
        awardRuleExcludedMatchEventTypes: [],
        awardRuleEligiblePositions: [],
      },
    ];
    const ctx = makeContext(data);

    expect(await processor.process(ctx)).toBe(1);
    expect(refResolver.resolveOptionalRef).toHaveBeenCalledWith(
      expect.objectContaining({
        ref: groupRef,
        systemIds: ctx.systemIds,
        kind: 'competitionGroup',
      }),
    );
    expect(trophies.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ competitionGroupId: 4 }),
      ctx.errors,
    );
  });

  it('passes no group ref through for a trophy that names none', async () => {
    trophies.upsert.mockResolvedValue({
      id: 9,
      name: 'Ungrouped',
      recipientKind: 'team',
      description: null,
      competitionGroupId: 1,
      leagueId: null,
      awardRuleKind: 'direct_source',
      awardProcedure: null,
      awardRuleRole: null,
      awardRuleTieCutoff: null,
      awardRuleThreshold: null,
      awardRuleMeasure: null,
      grantsSkill: false,
      acceptsNominations: false,
      nominatesSeasonLeaders: false,
      sortOrder: 1000,
      createdAt: new Date(),
      created: true,
    });
    refResolver.toExternalIds.mockReturnValue([
      { externalSystemId: 1, externalId: 'Ungrouped' },
    ]);
    const data = emptyData();
    data.trophies = [
      {
        name: 'Ungrouped',
        recipientKind: 'team',
        externalIds: [{ system: 'tloeg.bbleague.se', id: 'Ungrouped' }],
        awardRuleKind: 'direct_source',
        awardRuleMatchEventTypes: [],
        awardRuleExcludedMatchEventTypes: [],
        awardRuleEligiblePositions: [],
      },
    ];

    expect(await processor.process(makeContext(data))).toBe(1);
    expect(refResolver.resolveOptionalRef).toHaveBeenCalledWith(
      expect.objectContaining({ ref: undefined, kind: 'competitionGroup' }),
    );
    expect(trophies.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ competitionGroupId: undefined }),
      expect.anything(),
    );
  });

  it('skips a trophy whose competition group cannot be resolved', async () => {
    refResolver.resolveOptionalRef.mockResolvedValue({ ok: false });
    const data = emptyData();
    data.trophies = [
      {
        name: 'Major Gold',
        recipientKind: 'team',
        externalIds: [{ system: 'tloeg.bbleague.se', id: 'Major Gold' }],
        competitionGroup: { system: 'Name', id: 'Nonexistent' },
        awardRuleKind: 'direct_source',
        awardRuleMatchEventTypes: [],
        awardRuleExcludedMatchEventTypes: [],
        awardRuleEligiblePositions: [],
      },
    ];

    expect(await processor.process(makeContext(data))).toBe(0);
    expect(trophies.upsert).not.toHaveBeenCalled();
    expect(refResolver.resolveOptionalRef).toHaveBeenCalledWith(
      expect.objectContaining({
        label: 'Cannot import trophy "Major Gold"',
        kind: 'competitionGroup',
      }),
    );
  });

  it('resolves a league reference and passes its id to the upsert', async () => {
    refResolver.resolveOptionalRef.mockImplementation((options) =>
      Promise.resolve(
        options.kind === 'league'
          ? { ok: true, id: 7 }
          : { ok: true, id: undefined },
      ),
    );
    trophies.upsert.mockResolvedValue({
      id: 3,
      name: 'Legendary Player',
      recipientKind: 'player',
      description: null,
      competitionGroupId: 1,
      leagueId: 7,
      awardRuleKind: 'career_threshold',
      awardProcedure: null,
      awardRuleRole: 'acting',
      awardRuleTieCutoff: null,
      awardRuleThreshold: 176,
      awardRuleMeasure: 'spp_sum',
      grantsSkill: false,
      acceptsNominations: false,
      nominatesSeasonLeaders: false,
      sortOrder: 2000,
      createdAt: new Date(),
      created: true,
    });

    const imported = await processor.process(
      makeContext({
        ...emptyData(),
        trophies: [
          {
            name: 'Legendary Player',
            recipientKind: 'player',
            league: { system: 'tloeg.bbleague.se', id: 'tLoEG' },
            awardRuleKind: 'career_threshold',
            awardRuleRole: 'acting',
            awardRuleThreshold: 176,
            awardRuleMeasure: 'spp_sum',
            awardRuleMatchEventTypes: [],
            awardRuleExcludedMatchEventTypes: [],
            awardRuleEligiblePositions: [],
            externalIds: [
              { system: 'tloeg.bbleague.se', id: 'Legendary Player' },
            ],
          },
        ],
      }),
    );

    expect(imported).toBe(1);
    expect(trophies.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ competitionGroupId: undefined, leagueId: 7 }),
      expect.anything(),
    );
  });

  it('skips an entry whose league reference does not resolve', async () => {
    refResolver.resolveOptionalRef.mockImplementation((options) =>
      Promise.resolve(
        options.kind === 'league' ? { ok: false } : { ok: true, id: undefined },
      ),
    );

    const imported = await processor.process(
      makeContext({
        ...emptyData(),
        trophies: [
          {
            name: 'Legendary Player',
            recipientKind: 'player',
            league: { system: 'tloeg.bbleague.se', id: 'nope' },
            awardRuleKind: 'career_threshold',
            awardRuleRole: 'acting',
            awardRuleThreshold: 176,
            awardRuleMeasure: 'spp_sum',
            awardRuleMatchEventTypes: [],
            awardRuleExcludedMatchEventTypes: [],
            awardRuleEligiblePositions: [],
            externalIds: [
              { system: 'tloeg.bbleague.se', id: 'Legendary Player' },
            ],
          },
        ],
      }),
    );

    expect(imported).toBe(0);
    expect(trophies.upsert).not.toHaveBeenCalled();
    expect(refResolver.resolveOptionalRef).toHaveBeenCalledWith(
      expect.objectContaining({
        label: 'Cannot import trophy "Legendary Player"',
        kind: 'league',
      }),
    );
  });

  it('passes both scope ids through undefined when an entry names neither', async () => {
    // Neither-set and both-set are authoring errors the database's own check
    // constraint catches at write time; the processor adds no validation of
    // its own and simply forwards what it resolved.
    refResolver.resolveOptionalRef.mockResolvedValue({
      ok: true,
      id: undefined,
    });
    trophies.upsert.mockResolvedValue({
      id: 3,
      name: 'Orphan',
      recipientKind: 'team',
      description: null,
      competitionGroupId: 1,
      leagueId: null,
      awardRuleKind: 'direct_source',
      awardProcedure: null,
      awardRuleRole: null,
      awardRuleTieCutoff: null,
      awardRuleThreshold: null,
      awardRuleMeasure: null,
      grantsSkill: false,
      acceptsNominations: false,
      nominatesSeasonLeaders: false,
      sortOrder: 1000,
      createdAt: new Date(),
      created: true,
    });

    await processor.process(
      makeContext({
        ...emptyData(),
        trophies: [
          {
            name: 'Orphan',
            recipientKind: 'team',
            awardRuleKind: 'direct_source',
            awardRuleMatchEventTypes: [],
            awardRuleExcludedMatchEventTypes: [],
            awardRuleEligiblePositions: [],
            externalIds: [{ system: 'tloeg.bbleague.se', id: 'Orphan' }],
          },
        ],
      }),
    );

    expect(trophies.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        competitionGroupId: undefined,
        leagueId: undefined,
      }),
      expect.anything(),
    );
  });

  it('forwards a stated skill grant to the trophy upsert', async () => {
    refResolver.toExternalIds.mockReturnValue([
      { externalSystemId: 1, externalId: 'Gudarnas Förkämpe' },
    ]);
    const data = emptyData();
    data.trophies = [gudarnas({ grantsSkill: true })];

    await processor.process(makeContext(data));

    expect(trophies.upsert.mock.calls[0]?.[0].grantsSkill).toBe(true);
  });

  it('passes an omitted skill grant through undefined, leaving the stored flag alone', async () => {
    refResolver.toExternalIds.mockReturnValue([
      { externalSystemId: 1, externalId: 'Gudarnas Förkämpe' },
    ]);
    const data = emptyData();
    data.trophies = [gudarnas()];

    await processor.process(makeContext(data));

    expect(
      defined(trophies.upsert.mock.calls[0]?.[0]).grantsSkill,
    ).toBeUndefined();
  });

  it('forwards a stated nomination flag to the trophy upsert', async () => {
    refResolver.toExternalIds.mockReturnValue([
      { externalSystemId: 1, externalId: 'Gudarnas Förkämpe' },
    ]);
    const data = emptyData();
    data.trophies = [gudarnas({ acceptsNominations: true })];

    await processor.process(makeContext(data));

    expect(trophies.upsert.mock.calls[0]?.[0].acceptsNominations).toBe(true);
  });

  it('passes an omitted nomination flag through undefined, leaving the stored flag alone', async () => {
    refResolver.toExternalIds.mockReturnValue([
      { externalSystemId: 1, externalId: 'Gudarnas Förkämpe' },
    ]);
    const data = emptyData();
    data.trophies = [gudarnas()];

    await processor.process(makeContext(data));

    expect(
      defined(trophies.upsert.mock.calls[0]?.[0]).acceptsNominations,
    ).toBeUndefined();
  });

  it('forwards a stated season leader flag to the trophy upsert', async () => {
    refResolver.toExternalIds.mockReturnValue([
      { externalSystemId: 1, externalId: 'Gudarnas Förkämpe' },
    ]);
    const data = emptyData();
    data.trophies = [gudarnas({ nominatesSeasonLeaders: true })];

    await processor.process(makeContext(data));

    expect(trophies.upsert.mock.calls[0]?.[0].nominatesSeasonLeaders).toBe(
      true,
    );
  });

  it('passes an omitted season leader flag through undefined, leaving the stored flag alone', async () => {
    refResolver.toExternalIds.mockReturnValue([
      { externalSystemId: 1, externalId: 'Gudarnas Förkämpe' },
    ]);
    const data = emptyData();
    data.trophies = [gudarnas()];

    await processor.process(makeContext(data));

    expect(
      defined(trophies.upsert.mock.calls[0]?.[0]).nominatesSeasonLeaders,
    ).toBeUndefined();
  });

  it('forwards a stated sort order to the trophy upsert', async () => {
    refResolver.toExternalIds.mockReturnValue([
      { externalSystemId: 1, externalId: 'Gudarnas Förkämpe' },
    ]);
    const data = emptyData();
    data.trophies = [gudarnas({ sortOrder: 320 })];

    await processor.process(makeContext(data));

    expect(trophies.upsert.mock.calls[0]?.[0].sortOrder).toBe(320);
  });

  it('passes an omitted sort order through undefined, leaving the stored value alone', async () => {
    refResolver.toExternalIds.mockReturnValue([
      { externalSystemId: 1, externalId: 'Gudarnas Förkämpe' },
    ]);
    const data = emptyData();
    data.trophies = [gudarnas()];

    await processor.process(makeContext(data));

    expect(
      defined(trophies.upsert.mock.calls[0]?.[0]).sortOrder,
    ).toBeUndefined();
  });
});
