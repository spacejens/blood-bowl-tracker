import { UserDisplayNameService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import { mockDatabaseTimeout } from '../../database-timeout-mock.test-helpers';
import { NominatorNamesService } from './nominator-names.service';

describe('NominatorNamesService', () => {
  let service: NominatorNamesService;
  let displayNames: MockProxy<UserDisplayNameService>;
  let timeout: MockProxy<DatabaseTimeoutService>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    displayNames = mock<UserDisplayNameService>();
    timeout = mockDatabaseTimeout();
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominatorNamesService,
        { provide: UserDisplayNameService, useValue: displayNames },
        { provide: DatabaseTimeoutService, useValue: timeout },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(NominatorNamesService);
  });

  it('looks each distinct user up once', async () => {
    displayNames.displayName.mockImplementation((id) =>
      Promise.resolve(`name of ${id}`),
    );

    await expect(
      service.resolve(['111', '222', '111'], 'guild-1', 900),
    ).resolves.toEqual(
      new Map([
        ['111', 'name of 111'],
        ['222', 'name of 222'],
      ]),
    );
    expect(displayNames.displayName.mock.calls).toEqual([
      ['111', 'guild-1'],
      ['222', 'guild-1'],
    ]);
  });

  it('leaves out and logs a user whose lookup fails', async () => {
    const error = new Error('refused');
    displayNames.displayName.mockRejectedValueOnce(error);
    displayNames.displayName.mockResolvedValueOnce('Second');

    await expect(service.resolve(['111', '222'], null, 900)).resolves.toEqual(
      new Map([['222', 'Second']]),
    );
    expect(errorLog.logWarn).toHaveBeenCalledWith(
      expect.any(Logger),
      'Failed to look up the display name of Discord user 111',
      error,
    );
  });

  it('leaves out and logs a user whose lookup is too slow', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(vi.fn());
    displayNames.displayName.mockResolvedValue('Late');
    timeout.run.mockImplementation((_work, fallback) =>
      Promise.resolve(fallback),
    );

    await expect(service.resolve(['111'], null, 900)).resolves.toEqual(
      new Map(),
    );
    expect(timeout.run).toHaveBeenCalledWith(expect.any(Promise), null, 900);
    expect(warn).toHaveBeenCalledWith(
      'Timed out looking up the display name of Discord user 111',
    );
    warn.mockRestore();
  });

  it.each([0, -500])(
    'looks nobody up and logs each user when %s ms are left',
    async (timeoutMs) => {
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(vi.fn());

      await expect(
        service.resolve(['111', '222', '111'], null, timeoutMs),
      ).resolves.toEqual(new Map());
      expect(displayNames.displayName).not.toHaveBeenCalled();
      expect(warn.mock.calls).toEqual([
        ['No time left to look up the display name of Discord user 111'],
        ['No time left to look up the display name of Discord user 222'],
      ]);
      warn.mockRestore();
    },
  );
});
