import type { Db } from '@blood-bowl-tracker/db';
import { DB } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractAllFilterValues,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { TeamNameCasingService } from './team-name-casing.service';
import { TeamsService } from './teams.service';

describe('TeamsService lookups', () => {
  let service: TeamsService;

  async function build(...rowsPerQuery: unknown[][]): Promise<{
    db: Db;
    chains: QueryChain[];
  }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TeamsService,
        TeamNameCasingService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(TeamsService);
    return { db, chains };
  }

  describe('findTeamEraId', () => {
    it('returns the team era id the query resolves to', async () => {
      await build([{ id: 31 }]);
      await expect(service.findTeamEraId(7, 40)).resolves.toBe(31);
    });

    it('returns undefined when the team is not linked to the era', async () => {
      await build([]);
      await expect(service.findTeamEraId(7, 40)).resolves.toBeUndefined();
    });

    it('filters by both the team and the era', async () => {
      const { chains } = await build([]);

      await service.findTeamEraId(7, 40);

      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([7, 40]);
    });
  });

  describe('findExternalIds', () => {
    it("groups each team's external ids under the system by team id", async () => {
      await build([
        { teamId: 7, externalId: '220540' },
        { teamId: 8, externalId: '220524' },
        { teamId: 7, externalId: 'bdc37d92-e867-4968-b3aa-ced1ff984414' },
      ]);

      await expect(service.findExternalIds([7, 8, 9], 1)).resolves.toEqual(
        new Map([
          [7, ['220540', 'bdc37d92-e867-4968-b3aa-ced1ff984414']],
          [8, ['220524']],
        ]),
      );
    });

    it('filters by the external system and the given teams in one query', async () => {
      const { chains } = await build([]);

      await service.findExternalIds([7, 8], 1);

      expect(chains).toHaveLength(1);
      expect(
        extractAllFilterValues(firstCallArg(defined(chains[0]).where)),
      ).toEqual([1, 7, 8]);
    });

    it('queries nothing for no teams', async () => {
      const { chains } = await build();

      await expect(service.findExternalIds([], 1)).resolves.toEqual(new Map());
      expect(chains).toHaveLength(0);
    });
  });
});
