import { ProcessRunnerService } from '@blood-bowl-tracker/dev-workflow-shared';
import { Injectable } from '@nestjs/common';

import {
  ReviewThreadNode,
  reviewThreadPagesSchema,
} from './wait-for-pr-review-schemas';
import {
  ThreadReplyComment,
  WaitForPrReviewOptions,
} from './wait-for-pr-review-types';

/** The fields of one wait that decide which thread reply qualifies. */
export type ThreadReplyQuery = Pick<
  WaitForPrReviewOptions,
  'prNumber' | 'sinceEpochSeconds' | 'excludeThreadReplyId'
>;

/**
 * Every review thread on the PR, 100 per page (`gh --paginate` feeds
 * `$endCursor`), each with its total comment count and only its last
 * comment: `comments(last: 1)` reaches the true last comment however long
 * the thread is, so nothing can be truncated.
 */
const REVIEW_THREADS_QUERY =
  'query($owner: String!, $repo: String!, $pr: Int!, $endCursor: String) ' +
  '{ repository(owner: $owner, name: $repo) { pullRequest(number: $pr) ' +
  '{ reviewThreads(first: 100, after: $endCursor) ' +
  '{ pageInfo { hasNextPage endCursor } nodes { isResolved path ' +
  'comments(last: 1) { totalCount nodes { id body createdAt url ' +
  'pullRequestReview { state } } } } } } } }';

/**
 * The outcome of one reply lookup. `failed` (spawn failure, non-zero exit,
 * unparseable or unexpected output) is told apart from `none` so the caller
 * can report that replies were never inspected.
 */
export type PendingReplyResult =
  | { readonly status: 'reply'; readonly reply: ThreadReplyComment }
  | { readonly status: 'none' }
  | { readonly status: 'failed' };

/** The tag every comment Claude posts starts with (see `handle-pr-reviews`). */
const CLAUDE_COMMENT_TAG = '**Comment by Claude**';

/**
 * Finds a reply inside an existing review thread that still waits for an
 * answer, such as CodeRabbit answering one of Claude's replies minutes
 * later. That reply is a plain thread comment, not a review, so the review
 * checks in `WaitForPrReviewService` never see it.
 *
 * A thread qualifies when it is unresolved, its last comment is a reply
 * (the thread has more than one comment: an opener arrives together with
 * its own review, which the review checks already find), that comment is
 * not Claude's, does not belong to a `PENDING` review, was created at or
 * after the wait's watermark, and is not the excluded id. This is the rule
 * `handle-pr-reviews` Phase 1 uses to call a thread unhandled, plus the
 * watermark and exclusion.
 *
 * Bot-agnostic: any author qualifies. Claude's own comments are told apart
 * by their tag, not by login, because Claude posts through the developer's
 * own account.
 */
@Injectable()
export class ThreadReplyService {
  constructor(private readonly processRunner: ProcessRunnerService) {}

  /**
   * The earliest qualifying reply by `createdAt` (`reply`), `none` when
   * there is no such reply, or `failed` when the lookup failed in any way
   * (spawn failure, non-zero exit, unparseable or unexpected output). A
   * failure is a reason to retry on the next poll, never to abort the wait.
   */
  async pendingReply(
    query: ThreadReplyQuery,
    timeoutMs: number,
  ): Promise<PendingReplyResult> {
    const threads = await this.fetchThreads(query.prNumber, timeoutMs);
    if (threads === undefined) {
      return { status: 'failed' };
    }
    const replies = threads
      .map((thread) => this.pendingReplyOf(thread, query))
      .filter((reply): reply is ThreadReplyComment => reply !== undefined)
      .sort((a, b) => Date.parse(a.submittedAt) - Date.parse(b.submittedAt));
    return replies.length === 0
      ? { status: 'none' }
      : { status: 'reply', reply: replies[0] };
  }

  private async fetchThreads(
    prNumber: string,
    timeoutMs: number,
  ): Promise<ReviewThreadNode[] | undefined> {
    let stdout: string;
    let exitCode: number;
    try {
      ({ stdout, exitCode } = await this.processRunner.run(
        'gh',
        [
          'api',
          'graphql',
          '--paginate',
          '--slurp',
          '-f',
          `query=${REVIEW_THREADS_QUERY}`,
          '-F',
          'owner={owner}',
          '-F',
          'repo={repo}',
          '-F',
          `pr=${prNumber}`,
        ],
        timeoutMs,
      ));
    } catch {
      return undefined;
    }
    if (exitCode !== 0) {
      return undefined;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(stdout);
    } catch {
      return undefined;
    }
    const pages = reviewThreadPagesSchema.safeParse(parsed);
    return pages.success
      ? pages.data.flatMap(
          (page) => page.data.repository.pullRequest.reviewThreads.nodes,
        )
      : undefined;
  }

  private pendingReplyOf(
    thread: ReviewThreadNode,
    query: ThreadReplyQuery,
  ): ThreadReplyComment | undefined {
    const last = thread.comments.nodes.at(0);
    if (
      thread.isResolved ||
      thread.comments.totalCount < 2 ||
      last === undefined
    ) {
      return undefined;
    }
    const createdEpochSeconds = Math.floor(Date.parse(last.createdAt) / 1000);
    if (
      last.body.startsWith(CLAUDE_COMMENT_TAG) ||
      last.pullRequestReview?.state === 'PENDING' ||
      Number.isNaN(createdEpochSeconds) ||
      createdEpochSeconds < query.sinceEpochSeconds ||
      last.id === query.excludeThreadReplyId
    ) {
      return undefined;
    }
    return {
      id: last.id,
      body: last.body,
      submittedAt: last.createdAt,
      url: last.url,
      path: thread.path,
    };
  }
}
