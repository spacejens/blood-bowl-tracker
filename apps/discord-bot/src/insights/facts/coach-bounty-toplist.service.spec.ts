import type { FactScope } from '@blood-bowl-tracker/game-data';
import { FACT_SCOPE_ALL_TIME } from '@blood-bowl-tracker/game-data';
import { BountyToplistQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { COACH_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import {
  COACH_TOPLIST_NO_DATA_MESSAGE,
  COACH_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import { CoachBountyToplistService } from './coach-bounty-toplist.service';
import { ToplistFactoryService } from './toplist-factory.service';
import type { ToplistFactoryMock } from './toplist-factory-mock.test-helpers';
import { mockToplistFactory } from './toplist-factory-mock.test-helpers';

type CoachBountyMethod =
  | 'sumBountiesPostedByCoach'
  | 'sumBountiesPlacedByCoach'
  | 'sumBountiesClaimedByCoach'
  | 'sumBountiesEscapedByCoach';

type CoachRow = { coachId: number; name: string; count: number };

interface MadeService {
  service: CoachBountyToplistService;
  queries: MockProxy<BountyToplistQueriesService>;
  toplist: ToplistFactoryMock<CoachBountyMethod, CoachRow>;
}

async function makeService(): Promise<MadeService> {
  const queries = mock<BountyToplistQueriesService>();
  const toplist = mockToplistFactory<CoachBountyMethod, CoachRow>();
  const moduleRef = await Test.createTestingModule({
    providers: [
      CoachBountyToplistService,
      NumberFormatterService,
      { provide: BountyToplistQueriesService, useValue: queries },
      { provide: ToplistFactoryService, useValue: toplist.factory },
    ],
  }).compile();
  return {
    service: moduleRef.get(CoachBountyToplistService),
    queries,
    toplist,
  };
}

interface Case {
  method: CoachBountyMethod;
  title: string;
  resolve: (
    service: CoachBountyToplistService,
    scope: FactScope,
  ) => Promise<unknown>;
}

const cases: Case[] = [
  {
    method: 'sumBountiesPostedByCoach',
    title: 'Coaches by bounty gold posted',
    resolve: (service, scope) => service.resolvePosted(scope),
  },
  {
    method: 'sumBountiesPlacedByCoach',
    title: 'Coaches by bounty gold placed on their players',
    resolve: (service, scope) => service.resolvePlaced(scope),
  },
  {
    method: 'sumBountiesClaimedByCoach',
    title: 'Coaches by bounty gold claimed',
    resolve: (service, scope) => service.resolveClaimed(scope),
  },
  {
    method: 'sumBountiesEscapedByCoach',
    title: 'Coaches by bounty gold escaped',
    resolve: (service, scope) => service.resolveEscaped(scope),
  },
];

const row: CoachRow = { coachId: 3, name: 'Roze Madder', count: 1234000 };

describe.each(cases)(
  'CoachBountyToplistService via $method',
  ({ method, title, resolve }) => {
    it('returns the reply of the resolver built for its query, under its title', async () => {
      const { service, toplist } = await makeService();
      toplist.resolver(method).mockResolvedValueOnce('reply');
      await expect(resolve(service, FACT_SCOPE_ALL_TIME)).resolves.toBe(
        'reply',
      );
      expect(toplist.options().titles[method]).toBe(title);
    });

    it('hands the bounty queries and the scope to the resolver', async () => {
      const { service, queries, toplist } = await makeService();
      await resolve(service, { leagueId: 9, eraId: 20 });
      expect(toplist.resolver(method)).toHaveBeenCalledWith(queries, {
        leagueId: 9,
        eraId: 20,
      });
    });
  },
);

describe('CoachBountyToplistService toplist options', () => {
  it('builds exactly the four coach bounty toplists', async () => {
    const { toplist } = await makeService();
    expect(Object.keys(toplist.options().titles)).toEqual(
      cases.map((c) => c.method),
    );
  });

  it('uses the coach toplist timeout and no-data messages', async () => {
    const { toplist } = await makeService();
    expect(toplist.options().timeoutMessage).toBe(
      COACH_TOPLIST_TIMEOUT_MESSAGE,
    );
    expect(toplist.options().noDataMessage).toBe(COACH_TOPLIST_NO_DATA_MESSAGE);
  });

  it("links every row to its coach's deepdive", async () => {
    const { toplist } = await makeService();
    const link = toplist.options().entityLink;
    expect(link?.customIdPrefix).toBe(COACH_BUTTON_CUSTOM_ID_PREFIX);
    expect(link?.entityId(row)).toBe(3);
  });

  it('adds no context to coach rows', async () => {
    const { toplist } = await makeService();
    expect(toplist.options().decorateRows).toBeUndefined();
  });

  it('renders a row as rank, name and gold total in gp', async () => {
    const { toplist } = await makeService();
    expect(toplist.options().formatRow?.({ ...row, rank: 4 })).toBe(
      '4. Roze Madder — 1,234,000 gp',
    );
  });
});
