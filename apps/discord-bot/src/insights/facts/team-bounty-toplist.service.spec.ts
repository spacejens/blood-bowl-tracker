import type { FactScope } from '@blood-bowl-tracker/game-data';
import { FACT_SCOPE_ALL_TIME } from '@blood-bowl-tracker/game-data';
import { BountyToplistQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { TEAM_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import {
  TEAM_TOPLIST_NO_DATA_MESSAGE,
  TEAM_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import { TeamContextService } from '../team-context.service';
import { passthroughTeamContext } from '../team-context-mock.test-helpers';
import { TeamBountyToplistService } from './team-bounty-toplist.service';
import { ToplistFactoryService } from './toplist-factory.service';
import type { ToplistFactoryMock } from './toplist-factory-mock.test-helpers';
import { mockToplistFactory } from './toplist-factory-mock.test-helpers';

type TeamBountyMethod =
  | 'sumBountiesPostedByTeam'
  | 'sumBountiesPlacedByTeam'
  | 'sumBountiesClaimedByTeam'
  | 'sumBountiesEscapedByTeam';

type TeamRow = {
  teamId: number;
  name: string;
  count: number;
  contextSuffix?: string;
};

interface MadeService {
  service: TeamBountyToplistService;
  queries: MockProxy<BountyToplistQueriesService>;
  toplist: ToplistFactoryMock<TeamBountyMethod, TeamRow>;
}

async function makeService(
  teamContext: MockProxy<TeamContextService> = passthroughTeamContext(),
): Promise<MadeService> {
  const queries = mock<BountyToplistQueriesService>();
  const toplist = mockToplistFactory<TeamBountyMethod, TeamRow>();
  const moduleRef = await Test.createTestingModule({
    providers: [
      TeamBountyToplistService,
      NumberFormatterService,
      { provide: BountyToplistQueriesService, useValue: queries },
      { provide: TeamContextService, useValue: teamContext },
      { provide: ToplistFactoryService, useValue: toplist.factory },
    ],
  }).compile();
  return { service: moduleRef.get(TeamBountyToplistService), queries, toplist };
}

interface Case {
  method: TeamBountyMethod;
  title: string;
  resolve: (
    service: TeamBountyToplistService,
    scope: FactScope,
  ) => Promise<unknown>;
}

const cases: Case[] = [
  {
    method: 'sumBountiesPostedByTeam',
    title: 'Teams by bounty gold posted',
    resolve: (service, scope) => service.resolvePosted(scope),
  },
  {
    method: 'sumBountiesPlacedByTeam',
    title: 'Teams by bounty gold placed on their players',
    resolve: (service, scope) => service.resolvePlaced(scope),
  },
  {
    method: 'sumBountiesClaimedByTeam',
    title: 'Teams by bounty gold claimed',
    resolve: (service, scope) => service.resolveClaimed(scope),
  },
  {
    method: 'sumBountiesEscapedByTeam',
    title: 'Teams by bounty gold escaped',
    resolve: (service, scope) => service.resolveEscaped(scope),
  },
];

const row: TeamRow = { teamId: 7, name: 'Reikland Reavers', count: 150000 };

describe.each(cases)(
  'TeamBountyToplistService via $method',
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

describe('TeamBountyToplistService toplist options', () => {
  it('builds exactly the four team bounty toplists', async () => {
    const { toplist } = await makeService();
    expect(Object.keys(toplist.options().titles)).toEqual(
      cases.map((c) => c.method),
    );
  });

  it('uses the team toplist timeout and no-data messages', async () => {
    const { toplist } = await makeService();
    expect(toplist.options().timeoutMessage).toBe(TEAM_TOPLIST_TIMEOUT_MESSAGE);
    expect(toplist.options().noDataMessage).toBe(TEAM_TOPLIST_NO_DATA_MESSAGE);
  });

  it("links every row to its team's deepdive", async () => {
    const { toplist } = await makeService();
    const link = toplist.options().entityLink;
    expect(link?.customIdPrefix).toBe(TEAM_BUTTON_CUSTOM_ID_PREFIX);
    expect(link?.entityId(row)).toBe(7);
  });

  it('decorates every fetched row with its race and coach', async () => {
    const teamContext = mock<TeamContextService>();
    const decorated = [{ ...row, contextSuffix: ' (Human, Roze Madder)' }];
    teamContext.attachSuffixes.mockResolvedValue(decorated);
    const { toplist } = await makeService(teamContext);
    await expect(
      toplist.options().decorateRows?.([row], { eraId: 20 }),
    ).resolves.toEqual(decorated);
    const [inputRows, teamIdOf, options] =
      teamContext.attachSuffixes.mock.calls[0];
    expect(inputRows).toEqual([row]);
    expect(teamIdOf(row)).toBe(7);
    expect(options).toEqual({ includeRace: true, includeCoach: true });
  });

  it('renders a row as rank, name, context and gold total in gp', async () => {
    const { toplist } = await makeService();
    expect(
      toplist.options().formatRow?.({
        ...row,
        contextSuffix: ' (Human, Roze Madder)',
        rank: 2,
      }),
    ).toBe('2. Reikland Reavers (Human, Roze Madder) — 150,000 gp');
  });

  it('renders a row with no context as just the name and gold total', async () => {
    const { toplist } = await makeService();
    expect(toplist.options().formatRow?.({ ...row, rank: 1 })).toBe(
      '1. Reikland Reavers — 150,000 gp',
    );
  });
});
