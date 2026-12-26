import { DB } from '@blood-bowl-tracker/db';
import type { MockDbResult } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractAllFilterValues,
  extractFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { KeywordValidationError } from '../shared/keyword-validation-error';
import { PositionRulesSetKeywordsService } from './position-rules-set-keywords.service';

async function makeService(
  db: MockDbResult,
): Promise<PositionRulesSetKeywordsService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      PositionRulesSetKeywordsService,
      { provide: DB, useValue: db.db },
    ],
  }).compile();
  return moduleRef.get(PositionRulesSetKeywordsService);
}

/** Position 1 has characteristics recorded under rules set 2, as row 50. */
const positionRulesSetRow = { id: 50, positionId: 1, rulesSetId: 2 };

const entry = { positionId: 1, rulesSetId: 2, keywordId: 3 };

describe('PositionRulesSetKeywordsService', () => {
  describe('sync', () => {
    it('writes nothing for an empty batch', async () => {
      const db = mockDb();
      const service = await makeService(db);

      const result = await service.sync({ entries: [] });

      expect(result).toEqual({ positionRulesSetKeywordIds: [] });
      expect(db.chains).toHaveLength(0);
      expect(db.transaction).not.toHaveBeenCalled();
    });

    it('inserts a keyword for a position that has characteristics', async () => {
      const db = mockDb(
        [positionRulesSetRow],
        [{ id: 3 }],
        [],
        [{ id: 90, positionRulesSetId: 50, keywordId: 3 }],
      );
      const service = await makeService(db);

      const result = await service.sync({ entries: [entry] });

      expect(result).toEqual({ positionRulesSetKeywordIds: [90] });
      expect(firstCallArg(defined(db.chains[3]).values)).toEqual([
        { positionRulesSetId: 50, keywordId: 3 },
      ]);
      expect(db.transaction).toHaveBeenCalledTimes(1);
    });

    it('scopes the anchor query to the batch positions, not every position under the rules set', async () => {
      const db = mockDb(
        [positionRulesSetRow],
        [{ id: 3 }],
        [],
        [{ id: 90, positionRulesSetId: 50, keywordId: 3 }],
      );
      const service = await makeService(db);

      await service.sync({ entries: [entry] });

      const anchorWhereCondition = firstCallArg(defined(db.chains[0]).where);
      expect(extractJoinColumns(anchorWhereCondition)).toEqual([
        'position_rules_sets.rules_set_id',
        'position_rules_sets.position_id',
      ]);
      expect(extractAllFilterValues(anchorWhereCondition)).toEqual([2, 1]);
    });

    it('returns the existing row id without writing again', async () => {
      const db = mockDb(
        [positionRulesSetRow],
        [{ id: 3 }],
        [{ id: 90, positionRulesSetId: 50, keywordId: 3 }],
      );
      const service = await makeService(db);

      const result = await service.sync({ entries: [entry] });

      expect(result).toEqual({ positionRulesSetKeywordIds: [90] });
      expect(db.chains).toHaveLength(3);
      expect(db.transaction).not.toHaveBeenCalled();
    });

    it('writes several keywords for one position in one batch', async () => {
      const db = mockDb(
        [positionRulesSetRow],
        [{ id: 3 }, { id: 4 }],
        [],
        [
          { id: 91, positionRulesSetId: 50, keywordId: 4 },
          { id: 90, positionRulesSetId: 50, keywordId: 3 },
        ],
      );
      const service = await makeService(db);

      const result = await service.sync({
        entries: [
          { positionId: 1, rulesSetId: 2, keywordId: 3 },
          { positionId: 1, rulesSetId: 2, keywordId: 4 },
        ],
      });

      expect(result).toEqual({ positionRulesSetKeywordIds: [90, 91] });
    });

    it('rejects a position with no characteristics recorded for the rules set', async () => {
      const db = mockDb([]);
      const service = await makeService(db);

      await expect(service.sync({ entries: [entry] })).rejects.toBeInstanceOf(
        KeywordValidationError,
      );
      expect(db.transaction).not.toHaveBeenCalled();
    });

    it('rejects an entry naming a keyword that does not exist, writing nothing', async () => {
      // Query 0: the anchor lookup. Query 1: the keyword lookup finds nothing.
      const db = mockDb([positionRulesSetRow], []);
      const service = await makeService(db);

      const promise = service.sync({ entries: [entry] });

      await expect(promise).rejects.toBeInstanceOf(KeywordValidationError);
      await expect(promise).rejects.toThrow(
        'Keyword 3 does not exist, so position 1 cannot carry it under rules set 2',
      );
      expect(db.chains).toHaveLength(2);
      expect(db.transaction).not.toHaveBeenCalled();
    });

    it('looks the keywords up by the distinct ids the batch names', async () => {
      const db = mockDb(
        [positionRulesSetRow],
        [{ id: 3 }, { id: 4 }],
        [],
        [
          { id: 91, positionRulesSetId: 50, keywordId: 4 },
          { id: 90, positionRulesSetId: 50, keywordId: 3 },
        ],
      );
      const service = await makeService(db);

      await service.sync({
        entries: [entry, { ...entry, keywordId: 4 }],
      });

      expect(
        extractFilterValues(firstCallArg(defined(db.chains[1]).where)),
      ).toEqual([3, 4]);
    });

    it('rejects the same triple twice in one batch', async () => {
      // The keyword exists, so only the duplicate check can reject the batch.
      const db = mockDb([positionRulesSetRow], [{ id: 3 }], []);
      const service = await makeService(db);

      const promise = service.sync({ entries: [entry, entry] });

      await expect(promise).rejects.toBeInstanceOf(KeywordValidationError);
      await expect(promise).rejects.toThrow(
        'Position 1 under rules set 2 lists keyword 3 more than once in the same batch',
      );
      expect(db.transaction).not.toHaveBeenCalled();
    });

    it('names the position and rules set when no characteristics are recorded', async () => {
      const db = mockDb([]);
      const service = await makeService(db);

      await expect(service.sync({ entries: [entry] })).rejects.toThrow(
        'Position 1 has no characteristics recorded under rules set 2, so it cannot carry keywords there',
      );
    });

    it('fails the batch when the insert does not return a written row', async () => {
      const db = mockDb([positionRulesSetRow], [{ id: 3 }], [], []);
      const service = await makeService(db);

      await expect(service.sync({ entries: [entry] })).rejects.toThrow(
        'Insert into position_rules_set_keywords did not return a row for key 50|3',
      );
    });
  });

  describe('listByPosition', () => {
    it('lists a position keywords with their rules set and kind', async () => {
      const db = mockDb([
        {
          rulesSetId: 2,
          rulesSetName: 'BB2025',
          keywordId: 3,
          keywordName: 'Goblin',
          kind: 'species',
        },
      ]);
      const service = await makeService(db);

      await expect(service.listByPosition(1)).resolves.toEqual([
        {
          rulesSetId: 2,
          rulesSetName: 'BB2025',
          keywordId: 3,
          keywordName: 'Goblin',
          kind: 'species',
        },
      ]);
    });

    it('returns an empty list for a position with no keywords', async () => {
      const db = mockDb([]);
      const service = await makeService(db);

      await expect(service.listByPosition(1)).resolves.toEqual([]);
    });

    it('orders positional keywords before every other kind, by name within each group', async () => {
      const db = mockDb([]);
      const service = await makeService(db);

      await service.listByPosition(1);

      const orderBy = defined(db.chains[0]?.orderBy.mock.calls[0]);
      expect(orderBy).toHaveLength(3);
      expect(extractJoinColumns(orderBy[0])).toEqual(['rules_sets.name']);
      expect(extractJoinColumns(orderBy[1])).toEqual(['keywords.kind']);
      expect(sqlText(orderBy[1])).toContain("'positional' then 0 else 1 end");
      expect(extractJoinColumns(orderBy[2])).toEqual(['keywords.name']);
      expect(sqlText(orderBy[2])).toContain(' asc');
    });
  });
});
