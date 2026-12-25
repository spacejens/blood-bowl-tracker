import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { GitRootsService } from '@blood-bowl-tracker/dev-workflow-shared';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { GithubItem } from './github-item-state.service';
import { GithubItemStateService } from './github-item-state.service';
import { ListStalePlansService } from './list-stale-plans.service';

describe('ListStalePlansService', () => {
  let service: ListStalePlansService;
  let gitRoots: MockProxy<GitRootsService>;
  let github: MockProxy<GithubItemStateService>;
  let fixture: string;
  let mainRoot: string;
  let worktreeRoot: string;

  const writeIn = (root: string, relative: string): string => {
    const path = join(root, relative);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '# plan\n', 'utf8');
    return path;
  };

  /** Canned answers per number; an unlisted number fails its lookup. */
  const stubStates = (byNumber: Partial<Record<number, GithubItem>>): void => {
    github.lookup.mockImplementation((number) => {
      const item = byNumber[number];
      return item === undefined
        ? Promise.reject(new Error(`no stub for #${number}`))
        : Promise.resolve(item);
    });
  };

  beforeEach(async () => {
    fixture = mkdtempSync(join(tmpdir(), 'list-stale-plans-'));
    mainRoot = join(fixture, 'main');
    worktreeRoot = join(fixture, 'worktree');
    mkdirSync(mainRoot, { recursive: true });
    mkdirSync(worktreeRoot, { recursive: true });

    gitRoots = mock<GitRootsService>();
    gitRoots.resolve.mockResolvedValue({
      mainRoot,
      worktreeRoot,
      isWorktree: true,
    });
    github = mock<GithubItemStateService>();

    const moduleRef = await Test.createTestingModule({
      providers: [
        ListStalePlansService,
        { provide: GitRootsService, useValue: gitRoots },
        { provide: GithubItemStateService, useValue: github },
      ],
    }).compile();
    service = moduleRef.get(ListStalePlansService);
  });

  afterEach(() => {
    rmSync(fixture, { recursive: true, force: true });
  });

  it('classifies files by the state of the issue or PR in their file name', async () => {
    const closedIssue = writeIn(
      mainRoot,
      'docs/plans/2026-01-01-issue-10-a-spec.md',
    );
    const untied = writeIn(
      mainRoot,
      'docs/plans/2026-08-30-markdown-linting-design.md',
    );
    const openIssue = writeIn(mainRoot, 'docs/plans/issue-11-b-plan.md');
    const mergedPr = writeIn(mainRoot, 'docs/plans/pr-12-review-notes.md');
    const closedPr = writeIn(
      mainRoot,
      'docs/superpowers/plans/2026-issue-13-x.md',
    );
    stubStates({
      10: { kind: 'issue', state: 'closed' },
      11: { kind: 'issue', state: 'open' },
      12: { kind: 'pr', state: 'merged' },
      13: { kind: 'pr', state: 'closed' },
    });

    await expect(service.run()).resolves.toEqual({
      obsolete: [
        { path: closedIssue, number: 10, kind: 'issue', state: 'closed' },
        { path: mergedPr, number: 12, kind: 'pr', state: 'merged' },
        { path: closedPr, number: 13, kind: 'pr', state: 'closed' },
      ],
      open: [{ path: openIssue, number: 11, kind: 'issue' }],
      untied: [
        { path: untied, reason: 'no issue or PR number in the file name' },
      ],
    });
  });

  it('looks each number up once when several files share it', async () => {
    writeIn(mainRoot, 'docs/plans/issue-20-x-spec.md');
    writeIn(mainRoot, 'docs/plans/issue-20-x-plan.md');
    stubStates({ 20: { kind: 'issue', state: 'open' } });

    const result = await service.run();

    expect(github.lookup).toHaveBeenCalledTimes(1);
    expect(github.lookup).toHaveBeenCalledWith(20);
    expect(result.open).toHaveLength(2);
  });

  it('puts a file whose lookup fails in untied with the reason, never in obsolete', async () => {
    const path = writeIn(mainRoot, 'docs/plans/issue-30-x-plan.md');
    stubStates({});

    await expect(service.run()).resolves.toEqual({
      obsolete: [],
      open: [],
      untied: [{ path, reason: 'looking up #30 failed: no stub for #30' }],
    });
  });

  it('reports a lookup rejected with a non-Error value as text', async () => {
    const path = writeIn(mainRoot, 'docs/plans/issue-31-x-plan.md');
    github.lookup.mockRejectedValue('boom');

    const result = await service.run();

    expect(result.untied).toEqual([
      { path, reason: 'looking up #31 failed: boom' },
    ]);
  });

  it('does not read pr- inside a longer word as a PR number', async () => {
    const path = writeIn(mainRoot, 'docs/plans/wait-for-pr-review-fix-plan.md');

    const result = await service.run();

    expect(result.untied).toEqual([
      { path, reason: 'no issue or PR number in the file name' },
    ]);
    expect(github.lookup).not.toHaveBeenCalled();
  });

  it('returns empty lists when neither directory exists', async () => {
    await expect(service.run()).resolves.toEqual({
      obsolete: [],
      open: [],
      untied: [],
    });
    expect(github.lookup).not.toHaveBeenCalled();
  });

  it('scans the main checkout, not the worktree it runs in', async () => {
    writeIn(worktreeRoot, 'docs/plans/issue-40-x-plan.md');

    await expect(service.run()).resolves.toEqual({
      obsolete: [],
      open: [],
      untied: [],
    });
  });

  it('looks up every number when there are more than one batch of them', async () => {
    const byNumber: Record<number, GithubItem> = {};
    for (let number = 1; number <= 10; number += 1) {
      writeIn(mainRoot, `docs/plans/issue-${number}-x-plan.md`);
      byNumber[number] = { kind: 'issue', state: 'open' };
    }
    stubStates(byNumber);

    const result = await service.run();

    expect(github.lookup).toHaveBeenCalledTimes(10);
    expect(result.open).toHaveLength(10);
  });
});
