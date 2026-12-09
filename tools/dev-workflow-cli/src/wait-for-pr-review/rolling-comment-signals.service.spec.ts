import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ProsePhraseService } from './prose-phrase.service';
import { RollingCommentSignalsService } from './rolling-comment-signals.service';
import {
  COMPLETION_CANDIDATE,
  COMPLETION_REVIEW,
  HEAD_REF_OID,
  RATE_LIMIT_EDIT_CANDIDATE,
  RATE_LIMIT_EDIT_SECTION,
} from './wait-for-pr-review.test-helpers';

const CONTEXT = { headRefOid: HEAD_REF_OID, excludeCommentId: undefined };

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
        id: expect.stringMatching(/^5304526638@[0-9a-f]{12}$/) as unknown,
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
});
