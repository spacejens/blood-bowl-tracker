import type { ProcessRunnerService } from '@blood-bowl-tracker/dev-workflow-shared';
import { defined } from '@blood-bowl-tracker/test-support';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';

import type { ReplyWindowService } from './reply-window.service';
import type { ThreadReplyService } from './thread-reply.service';
import type { WaitForPrReviewService } from './wait-for-pr-review.service';
import {
  COMMENT_UPDATE_FAILED,
  createHarness,
  EMPTY,
  FOUND,
  mockGh,
  OPTIONS,
  RATE_LIMITED,
  REVIEW,
  rollingResult,
  runWait,
  STAR_GATED,
} from './wait-for-pr-review.test-helpers';

const THREAD_REPLY = {
  id: 'PRRC_reply1',
  body: 'The finding is still not addressed: the guard is missing.',
  submittedAt: '2026-08-11T10:05:00Z',
  url: 'https://github.com/spacejens/blood-bowl-tracker/pull/392#discussion_r1',
  path: 'src/a.ts',
};

const FOUND_REPLY = { status: 'reply', reply: THREAD_REPLY } as const;
const NONE = { status: 'none' } as const;
const FAILED = { status: 'failed' } as const;

/**
 * A reply inside an existing review thread (CodeRabbit answering Claude's
 * reply) is not a review, so the wait looks for it separately, once per
 * poll, after every other outcome has had its chance.
 */
