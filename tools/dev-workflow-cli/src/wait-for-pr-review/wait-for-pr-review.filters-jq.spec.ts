import { spawnSync } from 'node:child_process';

import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type { WaitForPrReviewFilterOptions } from './wait-for-pr-review-filters.service';
import { WaitForPrReviewFiltersService } from './wait-for-pr-review-filters.service';

const JQ_AVAILABLE = spawnSync('jq', ['--version']).status === 0;
const SKIP_WITHOUT_JQ = !JQ_AVAILABLE && !process.env.CI;

/** 2026-01-01T00:00:10Z, the watermark every case here is measured against. */
const SINCE = 1_767_225_610;
const AT_SINCE = '2026-01-01T00:00:10Z';
const BEFORE_SINCE = '2026-01-01T00:00:09Z';
const BOT = { login: 'coderabbitai[bot]' };
const HUMAN = { login: 'someone-else' };
const SKIP_START =
  '<!-- This is an auto-generated comment: skip review by coderabbit.ai -->';
const SKIP_END =
  '<!-- end of auto-generated comment: skip review by coderabbit.ai -->';
const NO_REVIEWABLE_SECTION =
  '\n> ## Review skipped\n> \n' +
  '> Review was skipped as selected files did not have any reviewable changes.\n';

/**
 * Runs the generated jq programs through the real `jq` binary, so the
 * clauses (author test, watermark bound, exclusion joins, phrase sets) are
 * judged by what they select rather than by their text. `jq` is a
 * prerequisite because the filter programs are jq code that only jq can
 * judge. The suite is skipped locally where `jq` is not installed, but when
 * `CI` is set it always runs, so CI must provide `jq` or these tests fail.
 */
