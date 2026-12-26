import type { RulesSet } from '@blood-bowl-tracker/api-contract';
import type { CharacteristicFormat } from '@blood-bowl-tracker/domain-enums';
import type { ImportError, ImportResult } from '@blood-bowl-tracker/import';
import {
  ImportResultService,
  PositionRulesSetsImportService,
} from '@blood-bowl-tracker/import';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { CharacteristicNotationConversionService } from '../shared/characteristic-notation-conversion.service';
import { BblPositionCharacteristicsImportService } from './bbl-position-characteristics-import.service';

/**
 * The canned ImportResult the mocked ImportResultService.result returns.
 * ImportResultService's own `success: errors.length === 0` derivation is
 * covered by packages/import-shared/src/import-result.service.spec.ts; this spec
 * asserts what the service under test *passes to* result() (via
 * `resultArgs()`) and that it returns result()'s value unchanged.
 */
const CANNED_RESULT: ImportResult = {
  success: false,
  imported: -1,
  errors: [{ item: { canned: true }, message: 'canned import result' }],
};

/** The `{ imported, errors }` the service under test handed to ImportResultService.result. */
function resultArgs(importResults: MockProxy<ImportResultService>): {
  imported: number;
  errors: ImportError[];
} {
  return defined(importResults.result.mock.calls[0]?.[0]);
}

function makeRulesSet({
  id,
  name,
  passingFormat,
  agilityFormat = 'plus',
  armourFormat = 'plus',
}: {
  id: number;
  name: string;
  passingFormat: CharacteristicFormat;
  agilityFormat?: CharacteristicFormat;
  armourFormat?: CharacteristicFormat;
}): RulesSet {
  return {
    id,
    name,
    moveFormat: 'bare',
    strengthFormat: 'bare',
    agilityFormat,
    passingFormat,
    armourFormat,
    lastingInjuriesNeverHeal: false,
    createdAt: new Date('2026-01-01'),
  };
}

// CRP predates BB2020: no Passing at all, and Agility/Armour written as bare
// numbers. That bare notation is exactly what the service refuses to
// write a snapshot for. BB2020 has Passing and writes both as roll-to-beat
// targets.
const rulesSetsByName = new Map([
  [
    'CRP',
    makeRulesSet({
      id: 10,
      name: 'CRP',
      passingFormat: 'absent',
      agilityFormat: 'bare',
      armourFormat: 'bare',
    }),
  ],
  ['BB2020', makeRulesSet({ id: 20, name: 'BB2020', passingFormat: 'plus' })],
  // No real rules set both states Agility/Armour as roll-to-beat targets and
  // has no Passing characteristic. This one exists so the passingFormat:
  // 'absent' branch stays covered: the only real rules sets that reach it are
  // bare-notation, and those are skipped before an entry is ever built.
  [
    'NO-PASSING',
    makeRulesSet({ id: 30, name: 'NO-PASSING', passingFormat: 'absent' }),
  ],
]);

