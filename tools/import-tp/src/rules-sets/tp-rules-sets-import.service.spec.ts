import type { Era } from '@blood-bowl-tracker/api-contract';
import type { ImportError } from '@blood-bowl-tracker/import';
import {
  ExternalSystemBootstrapService,
  ImportResultService,
  NameExternalIdService,
  RulesSetsImportService,
  TP_EXTERNAL_SYSTEM,
  TP_EXTERNAL_SYSTEM_NAME,
} from '@blood-bowl-tracker/import';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { Mock, MockInstance } from 'vitest';
import { describe, expect, it, vi } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { curatedEra } from '../import-package.test-helpers';
import { TpRulesSetsImportService } from './tp-rules-sets-import.service';

interface MakeServiceOptions {
  bootstrap: Mock<ExternalSystemBootstrapService['bootstrap']>;
  upsertRulesSet: Mock<RulesSetsImportService['upsert']>;
}

type RulesSetRecord = Awaited<ReturnType<RulesSetsImportService['upsert']>>;

/** A full upsert result for the tests that only care about a rules set's identity. */
function rulesSetRecord(id: number, name: string): NonNullable<RulesSetRecord> {
  return {
    id,
    name,
    moveFormat: 'bare',
    strengthFormat: 'bare',
    agilityFormat: 'plus',
    passingFormat: 'plus',
    armourFormat: 'plus',
    lastingInjuriesNeverHeal: false,
    createdAt: new Date('2024-01-01T00:00:00Z'),
    created: true,
  };
}

type ResultSpy = MockInstance<ImportResultService['result']>;

/** The `{ imported, errors }` the service under test handed to ImportResultService.result. */
function resultArgs(resultSpy: ResultSpy): {
  imported: number;
  errors: ImportError[];
} {
  return defined(resultSpy.mock.calls[0]?.[0]);
}

async function makeService({
  bootstrap,
  upsertRulesSet,
}: MakeServiceOptions): Promise<{
  service: TpRulesSetsImportService;
  resultSpy: ResultSpy;
}> {
  const rulesSetsImport = mock<RulesSetsImportService>();
  rulesSetsImport.upsert.mockImplementation(upsertRulesSet);
  const externalSystemBootstrap = mock<ExternalSystemBootstrapService>();
  externalSystemBootstrap.bootstrap.mockImplementation(bootstrap);

  const moduleRef = await Test.createTestingModule({
    providers: [
      TpRulesSetsImportService,
      { provide: RulesSetsImportService, useValue: rulesSetsImport },
      {
        provide: ExternalSystemBootstrapService,
        useValue: externalSystemBootstrap,
      },
      // Pure and constructor-free (CLAUDE.md carve-out): these run for real.
      NameExternalIdService,
      ImportResultService,
    ],
  }).compile();
  return {
    service: moduleRef.get(TpRulesSetsImportService),
    resultSpy: vi.spyOn(moduleRef.get(ImportResultService), 'result'),
  };
}

/** Curated eras as the eras step returns them, keyed by configured name. */
const erasByName = new Map<string, Era>([
  ['Third era', curatedEra({ name: 'Third era', rulesSetNames: ['LRB6'] })],
  [
    'Fourth era',
    curatedEra({ name: 'Fourth era', rulesSetNames: ['BB2020', 'LRB6'] }),
  ],
]);

describe('TpRulesSetsImportService', () => {
  it('attaches the TP id to each distinct curated rules set, found by its Name id', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsertRulesSet = vi
      .fn<RulesSetsImportService['upsert']>()
      .mockResolvedValueOnce(rulesSetRecord(100, 'LRB6'))
      .mockResolvedValueOnce(rulesSetRecord(200, 'BB2020'));
    const { service, resultSpy } = await makeService({
      bootstrap,
      upsertRulesSet,
    });

    await service.importRulesSets(erasByName);

    const { imported, errors } = resultArgs(resultSpy);
    expect(imported).toBe(2);
    expect(errors).toEqual([]);
    expect(bootstrap).toHaveBeenCalledWith([
      TP_EXTERNAL_SYSTEM,
      { name: 'Name', category: 'bookkeeping' },
    ]);
    // Distinct across the curated eras, first-seen order: LRB6 then BB2020.
    expect(upsertRulesSet).toHaveBeenCalledTimes(2);
    expect(upsertRulesSet).toHaveBeenNthCalledWith(
      1,
      {
        externalIds: [
          { externalSystemId: 2, externalId: 'LRB6' },
          { externalSystemId: 1, externalId: 'LRB6' },
        ],
      },
      expect.any(Array),
    );
    expect(upsertRulesSet).toHaveBeenNthCalledWith(
      2,
      {
        externalIds: [
          { externalSystemId: 2, externalId: 'BB2020' },
          { externalSystemId: 1, externalId: 'BB2020' },
        ],
      },
      expect.any(Array),
    );
  });

  it('upserts nothing when no era was imported', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsertRulesSet = vi.fn<RulesSetsImportService['upsert']>();
    const { service, resultSpy } = await makeService({
      bootstrap,
      upsertRulesSet,
    });

    await service.importRulesSets(new Map());

    expect(resultArgs(resultSpy)).toEqual({ imported: 0, errors: [] });
    expect(upsertRulesSet).not.toHaveBeenCalled();
  });

  it('records one error and imports nothing when an external system upsert fails', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({
        ok: false,
        error: {
          item: { externalSystems: [TP_EXTERNAL_SYSTEM_NAME, 'Name'] },
          message: 'network timeout',
        },
      });
    const upsertRulesSet = vi.fn<RulesSetsImportService['upsert']>();
    const { service, resultSpy } = await makeService({
      bootstrap,
      upsertRulesSet,
    });

    await service.importRulesSets(erasByName);

    const { errors } = resultArgs(resultSpy);
    expect(errors).toHaveLength(1);
    const error = defined(errors[0]);
    expect(error.message).toBe('network timeout');
    expect(error.item).toEqual({
      externalSystems: [TP_EXTERNAL_SYSTEM_NAME, 'Name'],
    });
    expect(upsertRulesSet).not.toHaveBeenCalled();
  });

  it('keeps only the upsert error for a rules set missing from the catalog, and imports the rest', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const missingField = {
      item: { externalIds: [] },
      message: 'Failed to import rules set "BB2020": name is required',
    };
    const upsertRulesSet = vi
      .fn<RulesSetsImportService['upsert']>()
      .mockResolvedValueOnce(rulesSetRecord(100, 'LRB6'))
      .mockImplementationOnce((_data: unknown, errors: unknown[]) => {
        errors.push(missingField);
        return Promise.resolve(undefined);
      });
    const { service, resultSpy } = await makeService({
      bootstrap,
      upsertRulesSet,
    });

    await service.importRulesSets(erasByName);

    expect(resultArgs(resultSpy)).toEqual({
      imported: 1,
      errors: [missingField],
    });
  });

  it('returns the ImportResult built by ImportResultService unchanged', async () => {
    const bootstrap = vi
      .fn<ExternalSystemBootstrapService['bootstrap']>()
      .mockResolvedValue({ ok: true, ids: [1, 2] });
    const upsertRulesSet = vi
      .fn<RulesSetsImportService['upsert']>()
      .mockResolvedValueOnce(rulesSetRecord(100, 'LRB6'))
      .mockResolvedValueOnce(rulesSetRecord(200, 'BB2020'));
    const { service, resultSpy } = await makeService({
      bootstrap,
      upsertRulesSet,
    });

    const result = await service.importRulesSets(erasByName);

    expect(result).toBe(defined(resultSpy.mock.results[0]).value);
  });
});
