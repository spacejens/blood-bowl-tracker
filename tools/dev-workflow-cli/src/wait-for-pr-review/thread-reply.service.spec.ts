import { ProcessRunnerService } from '@blood-bowl-tracker/dev-workflow-shared';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { ThreadReplyQuery } from './thread-reply.service';
import { ThreadReplyService } from './thread-reply.service';

/** The wait's watermark in every test: 2026-08-11T10:00:00Z. */
const QUERY: ThreadReplyQuery = {
  prNumber: '392',
  sinceEpochSeconds: 1_786_442_400,
};

interface CommentFixture {
  id: string;
  body: string;
  createdAt: string;
  url: string;
  pullRequestReview: { state: string } | null;
}

interface ThreadFixture {
  isResolved: boolean;
  path: string;
  comments: { totalCount: number; nodes: CommentFixture[] };
}

/** A thread's last comment: by default a CodeRabbit reply after the watermark. */
function lastComment(overrides: Partial<CommentFixture> = {}): CommentFixture {
  return {
    id: 'PRRC_reply1',
    body: 'The finding is still not addressed: the guard is missing.',
    createdAt: '2026-08-11T10:05:00Z',
    url: 'https://github.com/spacejens/blood-bowl-tracker/pull/392#discussion_r1',
    pullRequestReview: { state: 'COMMENTED' },
    ...overrides,
  };
}

/** An unresolved two-comment thread ending in `last`. */
function thread(
  overrides: Partial<ThreadFixture> & { last?: CommentFixture } = {},
): ThreadFixture {
  const { last = lastComment(), ...rest } = overrides;
  return {
    isResolved: false,
    path: 'src/a.ts',
    comments: { totalCount: 2, nodes: [last] },
    ...rest,
  };
}

function page(...threads: ThreadFixture[]) {
  return {
    data: {
      repository: {
        pullRequest: {
          reviewThreads: {
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: threads,
          },
        },
      },
    },
  };
}

/** What `gh api graphql --paginate --slurp` prints for the given pages. */
function slurped(...pages: ReturnType<typeof page>[]) {
  return { exitCode: 0, stdout: `${JSON.stringify(pages)}\n`, stderr: '' };
}

const REPLY = {
  id: 'PRRC_reply1',
  body: 'The finding is still not addressed: the guard is missing.',
  submittedAt: '2026-08-11T10:05:00Z',
  url: 'https://github.com/spacejens/blood-bowl-tracker/pull/392#discussion_r1',
  path: 'src/a.ts',
};

