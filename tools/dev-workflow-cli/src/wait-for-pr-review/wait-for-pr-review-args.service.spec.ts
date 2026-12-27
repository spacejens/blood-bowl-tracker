import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { WaitForPrReviewArgsService } from './wait-for-pr-review-args.service';

/** argv as node builds it: [node, script, subcommand, ...arguments]. */
function argv(...args: string[]): string[] {
  return ['node', 'dist/main.js', 'wait-for-pr-review', ...args];
}

const POSITIONAL = ['392', 'spacejens', '1760000000'];

describe('WaitForPrReviewArgsService', () => {
  let service: WaitForPrReviewArgsService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [WaitForPrReviewArgsService],
    }).compile();
    service = moduleRef.get(WaitForPrReviewArgsService);
  });

  it('reads the three positional arguments', () => {
    expect(service.parse(argv(...POSITIONAL))).toEqual({
      prNumber: '392',
      developerLogin: 'spacejens',
      sinceEpochSeconds: 1_760_000_000,
    });
  });

  it('reads every optional flag', () => {
    const result = service.parse(
      argv(
        ...POSITIONAL,
        '--timeout-ms=900000',
        '--interval-ms=30000',
        '--exclude-review-id=PRR_review1',
        '--exclude-comment-id=IC_comment1',
        '--exclude-comment-update-failure-id=IC_update1',
        '--trigger-after=1760003600',
        '--trigger-merge-main',
      ),
    );

    expect(result).toEqual({
      prNumber: '392',
      developerLogin: 'spacejens',
      sinceEpochSeconds: 1_760_000_000,
      timeoutMs: 900_000,
      intervalMs: 30_000,
      excludeReviewId: 'PRR_review1',
      excludeCommentId: 'IC_comment1',
      excludeCommentUpdateFailureId: 'IC_update1',
      triggerAfterEpochSeconds: 1_760_003_600,
      triggerMergeMain: true,
    });
  });

  it('omits the id and trigger fields entirely when their flags are absent', () => {
    const result = service.parse(argv(...POSITIONAL));

    expect(result).not.toHaveProperty('timeoutMs');
    expect(result).not.toHaveProperty('intervalMs');
    expect(result).not.toHaveProperty('excludeReviewId');
    expect(result).not.toHaveProperty('excludeCommentId');
    expect(result).not.toHaveProperty('excludeCommentUpdateFailureId');
    expect(result).not.toHaveProperty('triggerAfterEpochSeconds');
    expect(result).not.toHaveProperty('triggerMergeMain');
    expect(result).not.toHaveProperty('excludeThreadReplyId');
    expect(result).not.toHaveProperty('threadRepliesOnly');
  });

  it('keeps the two comment-id flags distinct', () => {
    // The flags share a prefix up to `--exclude-comment`, so a sloppy match
    // could let one populate the other's field and silently suppress
    // detection of the wrong comment kind.
    const result = service.parse(
      argv(...POSITIONAL, '--exclude-comment-update-failure-id=IC_update1'),
    );

    expect(result).toMatchObject({
      excludeCommentUpdateFailureId: 'IC_update1',
    });
    expect(result).not.toHaveProperty('excludeCommentId');
  });

  it('reads --trigger-merge-main alongside --trigger-after', () => {
    const result = service.parse(
      argv(...POSITIONAL, '--trigger-merge-main', '--trigger-after=1760003600'),
    );

    expect(result).toMatchObject({
      triggerAfterEpochSeconds: 1_760_003_600,
      triggerMergeMain: true,
    });
  });

  it('rejects --trigger-merge-main without --trigger-after', () => {
    // The flag only changes what happens at the trigger instant; with no
    // instant it would silently do nothing.
    expect(() =>
      service.parse(argv(...POSITIONAL, '--trigger-merge-main')),
    ).toThrow(/--trigger-merge-main requires --trigger-after/v);
  });

  it('reads --exclude-thread-reply-id and --thread-replies-only', () => {
    const result = service.parse(
      argv(
        ...POSITIONAL,
        '--exclude-thread-reply-id=PRRC_reply1',
        '--thread-replies-only',
        '--timeout-ms=180000',
      ),
    );

    expect(result).toEqual({
      prNumber: '392',
      developerLogin: 'spacejens',
      sinceEpochSeconds: 1_760_000_000,
      timeoutMs: 180_000,
      intervalMs: undefined,
      excludeThreadReplyId: 'PRRC_reply1',
      threadRepliesOnly: true,
    });
  });

  it('rejects --thread-replies-only together with --trigger-after', () => {
    // A reply-only wait never runs the review checks a trigger exists for,
    // and the full wait skips thread replies while a trigger is scheduled.
    expect(() =>
      service.parse(
        argv(
          ...POSITIONAL,
          '--thread-replies-only',
          '--trigger-after=1760003600',
        ),
      ),
    ).toThrow(/--thread-replies-only cannot be combined with --trigger-after/v);
  });

  it.each([
    ['--trigger-after=soon'],
    ['--trigger-after='],
    ['--trigger-after=0'],
    ['--trigger-after=1760003600.5'],
  ])('rejects a malformed %s', (flag) => {
    expect(() => service.parse(argv(...POSITIONAL, flag))).toThrow(
      /bad --trigger-after value/v,
    );
  });

  it('rejects with the full usage text', () => {
    expect(() => service.parse(argv())).toThrow(
      new Error(
        'Usage: node dist/main.js wait-for-pr-review <pr-number> ' +
          '<developer-login> <since-epoch-seconds> ' +
          '[--timeout-ms=1200000] [--interval-ms=30000] [--exclude-review-id=<id>] ' +
          '[--exclude-comment-id=<id>] [--exclude-comment-update-failure-id=<id>] ' +
          '[--exclude-thread-reply-id=<id>] [--thread-replies-only] ' +
          '[--trigger-after=<epoch-seconds>] [--trigger-merge-main]',
      ),
    );
  });

  it.each([['x392'], ['392x'], ['3 92']])(
    'rejects the non-numeric pr number %j',
    (prNumber) => {
      expect(() =>
        service.parse(argv(prNumber, 'spacejens', '1760000000')),
      ).toThrow(/Usage:/v);
    },
  );

  it('does not read a positional argument as a flag', () => {
    const result = service.parse(
      argv('392', '--exclude-review-id=PRR_x', '1760000000'),
    );

    expect(result).not.toHaveProperty('excludeReviewId');
  });

  it('accepts the minimum value of each integer flag', () => {
    expect(
      service.parse(
        argv(
          ...POSITIONAL,
          '--timeout-ms=0',
          '--interval-ms=1000',
          '--trigger-after=1',
        ),
      ),
    ).toMatchObject({
      timeoutMs: 0,
      intervalMs: 1000,
      triggerAfterEpochSeconds: 1,
    });
  });

  it('rejects an interval below the minimum', () => {
    expect(() => service.parse(argv(...POSITIONAL, '--interval-ms=1'))).toThrow(
      /bad --interval-ms value/v,
    );
  });

  it.each([
    [[]],
    [['0', 'spacejens', '1760000000']],
    [['abc', 'spacejens', '1760000000']],
    [['392', '', '1760000000']],
    [['392', 'spacejens', 'yesterday']],
    [['392', 'spacejens', '']],
  ])('rejects bad positional arguments %j', (args) => {
    expect(() => service.parse(argv(...args))).toThrow(/Usage:/v);
  });
});
