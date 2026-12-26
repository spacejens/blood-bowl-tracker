import {
  and,
  competitions,
  DB,
  inArray,
  isPlayed,
  matches,
  matchEvents,
} from '@blood-bowl-tracker/db';
import type { MockDbResult } from '@blood-bowl-tracker/db/test-helpers';
import {
  containsCondition,
  firstCallArg,
  mockDb,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { ExternalSystemLookupService } from '@blood-bowl-tracker/review-harness';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { MatchExternalIdsAggregateService } from '../shared/match-external-ids-aggregate.service';
import { MatchEventStratificationService } from './match-event-stratification.service';

const dbRow = {
  matchId: 11,
  externalIds: ['1830'],
  matchName: 'Round 3',
  competitionName: 'Season 18',
  playedAt: new Date('2021-09-25T18:00:00.000Z'),
  category: 'normal' as const,
};

const mappedRow = {
  matchId: dbRow.matchId,
  matchName: dbRow.matchName,
  competitionName: dbRow.competitionName,
  playedAt: dbRow.playedAt,
  category: dbRow.category,
  externalId: '1830',
  secondaryExternalId: undefined,
};

function externalSystemsReturning(
  systemId: number,
): MockProxy<ExternalSystemLookupService> {
  const externalSystems = mock<ExternalSystemLookupService>();
  externalSystems.getSystemId.mockResolvedValue(systemId);
  return externalSystems;
}

async function makeService(
  dbResult: MockDbResult,
  externalSystems = externalSystemsReturning(3),
): Promise<MatchEventStratificationService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      MatchEventStratificationService,
      MatchExternalIdsAggregateService,
      { provide: DB, useValue: dbResult.db },
      { provide: ExternalSystemLookupService, useValue: externalSystems },
    ],
  }).compile();
  return moduleRef.get(MatchEventStratificationService);
}

