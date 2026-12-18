import { ApiUnreachableError } from '@blood-bowl-tracker/api-contract';
import { UpsertRecorderService } from '@blood-bowl-tracker/import-shared';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { ApiUnreachableAbortService } from './api-unreachable-abort.service';

describe('ApiUnreachableAbortService', () => {
  let service: ApiUnreachableAbortService;
  let recorder: MockProxy<UpsertRecorderService>;
  let errorLog: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    recorder = mock<UpsertRecorderService>();
    errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        ApiUnreachableAbortService,
        { provide: UpsertRecorderService, useValue: recorder },
      ],
    }).compile();
    service = moduleRef.get(ApiUnreachableAbortService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('prints why the run stopped and returns exit code 3 for an unreachable API', () => {
    const thrown = new Error('wrapper');
    recorder.findApiUnreachable.mockReturnValue(
      new ApiUnreachableError({
        consecutiveFailures: 3,
        cause: new TypeError('fetch failed'),
      }),
    );

    expect(service.onAbort(thrown)).toBe(3);
    expect(recorder.findApiUnreachable).toHaveBeenCalledWith(thrown);
    expect(errorLog).toHaveBeenCalledTimes(1);
    expect(errorLog).toHaveBeenCalledWith(
      'Import stopped early: the API could not be reached after 3 consecutive requests that had used all their retries. Records sent before that were imported; re-running the import is expected to import the rest.',
    );
  });

  it('leaves any other failure alone', () => {
    recorder.findApiUnreachable.mockReturnValue(undefined);

    expect(service.onAbort(new Error('boom'))).toBeUndefined();
    expect(errorLog).not.toHaveBeenCalled();
  });
});
