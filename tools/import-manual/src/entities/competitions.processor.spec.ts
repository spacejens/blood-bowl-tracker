import { CompetitionsImportService } from '@blood-bowl-tracker/import';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { ManualDataFile } from '../data-file/manual-data-file.schema';
import type { ProcessContext } from '../references/process-context';
import { ReferenceResolverService } from '../references/reference-resolver.service';
import { CompetitionsProcessor } from './competitions.processor';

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

/**
 * A canned full-row `upsertCompetitionResult` response for a given id. This
 * spec only asserts what the processor passes to upsertCompetitionResult and
 * how it reads `.id` from the resolved value — the other fields are unused
 * filler needed only to satisfy the widened return type (see
 * packages/import/src/competitions-import.service.ts).
 */
const upsertedCompetition = (id: number) => ({
  id,
  name: 'Some competition',
  type: 'season' as const,
  eraId: 1,
  teamEraIds: [],
  startDate: '2024-01-01',
  endDate: '2024-06-01',
  competitionGroupId: 1,
  createdAt: new Date('2026-01-01'),
  created: true,
});

function makeContext(data: ManualDataFile): ProcessContext {
  return {
    data,
    systemIds: new Map([['Name', 2]]),
    errors: [],
  };
}

describe('CompetitionsProcessor', () => {
  let processor: CompetitionsProcessor;
  let competitions: MockProxy<CompetitionsImportService>;
  let refResolver: MockProxy<ReferenceResolverService>;

  beforeEach(async () => {
    competitions = mock<CompetitionsImportService>();
    refResolver = mock<ReferenceResolverService>();
    // Both the era and the competition-group refs go through
    // resolveOptionalRef; the default here is "resolved to nothing", and the
    // tests that care sequence the two calls explicitly.
    refResolver.resolveOptionalRef.mockResolvedValue({
      ok: true,
      id: undefined,
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        CompetitionsProcessor,
        { provide: CompetitionsImportService, useValue: competitions },
        { provide: ReferenceResolverService, useValue: refResolver },
      ],
    }).compile();
    processor = moduleRef.get(CompetitionsProcessor);
  });

  it('resolves the era ref and upserts', async () => {
    competitions.upsertCompetitionResult.mockResolvedValue(
      upsertedCompetition(77),
    );
    // Call 1 is the era ref; call 2 is the (absent) competition group.
    refResolver.resolveOptionalRef
      .mockResolvedValueOnce({ ok: true, id: 3 })
      .mockResolvedValueOnce({ ok: true, id: undefined });
    const cannedExternalIds = [
      { externalSystemId: 99, externalId: 'canned:major-season-12' },
    ];
    refResolver.toExternalIds.mockReturnValue(cannedExternalIds);
    const data = emptyData();
    data.competitions = [
      {
        name: 'Major Season 12',
        type: 'season',
        era: { system: 'Name', id: 'name:first-era' },
        externalIds: [{ system: 'Name', id: 'name:season-12' }],
      },
    ];
    const ctx = makeContext(data);

    const count = await processor.process(ctx);

    expect(count).toBe(1);
    expect(refResolver.resolveOptionalRef).toHaveBeenCalledWith(
      expect.objectContaining({
        ref: defined(data.competitions[0]).era,
        kind: 'era',
      }),
    );
    expect(refResolver.resolveOptionalRef).toHaveBeenCalledWith(
      expect.objectContaining({
        ref: defined(data.competitions[0]).competitionGroup,
        kind: 'competitionGroup',
      }),
    );
    // The processor must wire each canned resolver output into the exact field
    // the upsert call expects -- not just pass some id through.
    expect(competitions.upsertCompetitionResult).toHaveBeenCalledWith(
      {
        name: 'Major Season 12',
        renameExisting: true,
        type: 'season',
        eraId: 3,
        teamEraIds: [],
        externalIds: cannedExternalIds,
      },
      ctx.errors,
    );
  });

  it('passes a cup type through unchanged', async () => {
    competitions.upsertCompetitionResult.mockResolvedValue(
      upsertedCompetition(78),
    );
    refResolver.resolveOptionalRef.mockResolvedValue({ ok: true, id: 4 });
    refResolver.toExternalIds.mockReturnValue([]);
    const data = emptyData();
    data.competitions = [
      {
        name: 'Ogretoberfest 10',
        type: 'cup',
        era: { system: 'Name', id: 'name:second-era' },
        externalIds: [{ system: 'Name', id: 'name:ogre-10' }],
      },
    ];

    await processor.process(makeContext(data));

    expect(
      competitions.upsertCompetitionResult.mock.calls[0]?.[0],
    ).toMatchObject({ type: 'cup', eraId: 4 });
  });

  it('passes the curated start and end dates through to the upsert', async () => {
    // Batch 001's create path depends on these reaching the API untouched.
    competitions.upsertCompetitionResult.mockResolvedValue(
      upsertedCompetition(79),
    );
    refResolver.resolveOptionalRef.mockResolvedValue({ ok: true, id: 4 });
    refResolver.toExternalIds.mockReturnValue([]);
    const data = emptyData();
    data.competitions = [
      {
        name: 'Major Season 1',
        type: 'season',
        era: { system: 'Name', id: 'name:first-era' },
        startDate: '2011-09-09',
        endDate: '2011-12-18',
        externalIds: [{ system: 'tloeg.bbleague.se', id: '1' }],
      },
    ];

    await processor.process(makeContext(data));

    expect(
      competitions.upsertCompetitionResult.mock.calls[0]?.[0],
    ).toMatchObject({ startDate: '2011-09-09', endDate: '2011-12-18' });
  });

  it('passes both dates through as undefined for an entry that omits them', async () => {
    competitions.upsertCompetitionResult.mockResolvedValue(
      upsertedCompetition(80),
    );
    refResolver.resolveOptionalRef.mockResolvedValue({
      ok: true,
      id: undefined,
    });
    refResolver.toExternalIds.mockReturnValue([]);
    const data = emptyData();
    data.competitions = [
      {
        name: 'Major Season 12',
        externalIds: [{ system: 'tloeg.bbleague.se', id: '35' }],
      },
    ];

    await processor.process(makeContext(data));

    const upsert = defined(
      competitions.upsertCompetitionResult.mock.calls[0]?.[0],
    );
    expect(upsert.startDate).toBeUndefined();
    expect(upsert.endDate).toBeUndefined();
  });

  // Resolution-failure counting (how many ImportErrors get recorded) is the
  // resolver's own behaviour and is covered by
  // reference-resolver.service.spec.ts. This test instead asserts the
  // processor's own logic: an unresolved era must skip the entry (no upsert)
  // and never reach toExternalIds.
  it('skips the competition and never upserts when the era is unresolved', async () => {
    refResolver.resolveOptionalRef.mockResolvedValue({ ok: false });
    const data = emptyData();
    data.competitions = [
      {
        name: 'Orphan Cup',
        type: 'cup',
        era: { system: 'Name', id: 'name:missing-era' },
        externalIds: [{ system: 'Name', id: 'name:orphan-cup' }],
      },
    ];
    const ctx = makeContext(data);

    const count = await processor.process(ctx);

    expect(count).toBe(0);
    expect(competitions.upsertCompetitionResult).not.toHaveBeenCalled();
    expect(refResolver.toExternalIds).not.toHaveBeenCalled();
  });

  it('passes eraId and type through as undefined for a rename-only entry', async () => {
    competitions.upsertCompetitionResult.mockResolvedValue(
      upsertedCompetition(77),
    );
    refResolver.resolveOptionalRef.mockResolvedValue({
      ok: true,
      id: undefined,
    });
    refResolver.toExternalIds.mockReturnValue([]);
    const data = emptyData();
    data.competitions = [
      {
        name: 'Major Season 12',
        externalIds: [{ system: 'tloeg.bbleague.se', id: '35' }],
      },
    ];
    const ctx = makeContext(data);

    const count = await processor.process(ctx);

    expect(count).toBe(1);
    // resolveRef is the non-optional variant: a rename-only entry must never
    // reach it.
    expect(refResolver.resolveRef).not.toHaveBeenCalled();
    expect(competitions.upsertCompetitionResult).toHaveBeenCalledWith(
      {
        name: 'Major Season 12',
        renameExisting: true,
        type: undefined,
        eraId: undefined,
        teamEraIds: [],
        externalIds: [],
      },
      ctx.errors,
    );
  });

  it('does not count when the upsert fails', async () => {
    competitions.upsertCompetitionResult.mockResolvedValue(undefined);
    refResolver.resolveOptionalRef.mockResolvedValue({ ok: true, id: 3 });
    refResolver.toExternalIds.mockReturnValue([]);
    const data = emptyData();
    data.competitions = [
      {
        name: 'Doomed',
        type: 'cup',
        era: { system: 'Name', id: 'name:first-era' },
        externalIds: [{ system: 'Name', id: 'name:doomed' }],
      },
    ];
    const ctx = makeContext(data);

    const count = await processor.process(ctx);

    expect(count).toBe(0);
  });

  it('resolves the named competition group into the upsert payload', async () => {
    const groupRef = { system: 'Name', id: 'Major Season' };
    refResolver.resolveOptionalRef
      .mockResolvedValueOnce({ ok: true, id: 3 })
      .mockResolvedValueOnce({ ok: true, id: 4 });
    competitions.upsertCompetitionResult.mockResolvedValue(
      upsertedCompetition(8),
    );
    refResolver.toExternalIds.mockReturnValue([]);
    const data = emptyData();
    data.competitions = [
      {
        name: 'Major Season 12',
        type: 'season',
        era: { system: 'Name', id: 'name:first-era' },
        externalIds: [],
        competitionGroup: groupRef,
      },
    ];
    const ctx = makeContext(data);

    expect(await processor.process(ctx)).toBe(1);
    expect(refResolver.resolveOptionalRef).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ ref: groupRef, systemIds: ctx.systemIds }),
    );
    expect(competitions.upsertCompetitionResult).toHaveBeenCalledWith(
      expect.objectContaining({
        competitionGroupId: 4,
        renameExisting: true,
      }),
      ctx.errors,
    );
  });

  it('skips a competition whose competition group cannot be resolved', async () => {
    refResolver.resolveOptionalRef
      .mockResolvedValueOnce({ ok: true, id: 3 })
      .mockResolvedValueOnce({ ok: false });
    const data = emptyData();
    data.competitions = [
      {
        name: 'Major Season 12',
        type: 'season',
        era: { system: 'Name', id: 'name:first-era' },
        externalIds: [],
        competitionGroup: { system: 'Name', id: 'Nonexistent' },
      },
    ];

    expect(await processor.process(makeContext(data))).toBe(0);
    expect(competitions.upsertCompetitionResult).not.toHaveBeenCalled();
  });

  it('falls back to the external id in the error label when name is omitted', async () => {
    refResolver.resolveOptionalRef
      .mockResolvedValueOnce({ ok: true, id: 3 })
      .mockResolvedValueOnce({ ok: false });
    const data = emptyData();
    data.competitions = [
      {
        type: 'season',
        era: { system: 'Name', id: 'name:first-era' },
        externalIds: [{ system: 'tloeg.bbleague.se', id: '42' }],
        competitionGroup: { system: 'Name', id: 'Nonexistent' },
      },
    ];

    expect(await processor.process(makeContext(data))).toBe(0);
    expect(competitions.upsertCompetitionResult).not.toHaveBeenCalled();
    const [{ label }] = refResolver.resolveOptionalRef.mock.calls[1] as [
      { label: string },
    ];
    expect(label).toContain('42');
    expect(label).not.toContain('undefined');
  });

  it('labels the era resolution with the competition name', async () => {
    refResolver.resolveOptionalRef.mockResolvedValue({ ok: false });
    const data = emptyData();
    data.competitions = [
      {
        name: 'Spring Cup',
        type: 'season',
        era: { system: 'Name', id: 'name:first-era' },
        externalIds: [{ system: 'tloeg.bbleague.se', id: '42' }],
      },
    ];

    await processor.process(makeContext(data));

    expect(refResolver.resolveOptionalRef).toHaveBeenCalledWith(
      expect.objectContaining({
        label: 'Cannot import competition "Spring Cup"',
        kind: 'era',
      }),
    );
  });

  it('labels the competition group resolution with the competition name', async () => {
    refResolver.resolveOptionalRef
      .mockResolvedValueOnce({ ok: true, id: 3 })
      .mockResolvedValueOnce({ ok: false });
    const data = emptyData();
    data.competitions = [
      {
        name: 'Spring Cup',
        type: 'season',
        era: { system: 'Name', id: 'name:first-era' },
        externalIds: [{ system: 'tloeg.bbleague.se', id: '42' }],
        competitionGroup: { system: 'Name', id: 'Nonexistent' },
      },
    ];

    await processor.process(makeContext(data));

    expect(refResolver.resolveOptionalRef).toHaveBeenCalledWith(
      expect.objectContaining({
        label: 'Cannot import competition "Spring Cup"',
        kind: 'competitionGroup',
      }),
    );
  });
});