describe('BblPositionCharacteristicsImportService', () => {
  let service: BblPositionCharacteristicsImportService;
  let positionRulesSetsImport: MockProxy<PositionRulesSetsImportService>;
  let importResults: MockProxy<ImportResultService>;

  beforeEach(async () => {
    positionRulesSetsImport = mock<PositionRulesSetsImportService>();
    positionRulesSetsImport.syncPositionRulesSets.mockResolvedValue({
      positionRulesSetIds: [1],
    });

    importResults = mock<ImportResultService>();
    importResults.result.mockReturnValue(CANNED_RESULT);

    const moduleRef = await Test.createTestingModule({
      providers: [
        BblPositionCharacteristicsImportService,
        CharacteristicNotationConversionService,
        {
          provide: PositionRulesSetsImportService,
          useValue: positionRulesSetsImport,
        },
        { provide: ImportResultService, useValue: importResults },
      ],
    }).compile();
    service = moduleRef.get(BblPositionCharacteristicsImportService);
  });

  it('syncs a real Passing value to a rules set that has Passing', async () => {
    await service.syncPositionCharacteristics({
      rulesSetIdsByPositionId: new Map([[100, new Set([20])]]),
      characteristicsByPositionId: new Map([
        [100, { move: 6, strength: 4, agility: 4, passing: 6, armour: 10 }],
      ]),
      rulesSetsByName,
    });

    expect(positionRulesSetsImport.syncPositionRulesSets).toHaveBeenCalledWith(
      {
        entries: [
          {
            positionId: 100,
            rulesSetId: 20,
            move: 6,
            strength: 4,
            agility: 4,
            passing: 6,
            armour: 10,
          },
        ],
        insertOnly: true,
      },
      expect.any(Array),
    );
  });

  it('syncs a dash Passing as 0 to a rules set that has Passing', async () => {
    await service.syncPositionCharacteristics({
      rulesSetIdsByPositionId: new Map([[100, new Set([20])]]),
      characteristicsByPositionId: new Map([
        [100, { move: 6, strength: 5, agility: 4, passing: null, armour: 10 }],
      ]),
      rulesSetsByName,
    });

    expect(
      positionRulesSetsImport.syncPositionRulesSets.mock.calls[0]?.[0]
        .entries[0]?.passing,
    ).toBe(0);
  });

  it('syncs Passing as null to a rules set that has no Passing, whatever the page showed', async () => {
    await service.syncPositionCharacteristics({
      rulesSetIdsByPositionId: new Map([[100, new Set([30])]]),
      characteristicsByPositionId: new Map([
        [100, { move: 6, strength: 4, agility: 4, passing: 6, armour: 10 }],
      ]),
      rulesSetsByName,
    });

    const { entries } = defined(
      positionRulesSetsImport.syncPositionRulesSets.mock.calls[0]?.[0],
    );
    expect(defined(entries[0]).passing).toBeNull();
  });

  it('sends an entry only for the rules sets it can represent, skipping bare-notation ones', async () => {
    await service.syncPositionCharacteristics({
      rulesSetIdsByPositionId: new Map([[100, new Set([10, 20])]]),
      characteristicsByPositionId: new Map([
        [100, { move: 6, strength: 5, agility: 4, passing: null, armour: 10 }],
      ]),
      rulesSetsByName,
    });

    expect(positionRulesSetsImport.syncPositionRulesSets).toHaveBeenCalledTimes(
      1,
    );
    // CRP (id 10) states Agility and Armour as bare numbers, which BBL's
    // single BB2020-notation snapshot cannot describe, so no entry is built
    // for it at all and only BB2020 (id 20) is written.
    expect(
      positionRulesSetsImport.syncPositionRulesSets.mock.calls[0]?.[0].entries,
    ).toEqual([
      {
        positionId: 100,
        rulesSetId: 20,
        move: 6,
        strength: 5,
        agility: 4,
        passing: 0,
        armour: 10,
      },
    ]);
    expect(resultArgs(importResults).imported).toBe(1);
  });

  it('sends nothing for a position whose only usage evidence is bare-notation rules sets', async () => {
    await service.syncPositionCharacteristics({
      rulesSetIdsByPositionId: new Map([[100, new Set([10])]]),
      characteristicsByPositionId: new Map([
        [100, { move: 6, strength: 4, agility: 4, passing: 6, armour: 10 }],
      ]),
      rulesSetsByName,
    });

    // Nothing at all is sent, and the skipped position is not counted as
    // imported — the curated batch 002 file is the only source for CRP.
    expect(
      positionRulesSetsImport.syncPositionRulesSets,
    ).not.toHaveBeenCalled();
    expect(resultArgs(importResults)).toEqual({ imported: 0, errors: [] });
  });

  it('sends a separate call per position so one rejection cannot sink another', async () => {
    await service.syncPositionCharacteristics({
      rulesSetIdsByPositionId: new Map([
        [100, new Set([20])],
        [200, new Set([20])],
      ]),
      characteristicsByPositionId: new Map([
        [100, { move: 6, strength: 3, agility: 3, passing: 4, armour: 9 }],
        [200, { move: 5, strength: 3, agility: 3, passing: 4, armour: 8 }],
      ]),
      rulesSetsByName,
    });

    expect(positionRulesSetsImport.syncPositionRulesSets).toHaveBeenCalledTimes(
      2,
    );
  });

  it('skips a position whose characteristics never parsed, without a new error', async () => {
    await service.syncPositionCharacteristics({
      rulesSetIdsByPositionId: new Map([[100, new Set([20])]]),
      characteristicsByPositionId: new Map(),
      rulesSetsByName,
    });

    expect(
      positionRulesSetsImport.syncPositionRulesSets,
    ).not.toHaveBeenCalled();
    expect(resultArgs(importResults)).toEqual({ imported: 0, errors: [] });
  });

  it('counts nothing imported when a position sync is rejected', async () => {
    positionRulesSetsImport.syncPositionRulesSets.mockResolvedValue(undefined);

    await service.syncPositionCharacteristics({
      rulesSetIdsByPositionId: new Map([[100, new Set([20])]]),
      characteristicsByPositionId: new Map([
        [100, { move: 6, strength: 4, agility: 4, passing: 6, armour: 10 }],
      ]),
      rulesSetsByName,
    });

    // syncPositionRulesSets records its own ImportError into the array it was
    // handed; this service only decides not to count the rows.
    expect(resultArgs(importResults).imported).toBe(0);
  });

  it('skips a position mapped to an empty rules-set-id set', async () => {
    await service.syncPositionCharacteristics({
      rulesSetIdsByPositionId: new Map([[100, new Set()]]),
      characteristicsByPositionId: new Map([
        [100, { move: 6, strength: 4, agility: 4, passing: 6, armour: 10 }],
      ]),
      rulesSetsByName,
    });

    expect(
      positionRulesSetsImport.syncPositionRulesSets,
    ).not.toHaveBeenCalled();
    expect(resultArgs(importResults)).toEqual({ imported: 0, errors: [] });
  });

  it('returns the ImportResult the result service built', async () => {
    const outcome = await service.syncPositionCharacteristics({
      rulesSetIdsByPositionId: new Map(),
      characteristicsByPositionId: new Map(),
      rulesSetsByName,
    });

    expect(outcome.result).toBe(CANNED_RESULT);
  });

  it('stores Agility and Armour exactly as scraped for every rules set it writes', async () => {
    await service.syncPositionCharacteristics({
      rulesSetIdsByPositionId: new Map([[100, new Set([20, 30])]]),
      characteristicsByPositionId: new Map([
        [100, { move: 6, strength: 3, agility: 3, passing: 4, armour: 8 }],
      ]),
      rulesSetsByName,
    });

    // Notation conversion only ever rewrites bare-notation values, and those
    // rules sets get no entry, so BBL's own BB2020 figures are
    // stored unchanged for every rules set that survives the filter.
    const { entries } = defined(
      positionRulesSetsImport.syncPositionRulesSets.mock.calls[0]?.[0],
    );
    expect(entries[0]).toMatchObject({
      rulesSetId: 20,
      agility: 3,
      armour: 8,
    });
    expect(entries[1]).toMatchObject({
      rulesSetId: 30,
      agility: 3,
      armour: 8,
    });
  });

  it('writes a rules set with no resolvable entry rather than skipping it', async () => {
    await service.syncPositionCharacteristics({
      // Rules set id 99 is in no rules set map, so nothing tells this service
      // which notation it uses. It is deliberately not treated as one of the
      // skipped bare-notation rules sets: there is no way to tell whether it
      // is one, and an unresolvable rules set already reports its own error
      // elsewhere. The safe fallback is to write it and convert nothing.
      rulesSetIdsByPositionId: new Map([[100, new Set([99])]]),
      characteristicsByPositionId: new Map([
        [100, { move: 6, strength: 3, agility: 3, passing: 4, armour: 8 }],
      ]),
      rulesSetsByName,
    });

    expect(positionRulesSetsImport.syncPositionRulesSets).toHaveBeenCalledTimes(
      1,
    );
    expect(
      positionRulesSetsImport.syncPositionRulesSets.mock.calls[0]?.[0]
        .entries[0],
    ).toMatchObject({ agility: 3, armour: 8 });
  });
});
