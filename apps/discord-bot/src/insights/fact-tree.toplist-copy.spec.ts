import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { buildFactTree } from './fact-tree';
import { stubFactTreeDeps } from './fact-tree.test-helpers';
import type { FactLeaf, FactNode } from './fact-tree.types';
import { FactTreeNavigationService } from './fact-tree-navigation.service';

describe('buildFactTree toplist copy', () => {
  let navigation: FactTreeNavigationService;
  let tree: FactNode;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [FactTreeNavigationService],
    }).compile();
    navigation = moduleRef.get(FactTreeNavigationService);
    tree = buildFactTree(stubFactTreeDeps());
  });

  /** Every leaf below `prefix` (either '' or a path ending in '.'), with its path. */
  function leavesBelow(prefix: string): { path: string; leaf: FactLeaf }[] {
    return navigation.nextSegmentCompletions(tree, prefix).flatMap((path) => {
      const below = leavesBelow(`${path}.`);
      return below.length > 0
        ? below
        : [{ path, leaf: navigation.resolvePath(tree, path) as FactLeaf }];
    });
  }

  it('gives every toplist path, and no other path, a headline and description', () => {
    const leaves = leavesBelow('');
    const withCopy = leaves.filter(({ leaf }) => leaf.toplist !== undefined);
    expect(withCopy.map(({ path }) => path)).toEqual(
      leaves
        .map(({ path }) => path)
        .filter((path) => path.split('.').includes('toplist')),
    );
    expect(withCopy).toHaveLength(136);
  });

  it('never repeats a headline', () => {
    const headlines = leavesBelow('').flatMap(({ leaf }) =>
      leaf.toplist === undefined ? [] : [leaf.toplist.headline.toLowerCase()],
    );
    const repeated = headlines.filter(
      (headline, index) => headlines.indexOf(headline) !== index,
    );
    expect(repeated).toEqual([]);
  });

  it('describes every toplist in full sentences', () => {
    const incomplete = leavesBelow('')
      .filter(
        ({ leaf }) =>
          leaf.toplist !== undefined &&
          !/^[A-Z].*\.$/v.test(leaf.toplist.description),
      )
      .map(({ path }) => path);
    expect(incomplete).toEqual([]);
  });
});
