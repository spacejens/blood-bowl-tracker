import type { FactScope } from '@blood-bowl-tracker/game-data';
import { FACT_SCOPE_ALL_TIME } from '@blood-bowl-tracker/game-data';
import { BountyToplistQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { PLAYER_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import {
  PLAYER_TOPLIST_NO_DATA_MESSAGE,
  PLAYER_TOPLIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import { PlayerContextService } from '../player-context.service';
import { passthroughPlayerContext } from '../player-context-mock.test-helpers';
import { PlayerBountyToplistService } from './player-bounty-toplist.service';
import { ToplistFactoryService } from './toplist-factory.service';
import type { ToplistFactoryMock } from './toplist-factory-mock.test-helpers';
import { mockToplistFactory } from './toplist-factory-mock.test-helpers';

type PlayerBountyMethod =
  'sumBountiesPlacedByPlayer' | 'sumBountiesEscapedByPlayer';

type PlayerRow = {
  playerId: number;
  name: string;
  count: number;
  contextSuffix?: string;
};

interface MadeService {
  service: PlayerBountyToplistService;
  queries: MockProxy<BountyToplistQueriesService>;
  toplist: ToplistFactoryMock<PlayerBountyMethod, PlayerRow>;
}

async function makeService(
  playerContext: MockProxy<PlayerContextService> = passthroughPlayerContext(),
): Promise<MadeService> {
  const queries = mock<BountyToplistQueriesService>();
  const toplist = mockToplistFactory<PlayerBountyMethod, PlayerRow>();
  const moduleRef = await Test.createTestingModule({
    providers: [
      PlayerBountyToplistService,
      NumberFormatterService,
      { provide: BountyToplistQueriesService, useValue: queries },
      { provide: PlayerContextService, useValue: playerContext },
      { provide: ToplistFactoryService, useValue: toplist.factory },
    ],
  }).compile();
  return {
    service: moduleRef.get(PlayerBountyToplistService),
    queries,
    toplist,
  };
}

interface Case {
  method: PlayerBountyMethod;
  title: string;
  resolve: (
    service: PlayerBountyToplistService,
    scope: FactScope,
  ) => Promise<unknown>;
}

const cases: Case[] = [
  {
    method: 'sumBountiesPlacedByPlayer',
    title: 'Players by bounty gold placed on them',
    resolve: (service, scope) => service.resolvePlaced(scope),
  },
  {
    method: 'sumBountiesEscapedByPlayer',
    title: 'Players by bounty gold escaped',
    resolve: (service, scope) => service.resolveEscaped(scope),
  },
];

const row: PlayerRow = { playerId: 11, name: 'Griff Oberwald', count: 80000 };

describe.each(cases)(
  'PlayerBountyToplistService via $method',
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

describe('PlayerBountyToplistService toplist options', () => {
  it('builds exactly the two player bounty toplists', async () => {
    const { toplist } = await makeService();
    expect(Object.keys(toplist.options().titles)).toEqual(
      cases.map((c) => c.method),
    );
  });

  it('uses the player toplist timeout and no-data messages', async () => {
    const { toplist } = await makeService();
    expect(toplist.options().timeoutMessage).toBe(
      PLAYER_TOPLIST_TIMEOUT_MESSAGE,
    );
    expect(toplist.options().noDataMessage).toBe(
      PLAYER_TOPLIST_NO_DATA_MESSAGE,
    );
  });

  it("links every row to its player's deepdive", async () => {
    const { toplist } = await makeService();
    const link = toplist.options().entityLink;
    expect(link?.customIdPrefix).toBe(PLAYER_BUTTON_CUSTOM_ID_PREFIX);
    expect(link?.entityId(row)).toBe(11);
  });

  it('decorates every row with position, team, race, era and coach when not era-scoped', async () => {
    const playerContext = mock<PlayerContextService>();
    const decorated = [{ ...row, contextSuffix: ' (decorated)' }];
    playerContext.attachSuffixes.mockResolvedValue(decorated);
    const { toplist } = await makeService(playerContext);
    await expect(
      toplist.options().decorateRows?.([row], FACT_SCOPE_ALL_TIME),
    ).resolves.toEqual(decorated);
    const [inputRows, playerIdOf, options] =
      playerContext.attachSuffixes.mock.calls[0];
    expect(inputRows).toEqual([row]);
    expect(playerIdOf(row)).toBe(11);
    expect(options).toEqual({
      includePosition: true,
      includeTeam: true,
      includeRace: true,
      includeEra: true,
      includeCoach: true,
    });
  });

  it('leaves the era out of the row context when era-scoped', async () => {
    const playerContext = mock<PlayerContextService>();
    playerContext.attachSuffixes.mockResolvedValue([
      { ...row, contextSuffix: '' },
    ]);
    const { toplist } = await makeService(playerContext);
    await toplist.options().decorateRows?.([row], { eraId: 20 });
    const [, , options] = playerContext.attachSuffixes.mock.calls[0];
    expect(options).toEqual({
      includePosition: true,
      includeTeam: true,
      includeRace: true,
      includeEra: false,
      includeCoach: true,
    });
  });

  it('renders a row as rank, name, context and gold total in gp', async () => {
    const { toplist } = await makeService();
    expect(
      toplist.options().formatRow?.({
        ...row,
        contextSuffix: ' (Blitzer, Reikland Reavers, Human, Roze Madder)',
        rank: 1,
      }),
    ).toBe(
      '1. Griff Oberwald (Blitzer, Reikland Reavers, Human, Roze Madder) — 80,000 gp',
    );
  });

  it('renders a row with no context as just the name and gold total', async () => {
    const { toplist } = await makeService();
    expect(toplist.options().formatRow?.({ ...row, rank: 2 })).toBe(
      '2. Griff Oberwald — 80,000 gp',
    );
  });
});
