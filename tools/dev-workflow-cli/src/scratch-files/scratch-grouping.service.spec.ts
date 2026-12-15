import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type { ScratchCandidate } from './scratch-file-types';
import { ScratchGroupingService } from './scratch-grouping.service';

const candidate = (overrides: Partial<ScratchCandidate>): ScratchCandidate => ({
  checkout: 'worktree',
  status: '!!',
  path: 'x.log',
  kind: 'file',
  sizeBytes: 1,
  absolutePath: '/abs/x.log',
  ...overrides,
});

describe('ScratchGroupingService', () => {
  let service: ScratchGroupingService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [ScratchGroupingService],
    }).compile();
    service = moduleRef.get(ScratchGroupingService);
  });

  it.each([
    'tools/review-race/output/',
    'tools/review-player/output/report.html',
    'docs/schemaspy-output/',
    'packages/db/reports/mutation/',
    'reports/mutation/mutation.html',
    'tools/dev-workflow-cli/.stryker-tmp/',
  ])('treats %s as regenerable', (path) => {
    expect(service.isRegenerable(path)).toBe(true);
  });

  it.each([
    'tools/import-tp/output/',
    'reports/other.html',
    'docs/schemaspy.md',
    'x.log',
  ])('does not treat %s as regenerable', (path) => {
    expect(service.isRegenerable(path)).toBe(false);
  });

  it('puts each candidate in exactly one group, in the printed shape', () => {
    const groups = service.group([
      candidate({ checkout: 'main', status: '??', path: 'notes.md' }),
      candidate({
        checkout: 'main',
        status: '??',
        path: 'tools/review-race/output/x.html',
      }),
      candidate({
        checkout: 'main',
        status: '!!',
        path: 'tools/review-race/output/',
        kind: 'directory',
        sizeBytes: 9,
      }),
      candidate({
        checkout: 'worktree',
        status: '??',
        path: 'debug.log',
        sizeBytes: 4,
      }),
    ]);

    expect(groups).toEqual({
      mainUntracked: [
        { checkout: 'main', path: 'notes.md', kind: 'file', sizeBytes: 1 },
        {
          checkout: 'main',
          path: 'tools/review-race/output/x.html',
          kind: 'file',
          sizeBytes: 1,
        },
      ],
      regenerable: [
        {
          checkout: 'main',
          path: 'tools/review-race/output/',
          kind: 'directory',
          sizeBytes: 9,
        },
      ],
      scratch: [
        { checkout: 'worktree', path: 'debug.log', kind: 'file', sizeBytes: 4 },
      ],
    });
  });
});
