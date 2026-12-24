import {
  TpBlockedError,
  TpRateLimitedError,
} from '@blood-bowl-tracker/scrape-tp';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TpBlockedAbortService } from './tp-blocked-abort.service';

const RETRY_AT = new Date('2026-09-29T12:05:00.000Z');

describe('TpBlockedAbortService', () => {
  let service: TpBlockedAbortService;
  let errorLog: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [TpBlockedAbortService],
    }).compile();
    service = moduleRef.get(TpBlockedAbortService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    [403, new TpBlockedError(RETRY_AT)],
    [429, new TpRateLimitedError(RETRY_AT)],
  ])(
    'says when TP may next be tried and returns exit code 1 for HTTP %i',
    (status, error) => {
      expect(service.onAbort(error)).toBe(1);
      expect(errorLog).toHaveBeenCalledTimes(1);
      expect(errorLog).toHaveBeenCalledWith(
        `download-tp stopped: TP is refusing requests (HTTP ${status}). Files already written are kept; TP may next be tried after 2026-09-29T12:05:00.000Z.`,
      );
    },
  );

  it('leaves any other failure alone', () => {
    expect(service.onAbort(new Error('disk full'))).toBeUndefined();
    expect(errorLog).not.toHaveBeenCalled();
  });
});
