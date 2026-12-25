import { spawnSync } from 'node:child_process';

import { ProcessRunnerService } from '@blood-bowl-tracker/dev-workflow-shared';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { CheckCoderabbitActivityService } from './check-coderabbit-activity.service';

const JQ_AVAILABLE = spawnSync('jq', ['--version']).status === 0;
const SKIP_WITHOUT_JQ = !JQ_AVAILABLE && !process.env.CI;

const BOT = { login: 'coderabbitai' };
const HUMAN = { login: 'someone-else' };
const BEFORE_NOTICE = '2026-01-01T00:00:09Z';
const NOTICE_AT = '2026-01-01T00:00:10Z';
const AFTER_NOTICE = '2026-01-01T00:00:11Z';
const SKIP_MARKER =
  '<!-- This is an auto-generated comment: skip review by coderabbit.ai -->';
const BOT_USER_REASON = 'Bot user detected.';
const NO_SEAT_REASON =
  'This PR was authored by a bot without an assigned CodeRabbit review seat.';

function skipNotice(reason: string) {
  return `${SKIP_MARKER}\n\n> [!IMPORTANT]\n> ## Review skipped\n> \n> ${reason}\n`;
}

/**
 * Runs the jq program the service hands to `gh` through the real `jq` binary,
 * so it is judged by what it selects rather than by its text. Skipped locally
 * where `jq` is not installed, but always run when `CI` is set.
 */
describe.skipIf(SKIP_WITHOUT_JQ)(
  'CheckCoderabbitActivityService program against real jq',
  () => {
    let program: string;

    beforeEach(async () => {
      const processRunner = mock<ProcessRunnerService>();
      processRunner.run.mockResolvedValue({
        exitCode: 0,
        stdout: '{"hasActivity":false,"noReviewSeat":false}',
        stderr: '',
      });
      const moduleRef = await Test.createTestingModule({
        providers: [
          CheckCoderabbitActivityService,
          { provide: ProcessRunnerService, useValue: processRunner },
        ],
      }).compile();
      await moduleRef.get(CheckCoderabbitActivityService).run('1');
      program = processRunner.run.mock.calls[0]?.[1][6] ?? '';
    });

    function runJq(payload: { comments?: unknown[]; reviews?: unknown[] }) {
      const result = spawnSync('jq', ['-c', program], {
        input: JSON.stringify({ comments: [], reviews: [], ...payload }),
        encoding: 'utf8',
      });
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
      return JSON.parse(result.stdout) as unknown;
    }

    function comment(body: string, author: { login: string } | null = BOT) {
      return { author, body, createdAt: NOTICE_AT };
    }

    it.each([
      ['bot user', BOT_USER_REASON],
      ['missing seat', NO_SEAT_REASON],
      ['upper-case bot user', BOT_USER_REASON.toUpperCase()],
      ['upper-case missing seat', NO_SEAT_REASON.toUpperCase()],
    ])('sets noReviewSeat for the %s notice', (_label, reason) => {
      expect(runJq({ comments: [comment(skipNotice(reason))] })).toEqual({
        hasActivity: true,
        noReviewSeat: true,
      });
    });

    it.each([
      ['Draft detected.'],
      ['Ignore keyword(s) in the title.'],
      [
        'Review was skipped as selected files did not have any reviewable changes.',
      ],
    ])('leaves noReviewSeat unset for the skip reason %j', (reason) => {
      expect(runJq({ comments: [comment(skipNotice(reason))] })).toEqual({
        hasActivity: true,
        noReviewSeat: false,
      });
    });

    it.each([[BOT_USER_REASON], [NO_SEAT_REASON]])(
      'ignores %j quoted without the skip-review marker',
      (reason) => {
        expect(runJq({ comments: [comment(`> ${reason}`)] })).toEqual({
          hasActivity: true,
          noReviewSeat: false,
        });
      },
    );

    it.each([
      ['another user', HUMAN],
      ['a deleted account', null],
    ])('ignores a notice posted by %s', (_label, author) => {
      expect(
        runJq({ comments: [comment(skipNotice(BOT_USER_REASON), author)] }),
      ).toEqual({ hasActivity: false, noReviewSeat: false });
    });

    it.each([
      {
        label: 'clears the flag on a later CodeRabbit review',
        author: BOT,
        submittedAt: AFTER_NOTICE,
        noReviewSeat: false,
      },
      {
        label: 'keeps the flag on an earlier CodeRabbit review',
        author: BOT,
        submittedAt: BEFORE_NOTICE,
        noReviewSeat: true,
      },
      {
        label: 'keeps the flag on a later human review',
        author: HUMAN,
        submittedAt: AFTER_NOTICE,
        noReviewSeat: true,
      },
    ])('$label', ({ author, submittedAt, noReviewSeat }) => {
      expect(
        runJq({
          comments: [comment(skipNotice(BOT_USER_REASON))],
          reviews: [{ author, submittedAt }],
        }),
      ).toEqual({ hasActivity: true, noReviewSeat });
    });

    it('reports neither flag for a PR without comments or reviews', () => {
      expect(runJq({})).toEqual({ hasActivity: false, noReviewSeat: false });
    });
  },
);
