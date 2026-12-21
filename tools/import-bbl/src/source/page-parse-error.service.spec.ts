import { ApiUnreachableError } from '@blood-bowl-tracker/api-contract';
import {
  ImportResultService,
  UpsertRecorderService,
} from '@blood-bowl-tracker/import';
import { Test } from '@nestjs/testing';
import type { MockInstance } from 'vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { PageParseErrorService } from './page-parse-error.service';

describe('PageParseErrorService', () => {
  let service: PageParseErrorService;
  let recorder: MockProxy<UpsertRecorderService>;
  let errorSpy: MockInstance<ImportResultService['error']>;

  beforeEach(async () => {
    recorder = mock<UpsertRecorderService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        PageParseErrorService,
        // Pure and constructor-free (CLAUDE.md carve-out).
        ImportResultService,
        { provide: UpsertRecorderService, useValue: recorder },
      ],
    }).compile();
    service = moduleRef.get(PageParseErrorService);
    errorSpy = vi.spyOn(moduleRef.get(ImportResultService), 'error');
  });

  it('records the page params and the error message', () => {
    expect(
      service.build({ p: 'pt', t: '3' }, 'position', new Error('bad html')),
    ).toEqual({
      item: { page: { p: 'pt', t: '3' } },
      message: 'Failed to parse position page {"p":"pt","t":"3"}: bad html',
    });
  });

  it('rethrows an unreachable API instead of blaming the page', () => {
    const unreachable = new ApiUnreachableError({
      consecutiveFailures: 3,
      cause: new TypeError('fetch failed'),
    });
    recorder.rethrowIfApiUnreachable.mockImplementation(() => {
      throw unreachable;
    });

    expect(() => service.build({ p: 'pl' }, 'player', unreachable)).toThrow(
      unreachable,
    );
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('stringifies a non-Error throw', () => {
    expect(service.build({ p: 'tm' }, 'team', 'weird')).toEqual({
      item: { page: { p: 'tm' } },
      message: 'Failed to parse team page {"p":"tm"}: weird',
    });
  });
});
