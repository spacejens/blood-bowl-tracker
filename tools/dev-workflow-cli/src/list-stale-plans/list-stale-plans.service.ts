import { existsSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

import { GitRootsService } from '@blood-bowl-tracker/dev-workflow-shared';
import { Injectable } from '@nestjs/common';

import {
  GithubItem,
  GithubItemKind,
  GithubItemStateService,
} from './github-item-state.service';

/** The gitignored ephemeral-doc directories, relative to the main checkout. */
const PLAN_DIRS = ['docs/plans', 'docs/superpowers'];

/** `issue-<N>` or `pr-<N>` starting a word of the file name. */
const NUMBER_IN_NAME = /(?:^|[^a-z0-9])(?:issue|pr)-(\d+)/iv;

/** How many `gh` lookups run at once. */
const LOOKUP_CONCURRENCY = 8;

export interface ObsoletePlanFile {
  readonly path: string;
  readonly number: number;
  readonly kind: GithubItemKind;
  readonly state: 'closed' | 'merged';
}

export interface OpenPlanFile {
  readonly path: string;
  readonly number: number;
  readonly kind: GithubItemKind;
}

export interface UntiedPlanFile {
  readonly path: string;
  readonly reason: string;
}

export interface ListStalePlansResult {
  readonly obsolete: readonly ObsoletePlanFile[];
  readonly open: readonly OpenPlanFile[];
  readonly untied: readonly UntiedPlanFile[];
}

type LookupOutcome = { readonly item: GithubItem } | { readonly error: string };

/**
 * Lists the specs and plans in the main checkout's `docs/plans` and
 * `docs/superpowers`, tied to the issue or PR their file name names, so
 * `local-hygiene` can offer the ones whose work is finished for deletion.
 * Scans the main checkout because a worktree's `docs/plans` is a symlink to
 * it. Read-only: deleting stays with the calling skill. A failed lookup puts
 * its files in `untied`, never in `obsolete`.
 */
@Injectable()
export class ListStalePlansService {
  constructor(
    private readonly gitRoots: GitRootsService,
    private readonly github: GithubItemStateService,
  ) {}

  async run(): Promise<ListStalePlansResult> {
    const { mainRoot } = await this.gitRoots.resolve();
    const files = this.listFiles(mainRoot).map((path) => ({
      path,
      number: this.numberIn(path),
    }));
    const numbers = [
      ...new Set(
        files.flatMap(({ number }) => (number === undefined ? [] : [number])),
      ),
    ];
    const outcomes = await this.lookUpAll(numbers);

    const obsolete: ObsoletePlanFile[] = [];
    const open: OpenPlanFile[] = [];
    const untied: UntiedPlanFile[] = [];
    for (const { path, number } of files) {
      if (number === undefined) {
        untied.push({ path, reason: 'no issue or PR number in the file name' });
        continue;
      }
      const outcome = outcomes.get(number) ?? { error: 'no result' };
      if ('error' in outcome) {
        untied.push({
          path,
          reason: `looking up #${number} failed: ${outcome.error}`,
        });
        continue;
      }
      const { kind, state } = outcome.item;
      if (state === 'open') {
        open.push({ path, number, kind });
      } else {
        obsolete.push({ path, number, kind, state });
      }
    }
    return { obsolete, open, untied };
  }

  private listFiles(mainRoot: string): string[] {
    return PLAN_DIRS.flatMap((dir) => {
      const root = join(mainRoot, dir);
      if (!existsSync(root)) {
        return [];
      }
      return readdirSync(root, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name));
    }).sort((a, b) => a.localeCompare(b));
  }

  private numberIn(path: string): number | undefined {
    const match = NUMBER_IN_NAME.exec(basename(path));
    return match === null ? undefined : Number(match[1]);
  }

  private async lookUpAll(
    numbers: readonly number[],
  ): Promise<Map<number, LookupOutcome>> {
    const outcomes = new Map<number, LookupOutcome>();
    for (let start = 0; start < numbers.length; start += LOOKUP_CONCURRENCY) {
      const batch = numbers.slice(start, start + LOOKUP_CONCURRENCY);
      await Promise.all(
        batch.map(async (number) => {
          try {
            outcomes.set(number, { item: await this.github.lookup(number) });
          } catch (error) {
            outcomes.set(number, {
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }),
      );
    }
    return outcomes;
  }
}