describe.skipIf(SKIP_WITHOUT_JQ)(
  'WaitForPrReviewFiltersService programs against real jq',
  () => {
    let service: WaitForPrReviewFiltersService;

    beforeEach(async () => {
      const moduleRef = await Test.createTestingModule({
        providers: [WaitForPrReviewFiltersService],
      }).compile();
      service = moduleRef.get(WaitForPrReviewFiltersService);
    });

    function options(
      extra: Partial<WaitForPrReviewFilterOptions> = {},
    ): WaitForPrReviewFilterOptions {
      return {
        prNumber: '1',
        developerLogin: 'dev',
        sinceEpochSeconds: SINCE,
        ...extra,
      };
    }

    function runJq(program: string, input: unknown): Record<string, unknown> {
      const result = spawnSync('jq', ['-c', program], {
        input: JSON.stringify(input),
        encoding: 'utf8',
      });
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
      return JSON.parse(result.stdout) as Record<string, unknown>;
    }

    function reviews(
      extra: Partial<WaitForPrReviewFilterOptions>,
      payload: {
        reviews?: unknown[];
        comments?: unknown[];
        commits?: unknown[];
      },
    ) {
      return runJq(service.reviewsCall(options(extra)), {
        reviews: [],
        comments: [],
        headRefOid: 'abc',
        ...payload,
      });
    }

    function comment(
      id: string,
      body: string,
      overrides: Record<string, unknown> = {},
    ) {
      return { id, author: BOT, body, createdAt: AT_SINCE, ...overrides };
    }

    it('skips every excluded review id and picks the first remaining review', () => {
      const review = (id: string, submittedAt = AT_SINCE) => ({
        id,
        author: HUMAN,
        submittedAt,
      });

      const result = reviews(
        { excludeReviewId: 'R1', excludeReviewIds: ['R2', 'R3'] },
        {
          reviews: [
            review('R1'),
            review('R2'),
            review('R3'),
            review('R0', BEFORE_SINCE),
            { id: 'RN', author: HUMAN, submittedAt: null },
            review('R4'),
          ],
        },
      );

      expect(result.review).toMatchObject({ id: 'R4' });
    });

    it('selects a rate-limit comment only from a CodeRabbit author, at or after the watermark', () => {
      const body = 'You have hit the rate limit.';

      const result = reviews(
        {},
        {
          comments: [
            comment('human', body, { author: HUMAN }),
            comment('old', body, { createdAt: BEFORE_SINCE }),
            comment('undated', body, { createdAt: null }),
            comment('hit', body),
          ],
        },
      );

      expect(result.rateLimitComment).toEqual({
        id: 'hit',
        body,
        submittedAt: AT_SINCE,
      });
    });

    it.each([
      ["CodeRabbit couldn't update its existing comment."],
      ['CodeRabbit couldn’t update its existing comment.'],
      ['CodeRabbit could not update its existing comment.'],
      ["CodeRabbit can't update its existing comment."],
      ['CodeRabbit can’t update its existing comment.'],
      ['CodeRabbit cannot update its existing comment.'],
    ])('detects the comment-update failure wording %j', (body) => {
      const result = reviews({}, { comments: [comment('upd', body)] });

      expect(result.commentUpdateFailedComment).toMatchObject({ id: 'upd' });
    });

    it('selects a star-gate comment only from a CodeRabbit author, at or after the watermark', () => {
      const body = 'This repository does not receive automatic reviews.';

      const result = reviews(
        {},
        {
          comments: [
            comment('human', body, { author: HUMAN }),
            comment('old', body, { createdAt: BEFORE_SINCE }),
            comment('undated', body, { createdAt: null }),
            comment('hit', body),
          ],
        },
      );

      expect(result.starGateComment).toMatchObject({ id: 'hit' });
    });

    it('does not read the rolling walkthrough comment as a star-gate notice', () => {
      const result = reviews(
        {},
        {
          comments: [
            comment(
              'walkthrough',
              '<!-- recent_review_start -->does not receive automatic reviews',
            ),
          ],
        },
      );

      expect(result.starGateComment).toBeNull();
    });

    it('selects a rate-limit edit only from a CodeRabbit author, updated at or after the watermark', () => {
      const edited = (id: number, overrides: Record<string, unknown> = {}) => ({
        id,
        user: BOT,
        updated_at: AT_SINCE,
        body:
          '<!-- This is an auto-generated comment: rate limited by coderabbit.ai -->' +
          'You have hit the rate limit.' +
          '<!-- end of auto-generated comment: rate limited by coderabbit.ai -->',
        ...overrides,
      });

      const result = runJq(service.rollingComment(options()), [
        edited(1, { user: HUMAN }),
        edited(2, { updated_at: BEFORE_SINCE }),
        edited(3),
      ]);

      expect(result.rateLimitEdit).toMatchObject({
        id: '3',
        submittedAt: AT_SINCE,
      });
    });

    it('selects a completion only from a comment updated at or after the watermark', () => {
      const rolling = (id: number, updatedAt: string) => ({
        id,
        user: BOT,
        updated_at: updatedAt,
        body:
          '<!-- recent_review_status_start -->No actionable comments were generated.' +
          '<!-- recent_review_status_end -->' +
          '<!-- recent_review_start -->x<!-- recent_review_end -->',
      });

      const result = runJq(service.rollingComment(options()), [
        { ...rolling(0, AT_SINCE), user: HUMAN },
        rolling(1, BEFORE_SINCE),
        rolling(2, AT_SINCE),
      ]);

      expect(result.completion).toMatchObject({
        id: `2@${SINCE}`,
        submittedAt: AT_SINCE,
      });
    });

    it('selects a review-skipped edit only from a CodeRabbit author, updated at or after the watermark', () => {
      const skipped = (
        id: number,
        overrides: Record<string, unknown> = {},
      ) => ({
        id,
        user: BOT,
        updated_at: AT_SINCE,
        body: `${SKIP_START}${NO_REVIEWABLE_SECTION}${SKIP_END}`,
        ...overrides,
      });

      const result = runJq(service.rollingComment(options()), [
        skipped(1, { user: HUMAN }),
        skipped(2, { updated_at: BEFORE_SINCE }),
        skipped(3),
      ]);

      expect(result.reviewSkippedEdit).toEqual({
        id: '3',
        submittedAt: AT_SINCE,
        section: NO_REVIEWABLE_SECTION,
      });
    });

    it('emits no review-skipped edit for another skip reason', () => {
      const result = runJq(service.rollingComment(options()), [
        {
          id: 1,
          user: BOT,
          updated_at: AT_SINCE,
          body: `${SKIP_START}\n> ## Review skipped\n> \n> Draft detected.\n${SKIP_END}`,
        },
      ]);

      expect(result.reviewSkippedEdit).toBeNull();
    });

    it('emits no review-skipped edit when the phrase sits outside the paired markers', () => {
      const result = runJq(service.rollingComment(options()), [
        {
          id: 1,
          user: BOT,
          updated_at: AT_SINCE,
          body:
            `${SKIP_START}\n> Draft detected.\n${SKIP_END}\n` +
            'Selected files did not have any reviewable changes.',
        },
        {
          id: 2,
          user: BOT,
          updated_at: AT_SINCE,
          body: `${SKIP_START}${NO_REVIEWABLE_SECTION}`,
        },
      ]);

      expect(result.reviewSkippedEdit).toBeNull();
    });

    it('reports each commit with only its oid and committed date', () => {
      const result = reviews(
        {},
        {
          commits: [
            { oid: 'a1', committedDate: AT_SINCE, messageHeadline: 'x' },
            { oid: 'b2', committedDate: BEFORE_SINCE, authors: [] },
          ],
        },
      );

      expect(result.commits).toEqual([
        { oid: 'a1', committedDate: AT_SINCE },
        { oid: 'b2', committedDate: BEFORE_SINCE },
      ]);
    });

    it('reports an empty commit list when the payload carries none', () => {
      expect(reviews({}, {}).commits).toEqual([]);
    });
  },
);
