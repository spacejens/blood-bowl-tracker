import { asc, DB, eq, trophies } from '@blood-bowl-tracker/db';
import {
  containsCondition,
  extractAllFilterValues,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import type { MaxTrophyRule } from './trophy-rule-types';
import { TrophyRulesService } from './trophy-rules.service';

async function makeService(...rowsPerQuery: unknown[][]) {
  const mocked = mockDb(...rowsPerQuery);
  const moduleRef = await Test.createTestingModule({
    providers: [TrophyRulesService, { provide: DB, useValue: mocked.db }],
  }).compile();
  return { ...mocked, service: moduleRef.get(TrophyRulesService) };
}

const scope = { competitionGroupId: 4, leagueId: 1 };
const rule: MaxTrophyRule = {
  id: 10,
  name: 'Top Scorer',
  awardRuleKind: 'max_count',
  awardRuleRole: 'acting',
  awardRuleTieCutoff: 4,
  awardRuleThreshold: null,
  awardRuleMeasure: null,
};
const sppRule: MaxTrophyRule = {
  ...rule,
  id: 11,
  name: 'Most SPP',
  awardRuleKind: 'max_spp_sum',
};
const NO_TYPES = { actionTypes: [], consequenceTypes: [] };

describe('TrophyRulesService', () => {
  describe('findScope', () => {
    it("returns the competition's group and league", async () => {
      const { service } = await makeService([scope]);

      await expect(service.findScope(3)).resolves.toEqual(scope);
    });

    it('returns undefined for an unknown competition', async () => {
      const { service } = await makeService([]);

      await expect(service.findScope(999)).resolves.toBeUndefined();
    });
  });

  describe('findComputable', () => {
    const nominating = eq(trophies.nominatesSeasonLeaders, true);

    it('returns the computable rules of the scope in sort order', async () => {
      const { service, chains } = await makeService([
        rule,
        { ...rule, id: 13, awardRuleKind: 'direct_source' },
        { ...rule, id: 14, awardRuleKind: 'manual' },
        { ...rule, id: 15, awardRuleKind: 'career_threshold' },
      ]);

      const found = await service.findComputable(scope);

      expect(found.map(({ id }) => id)).toEqual([10, 15]);
      const query = defined(chains[0]);
      const where = firstCallArg(query.where);
      expect(extractAllFilterValues(where)).toEqual(
        expect.arrayContaining([
          4,
          1,
          'max_count',
          'max_spp_sum',
          'career_threshold',
        ]),
      );
      expect(containsCondition(where, nominating)).toBe(false);
      expect(query.orderBy).toHaveBeenCalledWith(
        asc(trophies.sortOrder),
        asc(trophies.name),
      );
    });

    it('can be limited to the trophies that nominate leaders', async () => {
      const { service, chains } = await makeService([rule]);

      await service.findComputable(scope, { nominatingLeaders: true });

      expect(
        containsCondition(firstCallArg(defined(chains[0]).where), nominating),
      ).toBe(true);
    });
  });

  describe('loadCurations', () => {
    it('gives each rule its own included and excluded event types', async () => {
      const { service } = await makeService(
        [
          { trophyId: 10, actionType: 'foul', consequenceType: null },
          { trophyId: 10, actionType: null, consequenceType: 'casualty' },
        ],
        [
          { trophyId: 11, actionType: 'mvp_award', consequenceType: null },
          { trophyId: 11, actionType: null, consequenceType: 'death' },
        ],
      );

      await expect(service.loadCurations([rule, sppRule])).resolves.toEqual([
        {
          rule,
          curation: {
            types: { actionTypes: ['foul'], consequenceTypes: ['casualty'] },
            excludedTypes: NO_TYPES,
            eligiblePositionIds: undefined,
          },
        },
        {
          rule: sppRule,
          curation: {
            types: NO_TYPES,
            excludedTypes: {
              actionTypes: ['mvp_award'],
              consequenceTypes: ['death'],
            },
            eligiblePositionIds: undefined,
          },
        },
      ]);
    });

    it('resolves curated eligible positions to position ids', async () => {
      const { service } = await makeService(
        [],
        [],
        [
          { trophyId: 11, positionNameExternalId: 'Ogre: Ogre Blocker' },
          { trophyId: 11, positionNameExternalId: 'Ogre: Ogre Runt Punter' },
        ],
        [
          { positionId: 21, externalId: 'Ogre: Ogre Blocker' },
          { positionId: 22, externalId: 'Ogre: Ogre Runt Punter' },
        ],
      );

      const [curated] = await service.loadCurations([sppRule]);

      expect(defined(curated).curation.eligiblePositionIds).toEqual([21, 22]);
    });

    it('restricts a rule to nothing when no curated position resolves', async () => {
      const { service } = await makeService(
        [],
        [],
        [{ trophyId: 11, positionNameExternalId: 'Ogre: Typo' }],
        [],
      );

      const [curated] = await service.loadCurations([sppRule]);

      // Not `undefined`: a restriction whose positions are all unknown must
      // select nobody rather than fall back to every player.
      expect(defined(curated).curation.eligiblePositionIds).toEqual([]);
    });

    it('reads only curated rows that are not soft-removed', async () => {
      const { service, chains } = await makeService([], [], []);

      await service.loadCurations([sppRule]);

      // Included types, excluded types and eligible positions; with none of
      // the last, no external ids are resolved.
      expect(chains).toHaveLength(3);
      for (const chain of chains) {
        expect(extractAllFilterValues(firstCallArg(chain.where))).toEqual([
          11,
          false,
        ]);
      }
    });
  });
});