describe('WaitForPrReviewService thread replies', () => {
  let service: WaitForPrReviewService;
  let processRunner: MockProxy<ProcessRunnerService>;
  let threadReplies: MockProxy<ThreadReplyService>;
  let replyWindow: MockProxy<ReplyWindowService>;

  beforeEach(async () => {
    vi.useFakeTimers();
    ({ service, processRunner, threadReplies, replyWindow } =
      await createHarness());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns a pending thread reply when the poll finds no review', async () => {
    mockGh(processRunner, EMPTY);
    threadReplies.pendingReply.mockResolvedValue(FOUND_REPLY);

    const result = await runWait(service, OPTIONS);

    expect(result).toEqual({
      found: false,
      threadReply: true,
      threadReplyComment: THREAD_REPLY,
    });
    expect(threadReplies.pendingReply).toHaveBeenCalledTimes(1);
    const [query, timeoutMs] = defined(
      threadReplies.pendingReply.mock.calls[0],
    );
    expect(query).toMatchObject({
      prNumber: '392',
      sinceEpochSeconds: OPTIONS.sinceEpochSeconds,
    });
    expect(timeoutMs).toBeGreaterThan(0);
  });

  it('passes the excluded thread reply id to the lookup', async () => {
    mockGh(processRunner, EMPTY);
    threadReplies.pendingReply.mockResolvedValue(NONE);

    await runWait(service, {
      ...OPTIONS,
      timeoutMs: 60_000,
      excludeThreadReplyId: 'PRRC_reply0',
    });

    const [query] = defined(threadReplies.pendingReply.mock.calls[0]);
    expect(query).toMatchObject({ excludeThreadReplyId: 'PRRC_reply0' });
  });

  it('lets a formal review outrank a thread reply', async () => {
    mockGh(processRunner, FOUND);
    threadReplies.pendingReply.mockResolvedValue(FOUND_REPLY);

    const result = await runWait(service, OPTIONS);

    expect(result).toEqual({ found: true, review: REVIEW });
    expect(threadReplies.pendingReply).not.toHaveBeenCalled();
  });

  it('lets a rate-limit comment outrank a thread reply', async () => {
    mockGh(processRunner, RATE_LIMITED);
    threadReplies.pendingReply.mockResolvedValue(FOUND_REPLY);

    const result = await runWait(service, OPTIONS);

    expect(result).toMatchObject({ found: false, rateLimited: true });
    expect(threadReplies.pendingReply).not.toHaveBeenCalled();
  });

  it('lets a comment-update-failure comment outrank a thread reply', async () => {
    mockGh(processRunner, COMMENT_UPDATE_FAILED);
    threadReplies.pendingReply.mockResolvedValue(FOUND_REPLY);

    const result = await runWait(service, OPTIONS);

    expect(result).toMatchObject({ found: false, commentUpdateFailed: true });
    expect(threadReplies.pendingReply).not.toHaveBeenCalled();
  });

  it('keeps polling until a thread reply appears', async () => {
    mockGh(processRunner, EMPTY);
    threadReplies.pendingReply
      .mockResolvedValueOnce(NONE)
      .mockResolvedValueOnce(FOUND_REPLY);

    const result = await runWait(service, { ...OPTIONS, intervalMs: 30_000 });

    expect(result).toMatchObject({ threadReply: true });
    expect(threadReplies.pendingReply).toHaveBeenCalledTimes(2);
  });

  it('times out when no thread reply ever appears', async () => {
    mockGh(processRunner, EMPTY);
    threadReplies.pendingReply.mockResolvedValue(NONE);

    const result = await runWait(service, { ...OPTIONS, timeoutMs: 60_000 });

    expect(result).toEqual({ found: false, timedOut: true });
  });

  it('does not look for thread replies while a trigger is scheduled', async () => {
    mockGh(processRunner, EMPTY);
    threadReplies.pendingReply.mockResolvedValue(FOUND_REPLY);

    const result = await runWait(service, {
      ...OPTIONS,
      timeoutMs: 60_000,
      triggerAfterEpochSeconds: Math.floor(Date.now() / 1000) + 3600,
    });

    expect(result).toEqual({ found: false, timedOut: true });
    expect(threadReplies.pendingReply).not.toHaveBeenCalled();
  });

  it('reports a thread reply only after the poll that posted a trigger', async () => {
    mockGh(processRunner, STAR_GATED);
    threadReplies.pendingReply.mockResolvedValue(FOUND_REPLY);

    const result = await runWait(service, OPTIONS);

    expect(result).toMatchObject({ threadReply: true });
    expect(threadReplies.pendingReply).toHaveBeenCalledTimes(1);
    expect(processRunner.run).toHaveBeenCalledWith(
      'gh',
      ['pr', 'comment', '392', '--body', '@coderabbitai review'],
      expect.any(Number),
    );
  });

  it('skips the thread-reply lookup once the poll ran past the deadline', async () => {
    processRunner.run.mockImplementation((_command, args) => {
      vi.setSystemTime(Date.now() + 120_000);
      return Promise.resolve(args[0] === 'api' ? rollingResult({}) : EMPTY);
    });
    threadReplies.pendingReply.mockResolvedValue(FOUND_REPLY);

    const result = await runWait(service, { ...OPTIONS, timeoutMs: 60_000 });

    expect(result).toEqual({
      found: false,
      timedOut: true,
      threadReplyCheckFailed: true,
    });
    expect(threadReplies.pendingReply).not.toHaveBeenCalled();
  });

  describe('with threadRepliesOnly', () => {
    it('makes no gh call of its own and returns the thread reply', async () => {
      threadReplies.pendingReply.mockResolvedValue(FOUND_REPLY);

      const result = await runWait(service, {
        ...OPTIONS,
        threadRepliesOnly: true,
      });

      expect(result).toEqual({
        found: false,
        threadReply: true,
        threadReplyComment: THREAD_REPLY,
      });
      expect(processRunner.run).not.toHaveBeenCalled();
    });

    it('returns a reply that only appears for the final lookup, never looking after the deadline', async () => {
      const start = Date.now();
      const lookupTimes: number[] = [];
      replyWindow.sleepMs
        .mockReturnValueOnce(30_000)
        .mockReturnValueOnce(30_000)
        .mockReturnValueOnce(30_000)
        .mockReturnValueOnce(30_000)
        .mockReturnValueOnce(30_000)
        .mockReturnValueOnce(25_000);
      threadReplies.pendingReply.mockImplementation(() => {
        lookupTimes.push(Date.now() - start);
        return Promise.resolve(lookupTimes.length === 7 ? FOUND_REPLY : NONE);
      });

      const result = await runWait(service, {
        ...OPTIONS,
        threadRepliesOnly: true,
        intervalMs: 30_000,
        timeoutMs: 180_000,
      });

      expect(result).toMatchObject({ threadReply: true });
      expect(lookupTimes).toHaveLength(7);
      expect(lookupTimes[6]).toBe(175_000);
    });

    it('starts no lookup at or after the deadline when none finds a reply', async () => {
      const start = Date.now();
      const lookupTimes: number[] = [];
      replyWindow.sleepMs
        .mockReturnValueOnce(30_000)
        .mockReturnValueOnce(30_000)
        .mockReturnValueOnce(30_000)
        .mockReturnValueOnce(30_000)
        .mockReturnValueOnce(30_000)
        .mockReturnValueOnce(25_000);
      threadReplies.pendingReply.mockImplementation(() => {
        lookupTimes.push(Date.now() - start);
        return Promise.resolve(NONE);
      });

      const result = await runWait(service, {
        ...OPTIONS,
        threadRepliesOnly: true,
        intervalMs: 30_000,
        timeoutMs: 180_000,
      });

      expect(result).toEqual({ found: false, timedOut: true });
      expect(Math.max(...lookupTimes)).toBe(175_000);
    });

    it('times out after polling for replies only', async () => {
      threadReplies.pendingReply.mockResolvedValue(NONE);

      const result = await runWait(service, {
        ...OPTIONS,
        threadRepliesOnly: true,
        timeoutMs: 180_000,
      });

      expect(result).toEqual({ found: false, timedOut: true });
      expect(processRunner.run).not.toHaveBeenCalled();
      expect(threadReplies.pendingReply.mock.calls.length).toBeGreaterThan(1);
    });
  });

  describe('when the thread-reply lookup fails', () => {
    it('flags the timeout when the last lookup failed', async () => {
      mockGh(processRunner, EMPTY);
      threadReplies.pendingReply
        .mockResolvedValueOnce(NONE)
        .mockResolvedValue(FAILED);

      const result = await runWait(service, {
        ...OPTIONS,
        intervalMs: 30_000,
        timeoutMs: 120_000,
      });

      expect(result).toEqual({
        found: false,
        timedOut: true,
        threadReplyCheckFailed: true,
      });
    });

    it('does not flag the timeout when a later lookup succeeded', async () => {
      mockGh(processRunner, EMPTY);
      threadReplies.pendingReply
        .mockResolvedValueOnce(FAILED)
        .mockResolvedValue(NONE);

      const result = await runWait(service, {
        ...OPTIONS,
        intervalMs: 30_000,
        timeoutMs: 120_000,
      });

      expect(result).toEqual({ found: false, timedOut: true });
    });

    it('flags a timeout when no lookup ever ran', async () => {
      processRunner.run.mockImplementation(() => {
        vi.setSystemTime(Date.now() + 120_000);
        return Promise.resolve(EMPTY);
      });

      const result = await runWait(service, { ...OPTIONS, timeoutMs: 60_000 });

      expect(result).toEqual({
        found: false,
        timedOut: true,
        threadReplyCheckFailed: true,
      });
      expect(threadReplies.pendingReply).not.toHaveBeenCalled();
    });

    it('does not flag the timeout when a trigger disabled the check', async () => {
      mockGh(processRunner, EMPTY);
      threadReplies.pendingReply.mockResolvedValue(FAILED);

      const result = await runWait(service, {
        ...OPTIONS,
        timeoutMs: 60_000,
        triggerAfterEpochSeconds: Math.floor(Date.now() / 1000) + 3600,
      });

      expect(result).toEqual({ found: false, timedOut: true });
    });

    it('flags a replies-only timeout where every lookup failed', async () => {
      threadReplies.pendingReply.mockResolvedValue(FAILED);

      const result = await runWait(service, {
        ...OPTIONS,
        threadRepliesOnly: true,
        timeoutMs: 180_000,
      });

      expect(result).toEqual({
        found: false,
        timedOut: true,
        threadReplyCheckFailed: true,
      });
      expect(threadReplies.pendingReply.mock.calls.length).toBeGreaterThan(1);
    });
  });
});
