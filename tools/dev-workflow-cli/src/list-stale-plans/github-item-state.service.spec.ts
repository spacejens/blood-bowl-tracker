import { ProcessRunnerService } from '@blood-bowl-tracker/dev-workflow-shared';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { GithubItem } from './github-item-state.service';
import {
  GithubItemStateService,
  ITEM_STATE_JQ,
} from './github-item-state.service';

describe('GithubItemStateService', () => {
  let service: GithubItemStateService;
  let processRunner: MockProxy<ProcessRunnerService>;

  beforeEach(async () => {
    processRunner = mock<ProcessRunnerService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        GithubItemStateService,
        { provide: ProcessRunnerService, useValue: processRunner },
      ],
    }).compile();
    service = moduleRef.get(GithubItemStateService);
  });

  const printed = (stdout: string): void => {
    processRunner.run.mockResolvedValue({ exitCode: 0, stdout, stderr: '' });
  };

  it('asks the issues endpoint, which answers for issues and PRs alike', async () => {
    printed('{"state":"open","isPullRequest":false,"merged":false}\n');

    await service.lookup(42);

    expect(processRunner.run).toHaveBeenCalledWith(
      'gh',
      ['api', 'repos/{owner}/{repo}/issues/42', '--jq', ITEM_STATE_JQ],
      60_000,
    );
  });

  it.each<[string, object, GithubItem]>([
    [
      'an open issue',
      { state: 'open', isPullRequest: false, merged: false },
      { kind: 'issue', state: 'open' },
    ],
    [
      'a closed issue',
      { state: 'closed', isPullRequest: false, merged: false },
      { kind: 'issue', state: 'closed' },
    ],
    [
      'an open PR',
      { state: 'open', isPullRequest: true, merged: false },
      { kind: 'pr', state: 'open' },
    ],
    [
      'a closed, unmerged PR',
      { state: 'closed', isPullRequest: true, merged: false },
      { kind: 'pr', state: 'closed' },
    ],
    [
      'a merged PR',
      { state: 'closed', isPullRequest: true, merged: true },
      { kind: 'pr', state: 'merged' },
    ],
  ])('maps %s', async (_label, payload, expected) => {
    printed(JSON.stringify(payload));

    await expect(service.lookup(7)).resolves.toEqual(expected);
  });

  it('throws with gh stderr on a non-zero exit', async () => {
    processRunner.run.mockResolvedValue({
      exitCode: 1,
      stdout: '',
      stderr: 'gh: Not Found (HTTP 404)\n',
    });

    await expect(service.lookup(7)).rejects.toThrow(
      new Error(
        'gh api lookup of #7 failed (exit 1): gh: Not Found (HTTP 404)',
      ),
    );
  });

  it('throws on output that is not JSON', async () => {
    printed('not json');

    await expect(service.lookup(7)).rejects.toThrow(
      new Error("gh api lookup of #7 printed unexpected output: 'not json'"),
    );
  });

  it('throws on JSON of the wrong shape', async () => {
    printed('{"state":"weird","isPullRequest":false,"merged":false}');

    await expect(service.lookup(7)).rejects.toThrow(
      new Error(
        'gh api lookup of #7 printed unexpected output: ' +
          '\'{"state":"weird","isPullRequest":false,"merged":false}\'',
      ),
    );
  });
});
