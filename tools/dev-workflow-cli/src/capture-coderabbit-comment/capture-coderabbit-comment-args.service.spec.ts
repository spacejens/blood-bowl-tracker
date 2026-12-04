import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  CAPTURE_CODERABBIT_COMMENT_USAGE,
  CaptureCoderabbitCommentArgsService,
} from './capture-coderabbit-comment-args.service';

const PREFIX = ['node', 'main.js', 'capture-coderabbit-comment'];

describe('CaptureCoderabbitCommentArgsService', () => {
  let service: CaptureCoderabbitCommentArgsService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [CaptureCoderabbitCommentArgsService],
    }).compile();
    service = moduleRef.get(CaptureCoderabbitCommentArgsService);
  });

  it('parses a bare PR number', () => {
    expect(service.parse([...PREFIX, '1350'])).toStrictEqual({
      prNumber: '1350',
    });
  });

  it('parses both optional flags', () => {
    expect(
      service.parse([
        ...PREFIX,
        '1350',
        '--timeout-ms=600000',
        '--interval-ms=5000',
      ]),
    ).toStrictEqual({
      prNumber: '1350',
      timeoutMs: 600_000,
      intervalMs: 5000,
    });
  });

  it.each([
    ['--timeout-ms=600000', { timeoutMs: 600_000 }],
    ['--interval-ms=5000', { intervalMs: 5000 }],
    ['--settle-ms=45000', { settleMs: 45_000 }],
  ])('parses the lone flag %s', (arg, expected) => {
    expect(service.parse([...PREFIX, '1350', arg])).toStrictEqual({
      prNumber: '1350',
      ...expected,
    });
  });

  it('takes the last value of a repeated flag', () => {
    expect(
      service.parse([
        ...PREFIX,
        '1350',
        '--timeout-ms=1000',
        '--timeout-ms=2000',
      ]),
    ).toStrictEqual({ prNumber: '1350', timeoutMs: 2000 });
  });

  it.each([[[]], [['abc']], [['0']], [['-3']], [['12abc']], [['abc12']]])(
    'rejects a missing or malformed PR number %j',
    (rest) => {
      expect(() => service.parse([...PREFIX, ...rest])).toThrow(
        CAPTURE_CODERABBIT_COMMENT_USAGE,
      );
    },
  );

  it.each([
    '--timeout-ms=0',
    '--timeout-ms=',
    '--interval-ms=abc',
    '--settle-ms=0',
    '--settle-ms=x',
    '--nope=1',
    'extra',
    '--timeout-ms=12abc',
    'x--timeout-ms=5',
  ])('rejects the argument %s', (arg) => {
    expect(() => service.parse([...PREFIX, '1350', arg])).toThrow(
      CAPTURE_CODERABBIT_COMMENT_USAGE,
    );
  });

  it('prints the full usage line, naming the command and every flag', () => {
    expect(CAPTURE_CODERABBIT_COMMENT_USAGE).toBe(
      'Usage: node dist/main.js capture-coderabbit-comment <pr-number> ' +
        '[--timeout-ms=1800000] [--interval-ms=10000] [--settle-ms=30000]',
    );
    expect(() => service.parse(PREFIX)).toThrow(
      new Error(CAPTURE_CODERABBIT_COMMENT_USAGE),
    );
  });

  it('accepts an interval of exactly one second', () => {
    expect(
      service.parse([...PREFIX, '1350', '--interval-ms=1000']),
    ).toStrictEqual({ prNumber: '1350', intervalMs: 1000 });
  });

  it('rejects an interval below one second', () => {
    expect(() =>
      service.parse([...PREFIX, '1350', '--interval-ms=999']),
    ).toThrow('--interval-ms must be at least 1000');
  });
});
