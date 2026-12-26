import type { MockProxy } from 'vitest-mock-extended';

import type { FactLeaf, FactNode } from '../insights/fact-tree.types';
import type { FactTreeNavigationService } from '../insights/fact-tree-navigation.service';

/**
 * A fact tree node typed for plain property access in specs
 * (`tree.coach?.toplist?.matches?.played`): a segment yields another
 * `FactTreeLookup`, or `undefined` for one the tree does not have, so a spec can
 * pick a node without parsing a path. Use `asLeaf` or `asNode` to get the real
 * node type back; both reject a missing node.
 */
export interface FactTreeLookup {
  readonly [segment: string]: FactTreeLookup | undefined;
}

/** A leaf reached through `FactTreeLookup` property access, as the `FactLeaf` it is. */
export function asLeaf(node: FactTreeLookup | undefined): FactLeaf {
  const candidate = node as unknown as Partial<FactLeaf> | undefined;
  if (typeof candidate?.resolve !== 'function') {
    throw new Error('asLeaf: the selected fact tree node is not a leaf');
  }
  return candidate as FactLeaf;
}

/** A branch reached through `FactTreeLookup` property access, as the `FactNode` it is. */
export function asNode(node: FactTreeLookup | undefined): FactNode {
  const candidate = node as FactNode | undefined;
  if (candidate === undefined) {
    throw new Error('asNode: the fact tree has no such node');
  }
  return candidate;
}

/**
 * Stubs FactTreeNavigationService for a category naming exactly one leaf:
 * `resolvePath` returns that leaf and `collectLeaves` returns `[leaf]`.
 * Canned values only; what the real service computes for a path is covered by
 * fact-tree-navigation.service.spec.ts.
 */
export function stubLeafCategory(
  factTreeNavigation: MockProxy<FactTreeNavigationService>,
  leaf: FactLeaf,
): void {
  factTreeNavigation.resolvePath.mockReturnValue(leaf);
  factTreeNavigation.collectLeaves.mockReturnValue([leaf]);
}