describe('MatchEventStratificationService', () => {
  describe('listStrata', () => {
    it('lists the six strata in report order', async () => {
      const service = await makeService(mockDb());

      expect(service.listStrata().map((stratum) => stratum.id)).toEqual([
        'foul',
        'casualty',
        'paired',
        'unpaired',
        'unidentified',
        'avoided',
      ]);
    });

    it('offers the BBL-only strata for BBL only', async () => {
      const service = await makeService(mockDb());
      const strata = service.listStrata();

      expect(strata.find((s) => s.id === 'avoided')?.sources).toEqual(['bbl']);
      expect(strata.find((s) => s.id === 'unidentified')?.sources).toEqual([
        'bbl',
      ]);
      expect(strata.find((s) => s.id === 'foul')?.sources).toEqual([
        'bbl',
        'tp',
      ]);
    });

    it('offers the shared strata for both sources', async () => {
      const service = await makeService(mockDb());
      const strata = service.listStrata();

      for (const id of ['foul', 'casualty', 'paired', 'unpaired']) {
        expect(strata.find((s) => s.id === id)?.sources).toEqual(['bbl', 'tp']);
      }
    });

    it('gives every stratum a non-empty label', async () => {
      const service = await makeService(mockDb());

      for (const stratum of service.listStrata()) {
        expect(stratum.label).not.toBe('');
      }
    });
  });

  describe('sampleStratum', () => {
    it('orders the external ids without casting them to numbers', async () => {
      const dbResult = mockDb([dbRow]);
      const service = await makeService(dbResult);

      await service.sampleStratum({
        source: 'tp',
        stratumId: 'foul',
        limit: 3,
      });

      const fields = firstCallArg(dbResult.db.select) as {
        externalIds: unknown;
      };
      expect(sqlText(fields.externalIds)).toBe(
        "array_agg( order by  ~ '^[0-9]+$', length(), )",
      );
    });

    it('returns the queried rows tagged with the source', async () => {
      const dbResult = mockDb([dbRow]);
      const service = await makeService(dbResult);

      await expect(
        service.sampleStratum({ source: 'bbl', stratumId: 'foul', limit: 3 }),
      ).resolves.toEqual([{ source: 'bbl', ...mappedRow }]);
    });

    it('sets secondaryExternalId from the second aggregated id, for a merged match', async () => {
      const dbResult = mockDb([{ ...dbRow, externalIds: ['1830', '1831'] }]);
      const service = await makeService(dbResult);

      const [result] = await service.sampleStratum({
        source: 'bbl',
        stratumId: 'foul',
        limit: 3,
      });

      expect(result?.externalId).toBe('1830');
      expect(result?.secondaryExternalId).toBe('1831');
    });

    it('dedups repeated external ids from the matchEvents join fan-out', async () => {
      // For a merged match with several events, joining matchEvents against
      // matchExternalIds repeats each external id once per event row --
      // array_agg (without DISTINCT, since Postgres rejects DISTINCT
      // combined with this ORDER BY) collects all of them, so the service
      // must dedup in JS rather than trusting the aggregate to be unique.
      const dbResult = mockDb([
        { ...dbRow, externalIds: ['1830', '1830', '1831', '1831', '1831'] },
      ]);
      const service = await makeService(dbResult);

      const [result] = await service.sampleStratum({
        source: 'bbl',
        stratumId: 'foul',
        limit: 3,
      });

      expect(result?.externalId).toBe('1830');
      expect(result?.secondaryExternalId).toBe('1831');
    });

    it('has no secondary id when every aggregated id is the same', async () => {
      const dbResult = mockDb([{ ...dbRow, externalIds: ['1830', '1830'] }]);
      const service = await makeService(dbResult);

      const [result] = await service.sampleStratum({
        source: 'bbl',
        stratumId: 'foul',
        limit: 3,
      });

      expect(defined(result).externalId).toBe('1830');
      expect(defined(result).secondaryExternalId).toBeUndefined();
    });

    it('limits the query to the requested number of matches', async () => {
      const dbResult = mockDb([dbRow]);
      const service = await makeService(dbResult);

      await service.sampleStratum({
        source: 'tp',
        stratumId: 'casualty',
        limit: 5,
      });

      expect(dbResult.chains[0]?.limit).toHaveBeenCalledWith(5);
    });

    it('returns an empty list when no match satisfies the stratum', async () => {
      const service = await makeService(mockDb([]));

      await expect(
        service.sampleStratum({ source: 'tp', stratumId: 'avoided', limit: 3 }),
      ).resolves.toEqual([]);
    });

    it('filters each stratum differently', async () => {
      const dbResult = mockDb([], []);
      const service = await makeService(dbResult);

      await service.sampleStratum({
        source: 'bbl',
        stratumId: 'foul',
        limit: 1,
      });
      await service.sampleStratum({
        source: 'bbl',
        stratumId: 'unidentified',
        limit: 1,
      });

      const first = defined(dbResult.chains[0]);
      const second = defined(dbResult.chains[1]);
      expect(first.where).toHaveBeenCalledTimes(1);
      expect(second.where).toHaveBeenCalledTimes(1);
      expect(defined(first.where.mock.calls[0])[0]).not.toEqual(
        defined(second.where.mock.calls[0])[0],
      );
    });

    it('filters every stratum with its own condition', async () => {
      const ids = [
        'foul',
        'casualty',
        'paired',
        'unpaired',
        'unidentified',
        'avoided',
      ];
      const dbResult = mockDb(...ids.map(() => []));
      const service = await makeService(dbResult);

      for (const stratumId of ids) {
        await service.sampleStratum({ source: 'bbl', stratumId, limit: 1 });
      }

      const conditions = dbResult.chains.map(
        (chain) => defined(chain.where.mock.calls[0])[0] as unknown,
      );
      for (const [i, condition] of conditions.entries()) {
        for (const other of conditions.slice(i + 1)) {
          expect(condition).not.toEqual(other);
        }
      }
    });

    it('filters the casualty stratum on the casualty-family consequence types', async () => {
      const dbResult = mockDb([]);
      const service = await makeService(dbResult);

      await service.sampleStratum({
        source: 'bbl',
        stratumId: 'casualty',
        limit: 1,
      });

      expect(dbResult.chains[0]?.where.mock.calls[0]?.[0]).toEqual(
        and(
          isPlayed(matches),
          inArray(matchEvents.consequenceType, [
            'casualty',
            'badly_hurt',
            'serious_injury',
            'death',
          ]),
        ),
      );
    });

    it('queries the unpaired stratum', async () => {
      const dbResult = mockDb([dbRow]);
      const service = await makeService(dbResult);

      await expect(
        service.sampleStratum({
          source: 'bbl',
          stratumId: 'unpaired',
          limit: 2,
        }),
      ).resolves.toEqual([{ source: 'bbl', ...mappedRow }]);
    });

    it('groups by the match, not the external id, so a merged match yields one row', async () => {
      const dbResult = mockDb([dbRow]);
      const service = await makeService(dbResult);

      await service.sampleStratum({
        source: 'bbl',
        stratumId: 'foul',
        limit: 3,
      });

      // A merged BBL match has two matchExternalIds rows for the same match.
      // Grouping by the raw external id column would split it into two result
      // rows, halving the effective sample size; grouping by the match's own
      // columns and using an aggregate for externalId keeps it to one row.
      expect(dbResult.chains[0]?.groupBy).toHaveBeenCalledWith(
        matches.id,
        matches.name,
        competitions.name,
        matches.playedAt,
        matches.category,
      );
    });

    it('throws when asked for a stratum it does not offer', async () => {
      const service = await makeService(mockDb());

      await expect(
        service.sampleStratum({
          source: 'bbl',
          stratumId: 'nonsense',
          limit: 1,
        }),
      ).rejects.toThrow(
        'Unknown match-event stratum "nonsense". Known strata: ' +
          'foul, casualty, paired, unpaired, unidentified, avoided.',
      );
    });

    it('scopes the external-id join to the source it was asked for', async () => {
      const externalSystems = externalSystemsReturning(9);
      const service = await makeService(mockDb([]), externalSystems);

      await service.sampleStratum({
        source: 'tp',
        stratumId: 'paired',
        limit: 1,
      });

      expect(externalSystems.getSystemId).toHaveBeenCalledWith('tp');
    });
  });

  it('samples played matches only', async () => {
    const dbResult = mockDb([]);
    const service = await makeService(dbResult);

    await service.sampleStratum({ source: 'bbl', stratumId: 'foul', limit: 1 });

    expect(
      containsCondition(
        firstCallArg(defined(dbResult.chains[0]).where),
        isPlayed(matches),
      ),
    ).toBe(true);
  });
});
