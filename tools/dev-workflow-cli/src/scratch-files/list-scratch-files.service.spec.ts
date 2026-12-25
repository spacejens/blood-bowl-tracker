import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { ListScratchFilesService } from './list-scratch-files.service';
import type { ScratchCandidate, ScratchGroups } from './scratch-file-types';
import { ScratchGroupingService } from './scratch-grouping.service';
import { ScratchScanService } from './scratch-scan.service';

describe('ListScratchFilesService', () => {
  let service: ListScratchFilesService;
  let scan: MockProxy<ScratchScanService>;
  let grouping: MockProxy<ScratchGroupingService>;

  beforeEach(async () => {
    scan = mock<ScratchScanService>();
    grouping = mock<ScratchGroupingService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ListScratchFilesService,
        { provide: ScratchScanService, useValue: scan },
        { provide: ScratchGroupingService, useValue: grouping },
      ],
    }).compile();
    service = moduleRef.get(ListScratchFilesService);
  });

  it('prints the roots with the grouped scan candidates', async () => {
    const candidates: ScratchCandidate[] = [
      {
        checkout: 'worktree',
        status: '??',
        path: 'x.log',
        kind: 'file',
        sizeBytes: 12,
        absolutePath: '/wt/x.log',
      },
    ];
    const groups: ScratchGroups = {
      scratch: [
        { checkout: 'worktree', path: 'x.log', kind: 'file', sizeBytes: 12 },
      ],
      regenerable: [],
      mainUntracked: [],
    };
    scan.scan.mockResolvedValue({
      isWorktree: true,
      mainRoot: '/repo',
      worktreeRoot: '/wt',
      candidates,
    });
    grouping.group.mockReturnValue(groups);

    await expect(service.run()).resolves.toEqual({
      isWorktree: true,
      mainRoot: '/repo',
      worktreeRoot: '/wt',
      ...groups,
    });
    expect(grouping.group).toHaveBeenCalledWith(candidates);
  });
});
