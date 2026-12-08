import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ReplyWindowService } from './reply-window.service';
import { OPTIONS } from './wait-for-pr-review.test-helpers';

describe('ReplyWindowService', () => {
  let service: ReplyWindowService;

  beforeEach(async () => {
    vi.useFakeTimers();
    const moduleRef = await Test.createTestingModule({
      providers: [ReplyWindowService],
    }).compile();
    service = moduleRef.get(ReplyWindowService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function sleep(
    repliesOnly: boolean,
    remainingMs: number,
    intervalMs: number,
  ): number {
    return service.sleepMs(
      { ...OPTIONS, threadRepliesOnly: repliesOnly },
      Date.now() + remainingMs,
      intervalMs,
    );
  }

  it('sleeps one interval while plenty of window remains', () => {
    expect(sleep(true, 100_000, 30_000)).toBe(30_000);
  });

  it('clamps a replies-only sleep so the last lookup runs just before the deadline', () => {
    expect(sleep(true, 30_000, 30_000)).toBe(25_000);
    expect(sleep(true, 10_000, 30_000)).toBe(5000);
  });

  it('sleeps only until the deadline once the last lookup is within the margin', () => {
    expect(sleep(true, 5000, 30_000)).toBe(5000);
    expect(sleep(true, 1000, 30_000)).toBe(1000);
  });

  it('never clamps a wait that also polls reviews', () => {
    expect(sleep(false, 30_000, 30_000)).toBe(30_000);
  });
});
