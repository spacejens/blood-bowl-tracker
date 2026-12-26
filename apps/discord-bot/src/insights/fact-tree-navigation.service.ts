import { Injectable } from '@nestjs/common';

import type { FactLeaf, FactNode } from './fact-tree.types';

@Injectable()
export class FactTreeNavigationService {
  private isLeaf(node: FactNode): node is FactLeaf {
    return typeof (node as FactLeaf).resolve === 'function';
  }

  resolvePath(tree: FactNode, path: string): FactNode | undefined {
    const segments = path.split('.').filter((segment) => segment.length > 0);
    let current: FactNode = tree;
    for (const segment of segments) {
      if (this.isLeaf(current)) {
        return undefined;
      }
      const children: Partial<Record<string, FactNode>> = current;
      // The path is typed by the user, so inherited names such as
      // `constructor` must not match.
      const next = Object.hasOwn(children, segment)
        ? children[segment]
        : undefined;
      if (next === undefined) {
        return undefined;
      }
      current = next;
    }
    return current;
  }

  collectLeaves(node: FactNode): FactLeaf[] {
    if (this.isLeaf(node)) {
      return [node];
    }
    return Object.values(node).flatMap((child) => this.collectLeaves(child));
  }

  nextSegmentCompletions(tree: FactNode, partialPath: string): string[] {
    // Everything up to and including the last dot is already chosen; what
    // follows it is still being typed. Without a dot, that is all of it.
    const lastStart = partialPath.lastIndexOf('.') + 1;
    const prefix = partialPath.slice(0, lastStart);
    const partialLast = partialPath.slice(lastStart);
    const parentPath = prefix.slice(0, -1);
    const parent =
      parentPath.length === 0 ? tree : this.resolvePath(tree, parentPath);
    if (parent === undefined || this.isLeaf(parent)) {
      return [];
    }
    return Object.keys(parent)
      .filter((key) => key.startsWith(partialLast))
      .map((key) => `${prefix}${key}`);
  }
}
