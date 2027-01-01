import { TeamsImportService } from '@blood-bowl-tracker/import';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { ManualDataFile } from '../data-file/manual-data-file.schema';
import type { ProcessContext } from '../references/process-context';
import { ReferenceResolverService } from '../references/reference-resolver.service';
import { TeamsProcessor } from './teams.processor';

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

describe('TeamsProcessor', () => {
  let processor: TeamsProcessor;
  let teams: MockProxy<TeamsImportService>;
  let refResolver: MockProxy<ReferenceResolverService>;

  beforeEach(async () => {
    teams = mock<TeamsImportService>();
    refResolver = mock<ReferenceResolverService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        TeamsProcessor,
        { provide: TeamsImportService, useValue: teams },
        { provide: ReferenceResolverService, useValue: refResolver },
      ],
    }).compile();
    processor = moduleRef.get(TeamsProcessor);
  });

  it('resolves race, coach, and era refs and upserts', async () => {
    teams.upsert.mockResolvedValue({
      id: 99,
      name: 'Grave Diggers',
      raceId: 40,
      coachId: 12,
      eras: [{ id: 1, eraId: 50 }],
      createdAt: new Date(),
      created: true,
    });
    // Calls happen in the order the processor makes them: race, then coach.
    refResolver.resolveOptionalRef
      .mockResolvedValueOnce({ ok: true, id: 40 }) // race
      .mockResolvedValueOnce({ ok: true, id: 12 }); // coach
    refResolver.resolveRefs.mockResolvedValue([50]);
    const cannedExternalIds = [
      { externalSystemId: 99, externalId: 'canned:grave-diggers' },
    ];
    refResolver.toTeamExternalIds.mockReturnValue(cannedExternalIds);
    const data = emptyData();
    data.teams = [
      {
        name: 'Grave Diggers',
        race: { system: 'Name', id: 'name:necromantic' },
        coach: { system: 'Name', id: 'name:bob' },
        eras: [{ system: 'Name', id: 'name:season-12' }],
        externalIds: [{ system: 'Name', id: 'name:grave-diggers' }],
      },
    ];
    const ctx = makeContext(data);

    const count = await processor.process(ctx);

    expect(count).toBe(1);
    // Each canned resolver output must land in the field the processor
    // says it belongs to (raceId vs coachId), not just be passed through.
    expect(teams.upsert).toHaveBeenCalledWith(
      {
        name: 'Grave Diggers',
        renameExisting: true,
        raceId: 40,
        coachId: 12,
        eras: [50],
        externalIds: cannedExternalIds,
      },
      ctx.errors,
    );
    expect(refResolver.resolveOptionalRef).toHaveBeenCalledWith(
      expect.objectContaining({
        ref: defined(data.teams[0]).race,
        kind: 'race',
        label: 'Cannot import team "Grave Diggers"',
      }),
    );
    expect(refResolver.resolveOptionalRef).toHaveBeenCalledWith(
      expect.objectContaining({
        ref: defined(data.teams[0]).coach,
        kind: 'coach',
      }),
    );
    expect(refResolver.resolveRefs).toHaveBeenCalledWith(
      expect.objectContaining({
        refs: defined(data.teams[0]).eras,
        kind: 'era',
      }),
    );
  });

  it('does not count a team whose upsert returns nothing', async () => {
    teams.upsert.mockResolvedValue(
      null as unknown as Awaited<ReturnType<TeamsImportService['upsert']>>,
    );
    refResolver.resolveOptionalRef
      .mockResolvedValueOnce({ ok: true, id: 40 })
      .mockResolvedValueOnce({ ok: true, id: 12 });
    refResolver.resolveRefs.mockResolvedValue([]);
    refResolver.toTeamExternalIds.mockReturnValue([]);
    const data = emptyData();
    data.teams = [
      {
        name: 'Failed',
        race: { system: 'Name', id: 'name:necromantic' },
        coach: { system: 'Name', id: 'name:bob' },
        eras: [],
        externalIds: [{ system: 'Name', id: 'name:failed' }],
      },
    ];

    const count = await processor.process(makeContext(data));

    expect(count).toBe(0);
  });

  it('upserts a team with no eras', async () => {
    teams.upsert.mockResolvedValue({
      id: 100,
      name: 'T',
      raceId: 40,
      coachId: 12,
      eras: [],
      createdAt: new Date(),
      created: true,
    });
    refResolver.resolveOptionalRef
      .mockResolvedValueOnce({ ok: true, id: 40 })
      .mockResolvedValueOnce({ ok: true, id: 12 });
    refResolver.resolveRefs.mockResolvedValue([]);
    refResolver.toTeamExternalIds.mockReturnValue([]);
    const data = emptyData();
    data.teams = [
      {
        name: 'T',
        race: { system: 'Name', id: 'name:necromantic' },
        coach: { system: 'Name', id: 'name:bob' },
        eras: [],
        externalIds: [{ system: 'Name', id: 'name:t' }],
      },
    ];

    const count = await processor.process(makeContext(data));

    expect(count).toBe(1);
    expect(teams.upsert.mock.calls[0]?.[0]).toMatchObject({ eras: [] });
  });

  // Resolution-failure error counting is the resolver's own behaviour and is
  // covered by reference-resolver.service.spec.ts. This test instead asserts
  // the processor's own logic: it must skip the entry (no upsert) and never
  // reach toExternalIds when any reference fails to resolve.
  it('skips the team and never upserts when references are unresolved', async () => {
    refResolver.resolveOptionalRef.mockResolvedValue({ ok: false });
    refResolver.resolveRefs.mockResolvedValue(undefined);
    const data = emptyData();
    data.teams = [
      {
        name: 'Orphan',
        race: { system: 'Name', id: 'name:missing-race' },
        coach: { system: 'Name', id: 'name:missing-coach' },
        eras: [{ system: 'Name', id: 'name:missing-era' }],
        externalIds: [{ system: 'Name', id: 'name:orphan' }],
      },
    ];
    const ctx = makeContext(data);

    const count = await processor.process(ctx);

    expect(count).toBe(0);
    expect(teams.upsert).not.toHaveBeenCalled();
    expect(refResolver.toExternalIds).not.toHaveBeenCalled();
    expect(refResolver.toTeamExternalIds).not.toHaveBeenCalled();
  });

  it('passes raceId and coachId through as undefined for a rename-only entry', async () => {
    teams.upsert.mockResolvedValue({
      id: 42,
      name: 'Gyttjevrålarna FC',
      raceId: 0,
      coachId: 0,
      eras: [],
      createdAt: new Date(),
      created: true,
    });
    refResolver.resolveOptionalRef.mockResolvedValue({
      ok: true,
      id: undefined,
    });
    refResolver.resolveRefs.mockResolvedValue([]);
    refResolver.toTeamExternalIds.mockReturnValue([]);
    const data = emptyData();
    data.teams = [
      {
        name: 'Gyttjevrålarna FC',
        eras: [],
        externalIds: [{ system: 'Name', id: 'gyttjevralarna' }],
      },
    ];
    const ctx = makeContext(data);

    const count = await processor.process(ctx);

    expect(count).toBe(1);
    expect(refResolver.resolveRef).not.toHaveBeenCalled();
    expect(teams.upsert).toHaveBeenCalledWith(
      {
        name: 'Gyttjevrålarna FC',
        renameExisting: true,
        raceId: undefined,
        coachId: undefined,
        eras: [],
        externalIds: [],
      },
      ctx.errors,
    );
  });

  it('still skips the entry when a supplied race ref cannot be resolved', async () => {
    refResolver.resolveOptionalRef
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, id: 8 });
    refResolver.resolveRefs.mockResolvedValue([]);
    const data = emptyData();
    data.teams = [
      {
        name: 'Orphan Team',
        race: { system: 'Name', id: 'missing-race' },
        coach: { system: 'Name', id: 'bob' },
        eras: [],
        externalIds: [{ system: 'Name', id: 'orphan' }],
      },
    ];
    const ctx = makeContext(data);

    const count = await processor.process(ctx);

    expect(count).toBe(0);
    expect(teams.upsert).not.toHaveBeenCalled();
  });

  it("passes an era's externalIds through as the era external ids of the upsert", async () => {
    teams.upsert.mockResolvedValue({
      id: 7,
      name: 'Redfoot Juniorz',
      raceId: 40,
      coachId: 12,
      eras: [{ id: 3, eraId: 50 }],
      createdAt: new Date(),
      created: false,
    });
    refResolver.resolveOptionalRef.mockResolvedValue({
      ok: true,
      id: undefined,
    });
    refResolver.resolveRefs.mockResolvedValue([50]);
    const eraRefs = [
      { system: 'tourplay.net', id: '11106fa7-2679-4ed5-9846-8f8c0902c86e' },
    ];
    const teamRefs = [{ system: 'tourplay.net', id: '46578' }];
    const data = emptyData();
    data.teams = [
      {
        name: 'Redfoot Juniorz',
        eras: [{ system: 'Name', id: 'Third era', externalIds: eraRefs }],
        externalIds: teamRefs,
      },
    ];
    const ctx = makeContext(data);
    const cannedEraIds = [{ externalSystemId: 5, externalId: 'canned:uuid' }];
    const cannedTeamIds = [{ externalSystemId: 5, externalId: 'canned:46578' }];
    refResolver.toExternalIds
      .calledWith(eraRefs, ctx.systemIds)
      .mockReturnValue(cannedEraIds);
    refResolver.toTeamExternalIds
      .calledWith(teamRefs, ctx.systemIds)
      .mockReturnValue(cannedTeamIds);

    const count = await processor.process(ctx);

    expect(count).toBe(1);
    expect(teams.upsert).toHaveBeenCalledWith(
      {
        name: 'Redfoot Juniorz',
        renameExisting: true,
        raceId: undefined,
        coachId: undefined,
        eras: [50],
        eraExternalIds: cannedEraIds,
        externalIds: cannedTeamIds,
      },
      ctx.errors,
    );
  });

  it('leaves eraExternalIds out of the upsert when no era has externalIds', async () => {
    teams.upsert.mockResolvedValue({
      id: 7,
      name: 'T',
      raceId: 40,
      coachId: 12,
      eras: [],
      createdAt: new Date(),
      created: false,
    });
    refResolver.resolveOptionalRef.mockResolvedValue({
      ok: true,
      id: undefined,
    });
    refResolver.resolveRefs.mockResolvedValue([]);
    refResolver.toTeamExternalIds.mockReturnValue([]);
    const data = emptyData();
    data.teams = [
      { name: 'T', eras: [], externalIds: [{ system: 'Name', id: 't' }] },
    ];

    await processor.process(makeContext(data));

    expect(Object.keys(defined(teams.upsert.mock.calls[0]?.[0]))).not.toContain(
      'eraExternalIds',
    );
    expect(refResolver.toTeamExternalIds).toHaveBeenCalledTimes(1);
    expect(refResolver.toExternalIds).not.toHaveBeenCalled();
  });
});