describe('ThreadReplyService', () => {
  let service: ThreadReplyService;
  let processRunner: MockProxy<ProcessRunnerService>;

  beforeEach(async () => {
    processRunner = mock<ProcessRunnerService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ThreadReplyService,
        { provide: ProcessRunnerService, useValue: processRunner },
      ],
    }).compile();
    service = moduleRef.get(ThreadReplyService);
  });

  it('reports an unresolved thread whose last comment is a reply from someone else', async () => {
    processRunner.run.mockResolvedValue(slurped(page(thread())));

    await expect(service.pendingReply(QUERY, 5_000)).resolves.toEqual({
      status: 'reply',
      reply: REPLY,
    });
  });

  it("reads every page of review threads with each thread's last comment", async () => {
    processRunner.run.mockResolvedValue(slurped(page()));

    await service.pendingReply(QUERY, 5_000);

    const [command, args, timeoutMs] = defined(processRunner.run.mock.calls[0]);
    expect(command).toBe('gh');
    expect(args.slice(0, 4)).toEqual([
      'api',
      'graphql',
      '--paginate',
      '--slurp',
    ]);
    const joined = args.join(' ');
    expect(joined).toContain('$endCursor: String');
    expect(joined).toContain('reviewThreads(first: 100, after: $endCursor)');
    expect(joined).toContain('pageInfo { hasNextPage endCursor }');
    expect(joined).toContain('comments(last: 1) { totalCount');
    expect(joined).toContain('pullRequestReview { state }');
    expect(args).toEqual(
      expect.arrayContaining(['owner={owner}', 'repo={repo}', 'pr=392']),
    );
    expect(timeoutMs).toBe(5_000);
  });

  it('ignores a resolved thread', async () => {
    processRunner.run.mockResolvedValue(
      slurped(page(thread({ isResolved: true }))),
    );

    await expect(service.pendingReply(QUERY, 5_000)).resolves.toEqual({
      status: 'none',
    });
  });

  it('ignores a thread whose only comment is its opener', async () => {
    processRunner.run.mockResolvedValue(
      slurped(
        page(thread({ comments: { totalCount: 1, nodes: [lastComment()] } })),
      ),
    );

    await expect(service.pendingReply(QUERY, 5_000)).resolves.toEqual({
      status: 'none',
    });
  });

  it("ignores a thread whose last comment is Claude's", async () => {
    const last = lastComment({
      body: '**Comment by Claude**\n\nFixed in abc123.',
    });
    processRunner.run.mockResolvedValue(slurped(page(thread({ last }))));

    await expect(service.pendingReply(QUERY, 5_000)).resolves.toEqual({
      status: 'none',
    });
  });

  it('ignores a last comment that belongs to a pending review', async () => {
    const last = lastComment({ pullRequestReview: { state: 'PENDING' } });
    processRunner.run.mockResolvedValue(slurped(page(thread({ last }))));

    await expect(service.pendingReply(QUERY, 5_000)).resolves.toEqual({
      status: 'none',
    });
  });

  it('reports a last comment that belongs to no review', async () => {
    const last = lastComment({ pullRequestReview: null });
    processRunner.run.mockResolvedValue(slurped(page(thread({ last }))));

    await expect(service.pendingReply(QUERY, 5_000)).resolves.toEqual({
      status: 'reply',
      reply: REPLY,
    });
  });

  it('ignores a reply created before the watermark', async () => {
    const last = lastComment({ createdAt: '2026-08-11T09:59:59Z' });
    processRunner.run.mockResolvedValue(slurped(page(thread({ last }))));

    await expect(service.pendingReply(QUERY, 5_000)).resolves.toEqual({
      status: 'none',
    });
  });

  it("reports a reply created in the watermark's own second", async () => {
    const last = lastComment({ createdAt: '2026-08-11T10:00:00Z' });
    processRunner.run.mockResolvedValue(slurped(page(thread({ last }))));

    await expect(service.pendingReply(QUERY, 5_000)).resolves.toMatchObject({
      status: 'reply',
      reply: { id: 'PRRC_reply1' },
    });
  });

  it('ignores a reply whose createdAt cannot be parsed', async () => {
    const last = lastComment({ createdAt: 'not a date' });
    processRunner.run.mockResolvedValue(slurped(page(thread({ last }))));

    await expect(service.pendingReply(QUERY, 5_000)).resolves.toEqual({
      status: 'none',
    });
  });

  it('ignores a thread that returned no comment node', async () => {
    processRunner.run.mockResolvedValue(
      slurped(page(thread({ comments: { totalCount: 2, nodes: [] } }))),
    );

    await expect(service.pendingReply(QUERY, 5_000)).resolves.toEqual({
      status: 'none',
    });
  });

  it('skips the excluded reply but still reports another one', async () => {
    const excluded = thread({
      last: lastComment({ createdAt: '2026-08-11T10:03:00Z' }),
    });
    const other = thread({
      last: lastComment({
        id: 'PRRC_reply2',
        createdAt: '2026-08-11T10:07:00Z',
      }),
    });
    processRunner.run.mockResolvedValue(slurped(page(excluded, other)));

    await expect(
      service.pendingReply(
        { ...QUERY, excludeThreadReplyId: 'PRRC_reply1' },
        5_000,
      ),
    ).resolves.toMatchObject({
      status: 'reply',
      reply: { id: 'PRRC_reply2' },
    });
  });

  it('finds a reply on a later page', async () => {
    processRunner.run.mockResolvedValue(
      slurped(page(thread({ isResolved: true })), page(thread())),
    );

    await expect(service.pendingReply(QUERY, 5_000)).resolves.toEqual({
      status: 'reply',
      reply: REPLY,
    });
  });

  it('reports the earliest pending reply first', async () => {
    const later = thread({
      last: lastComment({
        id: 'PRRC_later',
        createdAt: '2026-08-11T10:07:00Z',
      }),
    });
    const earlier = thread({
      last: lastComment({
        id: 'PRRC_earlier',
        createdAt: '2026-08-11T10:03:00Z',
      }),
    });
    processRunner.run.mockResolvedValue(slurped(page(later), page(earlier)));

    await expect(service.pendingReply(QUERY, 5_000)).resolves.toMatchObject({
      status: 'reply',
      reply: { id: 'PRRC_earlier' },
    });
  });

  it.each([
    ['a non-zero exit', { exitCode: 1, stdout: '[]', stderr: 'HTTP 502' }],
    ['empty output', { exitCode: 0, stdout: '', stderr: '' }],
    ['unparseable output', { exitCode: 0, stdout: 'not json', stderr: '' }],
    [
      'an unexpected shape',
      { exitCode: 0, stdout: '[{"data":null}]', stderr: '' },
    ],
  ])('reports a failed lookup for %s', async (_label, result) => {
    processRunner.run.mockResolvedValue(result);

    await expect(service.pendingReply(QUERY, 5_000)).resolves.toEqual({
      status: 'failed',
    });
  });

  it('reports a failed lookup when gh cannot be spawned', async () => {
    processRunner.run.mockRejectedValue(new Error('spawn gh ENOENT'));

    await expect(service.pendingReply(QUERY, 5_000)).resolves.toEqual({
      status: 'failed',
    });
  });
});
