import { ProcessRunnerService } from '@blood-bowl-tracker/dev-workflow-shared';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { CheckCoderabbitActivityService } from './check-coderabbit-activity.service';

describe('CheckCoderabbitActivityService', () => {
  let service: CheckCoderabbitActivityService;
  let processRunner: MockProxy<ProcessRunnerService>;

  beforeEach(async () => {
    processRunner = mock<ProcessRunnerService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        CheckCoderabbitActivityService,
        { provide: ProcessRunnerService, useValue: processRunner },
      ],
    }).compile();
    service = moduleRef.get(CheckCoderabbitActivityService);
  });

  /** A `gh pr view --jq` invocation that printed the given output. */
  function ghResult(stdout: string, exitCode = 0, stderr = '') {
    return { exitCode, stdout, stderr };
  }

  /** The JSON object the jq program prints. */
  function printed(hasActivity: boolean, noReviewSeat: boolean) {
    return ghResult(JSON.stringify({ hasActivity, noReviewSeat }) + '\n');
  }

  it('reports activity without a seat problem', async () => {
    processRunner.run.mockResolvedValue(printed(true, false));

    await expect(service.run('634')).resolves.toEqual({
      hasActivity: true,
      noReviewSeat: false,
    });
  });

  it('reports no activity when CodeRabbit never engaged', async () => {
    processRunner.run.mockResolvedValue(printed(false, false));

    await expect(service.run('634')).resolves.toEqual({
      hasActivity: false,
      noReviewSeat: false,
    });
  });

  it('reports the missing review seat notice', async () => {
    processRunner.run.mockResolvedValue(printed(true, true));

    await expect(service.run('1459')).resolves.toEqual({
      hasActivity: true,
      noReviewSeat: true,
    });
  });

  it('returns only the two flags when the output carries extra fields', async () => {
    processRunner.run.mockResolvedValue(
      ghResult('{"hasActivity":true,"noReviewSeat":false,"extra":1}\n'),
    );

    await expect(service.run('634')).resolves.toEqual({
      hasActivity: true,
      noReviewSeat: false,
    });
  });

  it('tolerates surrounding whitespace in the printed output', async () => {
    processRunner.run.mockResolvedValue(
      ghResult('  {"hasActivity":true,"noReviewSeat":false}  \n'),
    );

    await expect(service.run('634')).resolves.toEqual({
      hasActivity: true,
      noReviewSeat: false,
    });
  });

  it('asks gh for comments and reviews, matching the login case-insensitively', async () => {
    processRunner.run.mockResolvedValue(printed(false, false));

    await service.run('634');

    expect(processRunner.run).toHaveBeenCalledTimes(1);
    expect(processRunner.run.mock.calls[0]?.[0]).toBe('gh');
    const args = defined(processRunner.run.mock.calls[0]?.[1]);
    expect(args[5]).toBe('--jq');
    expect(args.slice(0, 5)).toEqual([
      'pr',
      'view',
      '634',
      '--json',
      'comments,reviews',
    ]);
    const jq = args[6];
    expect(jq).toContain('test("coderabbit"; "i")');
    expect(jq).toContain('without an assigned coderabbit review seat');
    expect(jq).toContain('bot user detected');
    expect(jq).toContain('skip review by coderabbit.ai');
    expect(jq).toContain('.submittedAt');
    expect(jq).toContain('{hasActivity: ([(.comments[]?.author.login // "")');
    expect(jq).toContain('(.reviews[]?.author.login // "")]');
    expect(jq).toContain('any(test("coderabbit"; "i"))), noReviewSeat: ');
    expect(jq).toContain('.createdAt] | max) as $notice');
    expect(jq).toContain('if $notice == null then false else ');
    expect(jq).toContain('all(. < $notice)');
  });

  it('throws with gh stderr when the lookup fails', async () => {
    processRunner.run.mockResolvedValue(
      ghResult('', 1, 'could not resolve to a PullRequest\n'),
    );

    await expect(service.run('634')).rejects.toThrow(
      new Error(
        'gh pr view 634 failed (exit 1): could not resolve to a PullRequest',
      ),
    );
  });

  it('throws when the output is neither true nor false', async () => {
    processRunner.run.mockResolvedValue(ghResult('true\n'));

    await expect(service.run('634')).rejects.toThrow(
      new Error("gh pr view 634 printed unexpected output: 'true'"),
    );
  });

  it.each([
    ['null', 'null'],
    ['an array', '[true,false]'],
    ['an empty object', '{}'],
    ['a missing noReviewSeat', '{"hasActivity":true}'],
    ['a missing hasActivity', '{"noReviewSeat":false}'],
    ['a non-boolean hasActivity', '{"hasActivity":"yes","noReviewSeat":false}'],
    ['a non-boolean noReviewSeat', '{"hasActivity":true,"noReviewSeat":"yes"}'],
  ])('throws on %s', async (_label, output) => {
    processRunner.run.mockResolvedValue(ghResult(output + '\n'));

    await expect(service.run('634')).rejects.toThrow('unexpected output');
  });

  it('throws when the output is empty', async () => {
    processRunner.run.mockResolvedValue(ghResult('\n'));

    await expect(service.run('634')).rejects.toThrow('unexpected output');
    expect(processRunner.run).toHaveBeenCalledTimes(1);
  });

  it('rejects a missing pr number without calling gh', async () => {
    await expect(service.run(undefined)).rejects.toThrow(
      'check-coderabbit-activity <pr-number>',
    );
    expect(processRunner.run).not.toHaveBeenCalled();
  });

  it.each(['12abc', 'abc12'])(
    'rejects the partly numeric pr number %s without calling gh',
    async (prNumber) => {
      await expect(service.run(prNumber)).rejects.toThrow(
        'check-coderabbit-activity <pr-number>',
      );
      expect(processRunner.run).not.toHaveBeenCalled();
    },
  );

  it('rejects a non-numeric pr number without calling gh', async () => {
    await expect(service.run('--help')).rejects.toThrow(
      'check-coderabbit-activity <pr-number>',
    );
    expect(processRunner.run).not.toHaveBeenCalled();
  });
});
