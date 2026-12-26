import type { Db } from '@blood-bowl-tracker/db';
import { DB, rulesSets } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractAllFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import {
  RulesSetsService,
  RulesSetUpsertConflictError,
} from './rules-sets.service';

const fakeRulesSet = {
  id: 1,
  name: 'BB2020',
  createdAt: new Date('2026-01-01'),
};

describe('RulesSetsService', () => {
  let service: RulesSetsService;

  async function build(...rowsPerQuery: unknown[][]): Promise<{
    db: Db;
    chains: QueryChain[];
  }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [RulesSetsService, { provide: DB, useValue: db }],
    }).compile();
    service = moduleRef.get(RulesSetsService);
    return { db, chains };
  }

  const baseData = {
    name: 'BB2020',
    externalIds: [{ externalSystemId: 1, externalId: 'BB2020' }],
  };

  it('creates a new rules set when no external IDs match', async () => {
    // query 0: external-id lookup finds nothing; query 1: the insert
    // returns the row; query 2: the one external ID is new and gets
    // inserted.
    const { db, chains } = await build([], [fakeRulesSet]);

    const result = await service.upsert(baseData);

    expect(result).toEqual({ rulesSet: fakeRulesSet, created: true });
    expect(chains).toHaveLength(3);
    expect(db.insert).toHaveBeenCalledWith(rulesSets);
    expect(db.update).not.toHaveBeenCalled();
  });

  it('writes the characteristic formats supplied by the upsert', async () => {
    // query 0: external-id lookup finds nothing; query 1: the insert
    // returns the row; query 2: the one external ID is new and gets
    // inserted.
    const { chains } = await build([], [fakeRulesSet]);

    await service.upsert({
      name: 'BB2020',
      moveFormat: 'bare',
      strengthFormat: 'bare',
      agilityFormat: 'plus',
      passingFormat: 'plus',
      armourFormat: 'plus',
      externalIds: [{ externalSystemId: 1, externalId: 'BB2020' }],
    });

    expect(firstCallArg(defined(chains[1]).values)).toEqual({
      name: 'BB2020',
      moveFormat: 'bare',
      strengthFormat: 'bare',
      agilityFormat: 'plus',
      passingFormat: 'plus',
      armourFormat: 'plus',
    });
  });

  it('updates the matching rules set when exactly one external ID matches', async () => {
    const { db, chains } = await build(
      [{ ownerId: 1, externalSystemId: 1, externalId: 'BB2020' }],
      [fakeRulesSet],
    );

    const result = await service.upsert(baseData);

    expect(result.created).toBe(false);
    expect(chains).toHaveLength(2);
    expect(db.update).toHaveBeenCalledWith(rulesSets);
  });

  it('writes a stated lastingInjuriesNeverHeal on the update path', async () => {
    const { chains } = await build(
      [{ ownerId: 1, externalSystemId: 1, externalId: 'BB2020' }],
      [fakeRulesSet],
    );

    await service.upsert({ ...baseData, lastingInjuriesNeverHeal: true });

    expect(firstCallArg(defined(chains[1]).set)).toMatchObject({
      lastingInjuriesNeverHeal: true,
    });
  });

  it('writes a stated lastingInjuriesNeverHeal on the insert path', async () => {
    const { chains } = await build([], [fakeRulesSet]);

    await service.upsert({ ...baseData, lastingInjuriesNeverHeal: true });

    expect(firstCallArg(defined(chains[1]).values)).toMatchObject({
      lastingInjuriesNeverHeal: true,
    });
  });

  it('leaves lastingInjuriesNeverHeal out of the update when the payload omits it', async () => {
    const { chains } = await build(
      [{ ownerId: 1, externalSystemId: 1, externalId: 'BB2020' }],
      [fakeRulesSet],
    );

    await service.upsert(baseData);

    expect(firstCallArg(defined(chains[1]).set)).not.toHaveProperty(
      'lastingInjuriesNeverHeal',
    );
  });

  it('inserts no lastingInjuriesNeverHeal for a new rules set whose payload omits it, so the column default applies', async () => {
    const { chains } = await build([], [fakeRulesSet]);

    await service.upsert(baseData);

    expect(firstCallArg(defined(chains[1]).values)).not.toHaveProperty(
      'lastingInjuriesNeverHeal',
    );
  });

  it('throws RulesSetUpsertConflictError when external IDs match different rules sets', async () => {
    const { db, chains } = await build([
      { ownerId: 1, externalSystemId: 1, externalId: 'BB2020' },
      { ownerId: 2, externalSystemId: 2, externalId: 'BB2020' },
    ]);

    await expect(service.upsert(baseData)).rejects.toThrow(
      RulesSetUpsertConflictError,
    );
    expect(chains).toHaveLength(1);
    expect(db.insert).not.toHaveBeenCalled();
    expect(db.update).not.toHaveBeenCalled();
  });

  it('re-selects instead of updating when the payload carries no fields', async () => {
    // query 0: the external-id lookup matches rules set 1; query 1: the
    // re-select of the untouched row (no update is issued at all).
    const { db, chains } = await build(
      [{ ownerId: 1, externalSystemId: 1, externalId: 'BB2020' }],
      [fakeRulesSet],
    );

    const result = await service.upsert({
      externalIds: [{ externalSystemId: 1, externalId: 'BB2020' }],
    });

    expect(db.update).not.toHaveBeenCalled();
    expect(result).toEqual({ rulesSet: fakeRulesSet, created: false });
    expect(chains).toHaveLength(2);
  });

  describe('listByEra', () => {
    it("returns the era's rules sets", async () => {
      const bb2020 = { ...fakeRulesSet, moveFormat: 'bare' as const };
      await build([{ rulesSet: bb2020 }]);

      await expect(service.listByEra(40)).resolves.toEqual([bb2020]);
    });

    it('returns an empty array for an era declaring no rules sets', async () => {
      await build([]);

      await expect(service.listByEra(40)).resolves.toEqual([]);
    });

    it("filters by the era's id and orders by rules set id", async () => {
      const { chains } = await build([]);

      await service.listByEra(40);

      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([40]);
      expect(
        extractJoinColumns(firstCallArg(defined(chains[0]).orderBy)),
      ).toEqual(['rules_sets.id']);
    });
  });
});
