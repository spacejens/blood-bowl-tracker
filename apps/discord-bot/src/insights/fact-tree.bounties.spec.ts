import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { buildFactTree } from './fact-tree';
import { stubFactTreeDeps } from './fact-tree.test-helpers';
import type { FactLeaf, FactTreeDeps } from './fact-tree.types';
import { FactTreeNavigationService } from './fact-tree-navigation.service';

let factTreeNavigation: FactTreeNavigationService;

beforeEach(async () => {
  const moduleRef = await Test.createTestingModule({
    providers: [FactTreeNavigationService],
  }).compile();
  factTreeNavigation = moduleRef.get(FactTreeNavigationService);
});

interface BountyLeafCase {
  path: string;
  resolver: (d: FactTreeDeps) => unknown;
}

const BOUNTY_LEAVES: BountyLeafCase[] = [
  {
    path: 'coach.toplist.bounties.posted',
    resolver: (d) => d.coachBountyToplist.resolvePosted,
  },
  {
    path: 'coach.toplist.bounties.placed',
    resolver: (d) => d.coachBountyToplist.resolvePlaced,
  },
  {
    path: 'coach.toplist.bounties.claimed',
    resolver: (d) => d.coachBountyToplist.resolveClaimed,
  },
  {
    path: 'coach.toplist.bounties.escaped',
    resolver: (d) => d.coachBountyToplist.resolveEscaped,
  },
  {
    path: 'team.toplist.bounties.posted',
    resolver: (d) => d.teamBountyToplist.resolvePosted,
  },
  {
    path: 'team.toplist.bounties.placed',
    resolver: (d) => d.teamBountyToplist.resolvePlaced,
  },
  {
    path: 'team.toplist.bounties.claimed',
    resolver: (d) => d.teamBountyToplist.resolveClaimed,
  },
  {
    path: 'team.toplist.bounties.escaped',
    resolver: (d) => d.teamBountyToplist.resolveEscaped,
  },
  {
    path: 'player.toplist.bounties.placed',
    resolver: (d) => d.playerBountyToplist.resolvePlaced,
  },
  {
    path: 'player.toplist.bounties.escaped',
    resolver: (d) => d.playerBountyToplist.resolveEscaped,
  },
];

describe('buildFactTree bounty toplists', () => {
  it.each(BOUNTY_LEAVES)(
    'wires $path to its bounty toplist resolver with the scope',
    async ({ path, resolver }) => {
      const d = stubFactTreeDeps();
      const leaf = factTreeNavigation.resolvePath(buildFactTree(d), path);
      await (leaf as FactLeaf).resolve({ leagueId: 9, eraId: 20 });
      expect(resolver(d)).toHaveBeenCalledWith({ leagueId: 9, eraId: 20 });
    },
  );

  it.each(BOUNTY_LEAVES)(
    'scopes $path by league and era only: a bounty is neither a competition nor a match event',
    ({ path }) => {
      const leaf = factTreeNavigation.resolvePath(
        buildFactTree(stubFactTreeDeps()),
        path,
      ) as FactLeaf;
      expect(leaf.supportsLeague).toBe(true);
      expect(leaf.supportsEra).toBe(true);
      expect(leaf.supportsCompetition).toBe(false);
      expect(leaf.supportsMatchCategory).toBe(false);
    },
  );

  it('offers no player toplist of claimed or posted bounties', () => {
    const tree = buildFactTree(stubFactTreeDeps());
    expect(
      factTreeNavigation.resolvePath(tree, 'player.toplist.bounties.claimed'),
    ).toBeUndefined();
    expect(
      factTreeNavigation.resolvePath(tree, 'player.toplist.bounties.posted'),
    ).toBeUndefined();
  });
});
