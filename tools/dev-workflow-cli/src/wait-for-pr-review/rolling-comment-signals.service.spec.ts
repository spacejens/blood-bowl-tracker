import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ProsePhraseService } from './prose-phrase.service';
import { RollingCommentSignalsService } from './rolling-comment-signals.service';
import {
  COMPLETION_CANDIDATE,
  COMPLETION_REVIEW,
  HEAD_COMMITTED_DATE,
  HEAD_REF_OID,
  PR_COMMITS,
  RATE_LIMIT_EDIT_CANDIDATE,
  RATE_LIMIT_EDIT_SECTION,
  REVIEW_SKIPPED_CANDIDATE,
  REVIEW_SKIPPED_SECTION,
} from './wait-for-pr-review.test-helpers';

const CONTEXT = {
  headRefOid: HEAD_REF_OID,
  headCommittedDate: HEAD_COMMITTED_DATE,
  excludeCommentId: undefined,
};

describe('RollingCommentSignalsService', () => {
  let service: RollingCommentSignalsService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [RollingCommentSignalsService, ProsePhraseService],
    }).compile();
    service = moduleRef.get(RollingCommentSignalsService);
  });

  it('reports nothing when no half matched', () => {
    expect(
      service.outcome({ completion: null, rateLimitEdit: null }, CONTEXT),
    ).toBeUndefined();
  });

  it('reports a rate-limit edit under a composite content-fingerprint id', () => {
    expect(
      service.outcome({ rateLimitEdit: RATE_LIMIT_EDIT_CANDIDATE }, CONTEXT),
    ).toEqual({
      rateLimitComment: {
        id: expect.stringMatching(/^5304526638@[0-9a-f]{12}$/v) as unknown,
        body: RATE_LIMIT_EDIT_SECTION,
        submittedAt: RATE_LIMIT_EDIT_CANDIDATE.submittedAt,
      },
    });
  });

  it('drops a rate-limit edit whose composite id is excluded', () => {
    const first = service.outcome(
      { rateLimitEdit: RATE_LIMIT_EDIT_CANDIDATE },
      CONTEXT,
    );
    expect(
      service.outcome(
        { rateLimitEdit: RATE_LIMIT_EDIT_CANDIDATE },
        { ...CONTEXT, excludeCommentId: first?.rateLimitComment?.id },
      ),
    ).toBeUndefined();
  });

  it('ranks a rate-limit edit above a completion', () => {
    expect(
      service.outcome(
        {
          rateLimitEdit: RATE_LIMIT_EDIT_CANDIDATE,
          completion: COMPLETION_CANDIDATE,
        },
        CONTEXT,
      ),
    ).toHaveProperty('rateLimitComment');
  });

  it('reports a completion covering the head as a review-shaped result', () => {
    expect(
      service.outcome({ completion: COMPLETION_CANDIDATE }, CONTEXT),
    ).toEqual({ review: COMPLETION_REVIEW });
  });

  it('fails a completion closed when the head is unknown', () => {
    expect(
      service.outcome(
        { completion: COMPLETION_CANDIDATE },
        { ...CONTEXT, headRefOid: undefined },
      ),
    ).toBeUndefined();
  });

  describe('review-skipped block', () => {
    const skipped = (overrides: Record<string, unknown> = {}) => ({
      reviewSkippedEdit: { ...REVIEW_SKIPPED_CANDIDATE, ...overrides },
    });

    it('reports a block edited after the head commit under a composite id', () => {
      expect(service.outcome(skipped(), CONTEXT)).toEqual({
        reviewSkippedComment: {
          id: expect.stringMatching(/^5263781074@[0-9a-f]{12}$/v) as unknown,
          body: REVIEW_SKIPPED_SECTION,
          submittedAt: REVIEW_SKIPPED_CANDIDATE.submittedAt,
        },
      });
    });

    it('fingerprints the block content, so a different block gets a different id', () => {
      const first = service.outcome(skipped(), CONTEXT);
      const second = service.outcome(
        skipped({ section: `${REVIEW_SKIPPED_SECTION}> extra\n` }),
        CONTEXT,
      );
      expect(first?.reviewSkippedComment?.id).not.toBe(
        second?.reviewSkippedComment?.id,
      );
    });

    it('accepts a block edited in the same second the head was committed', () => {
      expect(
        service.outcome(skipped({ submittedAt: HEAD_COMMITTED_DATE }), CONTEXT),
      ).toHaveProperty('reviewSkippedComment');
    });

    it('ignores a block edited before the head was committed', () => {
      expect(
        service.outcome(
          skipped({ submittedAt: '2026-08-16T08:59:59Z' }),
          CONTEXT,
        ),
      ).toBeUndefined();
    });

    it('fails closed when the head committed date is unknown', () => {
      expect(
        service.outcome(skipped(), {
          ...CONTEXT,
          headCommittedDate: undefined,
        }),
      ).toBeUndefined();
    });

    it('fails closed when either date does not parse', () => {
      expect(
        service.outcome(skipped(), {
          ...CONTEXT,
          headCommittedDate: 'not-a-date',
        }),
      ).toBeUndefined();
      expect(
        service.outcome(skipped({ submittedAt: 'not-a-date' }), CONTEXT),
      ).toBeUndefined();
    });

    it('ignores the phrase when it appears only inside a code span', () => {
      expect(
        service.outcome(
          skipped({
            section:
              '\n> ## Review skipped\n> Quoted: `did not have any reviewable changes`\n',
          }),
          CONTEXT,
        ),
      ).toBeUndefined();
    });

    it('ignores another skip reason such as a draft PR', () => {
      expect(
        service.outcome(
          skipped({
            section:
              '\n\n> [!IMPORTANT]\n> ## Review skipped\n> \n> Draft detected.\n> \n',
          }),
          CONTEXT,
        ),
      ).toBeUndefined();
    });

    it('ignores a malformed candidate', () => {
      expect(
        service.outcome({ reviewSkippedEdit: { id: 5 } }, CONTEXT),
      ).toBeUndefined();
    });

    it('ranks a rate-limit edit above it', () => {
      expect(
        service.outcome(
          { ...skipped(), rateLimitEdit: RATE_LIMIT_EDIT_CANDIDATE },
          CONTEXT,
        ),
      ).toEqual({
        rateLimitComment: expect.objectContaining({
          body: RATE_LIMIT_EDIT_SECTION,
        }) as unknown,
      });
    });

    it('ranks a completion above it', () => {
      expect(
        service.outcome(
          { ...skipped(), completion: COMPLETION_CANDIDATE },
          CONTEXT,
        ),
      ).toEqual({ review: COMPLETION_REVIEW });
    });
  });

  describe('headCommittedDate', () => {
    it('picks the committed date of the commit whose oid is the head', () => {
      expect(service.headCommittedDate(PR_COMMITS, HEAD_REF_OID)).toBe(
        HEAD_COMMITTED_DATE,
      );
    });

    it('is undefined when the head is unknown', () => {
      expect(service.headCommittedDate(PR_COMMITS, undefined)).toBeUndefined();
    });

    it('is undefined when no commit is the head', () => {
      expect(
        service.headCommittedDate(PR_COMMITS, 'f'.repeat(40)),
      ).toBeUndefined();
    });

    it('is undefined for a malformed commit list', () => {
      expect(
        service.headCommittedDate(undefined, HEAD_REF_OID),
      ).toBeUndefined();
      expect(
        service.headCommittedDate([{ oid: HEAD_REF_OID }], HEAD_REF_OID),
      ).toBeUndefined();
    });
  });
});
