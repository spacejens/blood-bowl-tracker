import { ErrorLogService } from '@blood-bowl-tracker/logging';
import {
  Global,
  Injectable,
  Logger,
  Module,
  OnModuleDestroy,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { NominationAnnouncementsService } from './nominations/nomination-announcements.service';
import { SeasonLeaderNominationsService } from './nominations/season-leader-nominations.service';
import {
  SHUTDOWN_FEED_SETTLE_TIMEOUT_MS,
  ShutdownDrainService,
} from './shutdown-drain.service';
import { TpFeedListenerService } from './tp-feed/tp-feed-listener.service';
import { TpImportShutdownService } from './tp-import/tp-import-shutdown.service';

/** The order the stand-ins below were destroyed in; reset per test. */
const destroyed: string[] = [];

@Injectable()
class LockStandIn implements OnModuleDestroy {
  onModuleDestroy(): void {
    destroyed.push('leader lock');
  }
}

/** Stands in for `AdvisoryLockModule`: a module `AppModule` imports. */
@Module({ providers: [LockStandIn] })
class LockStandInModule {}

@Injectable()
class ClientStandIn implements OnModuleDestroy {
  onModuleDestroy(): void {
    destroyed.push('discord client');
  }
}

/** Stands in for `DiscordClientModule`: a `@Global()` module. */
@Global()
@Module({ providers: [ClientStandIn], exports: [ClientStandIn] })
class ClientStandInModule {}

describe('ShutdownDrainService', () => {
  let service: ShutdownDrainService;
  let tpImportShutdown: MockProxy<TpImportShutdownService>;
  let feedListener: MockProxy<TpFeedListenerService>;
  let announcements: MockProxy<NominationAnnouncementsService>;
  let leaders: MockProxy<SeasonLeaderNominationsService>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    destroyed.length = 0;
    tpImportShutdown = mock<TpImportShutdownService>();
    tpImportShutdown.drain.mockImplementation(() => {
      destroyed.push('drain');
      return Promise.resolve();
    });
    feedListener = mock<TpFeedListenerService>();
    feedListener.settle.mockImplementation(() => {
      destroyed.push('feed settled');
      return Promise.resolve();
    });
    announcements = mock<NominationAnnouncementsService>();
    announcements.stopClaiming.mockImplementation(() => {
      destroyed.push('stop claiming');
    });
    announcements.settle.mockResolvedValue(undefined);
    leaders = mock<SeasonLeaderNominationsService>();
    leaders.stopNominating.mockImplementation(() => {
      destroyed.push('stop nominating');
    });
    leaders.settle.mockResolvedValue(undefined);
    errorLog = mock<ErrorLogService>();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        ShutdownDrainService,
        { provide: TpImportShutdownService, useValue: tpImportShutdown },
        { provide: TpFeedListenerService, useValue: feedListener },
        {
          provide: NominationAnnouncementsService,
          useValue: announcements,
        },
        { provide: SeasonLeaderNominationsService, useValue: leaders },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(ShutdownDrainService);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('drains running TP imports when the module is destroyed, waiting for the drain', async () => {
    const {
      promise: drained,
      resolve: finishDrain,
    }: PromiseWithResolvers<void> = Promise.withResolvers();
    tpImportShutdown.drain.mockReturnValue(drained);
    let done = false;
    const destroying = service.onModuleDestroy().then(() => {
      done = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(done).toBe(false);
    finishDrain();
    await destroying;

    expect(tpImportShutdown.drain).toHaveBeenCalledTimes(1);
    expect(done).toBe(true);
  });

  it('drains before an imported module and a global module are destroyed', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [LockStandInModule, ClientStandInModule],
      providers: [
        ShutdownDrainService,
        { provide: TpImportShutdownService, useValue: tpImportShutdown },
        { provide: TpFeedListenerService, useValue: feedListener },
        {
          provide: NominationAnnouncementsService,
          useValue: announcements,
        },
        { provide: SeasonLeaderNominationsService, useValue: leaders },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    await moduleRef.init();

    await moduleRef.close();

    expect(destroyed).toEqual([
      'stop claiming',
      'stop nominating',
      'drain',
      'feed settled',
      'leader lock',
      'discord client',
    ]);
  });

  it('waits for the TP feed handlers only after the drain has finished', async () => {
    const {
      promise: drained,
      resolve: finishDrain,
    }: PromiseWithResolvers<void> = Promise.withResolvers();
    tpImportShutdown.drain.mockReturnValue(drained);

    const destroying = service.onModuleDestroy();
    await new Promise((resolve) => setImmediate(resolve));
    expect(feedListener.settle).not.toHaveBeenCalled();
    finishDrain();
    await destroying;

    expect(feedListener.settle).toHaveBeenCalledTimes(1);
  });

  it('waits for the TP feed handlers to settle', async () => {
    const {
      promise: feedSettled,
      resolve: finishSettle,
    }: PromiseWithResolvers<void> = Promise.withResolvers();
    feedListener.settle.mockReturnValue(feedSettled);
    let done = false;

    const destroying = service.onModuleDestroy().then(() => {
      done = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(done).toBe(false);
    finishSettle();
    await destroying;

    expect(done).toBe(true);
    expect(Logger.prototype.warn).not.toHaveBeenCalled();
  });

  it('stops waiting for the TP feed handlers at the bound, with a warning', async () => {
    vi.useFakeTimers();
    feedListener.settle.mockReturnValue(new Promise<void>(() => undefined));
    let done = false;

    const destroying = service.onModuleDestroy().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(SHUTDOWN_FEED_SETTLE_TIMEOUT_MS - 1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await destroying;

    expect(done).toBe(true);
    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      `Posting the TP feed's last lines did not finish within ${SHUTDOWN_FEED_SETTLE_TIMEOUT_MS} ms`,
    );
  });

  it('leaves no timer behind once the TP feed handlers have settled', async () => {
    vi.useFakeTimers();

    await service.onModuleDestroy();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('never rejects when waiting for the TP feed handlers fails', async () => {
    const error = new Error('boom');
    feedListener.settle.mockRejectedValue(error);

    await expect(service.onModuleDestroy()).resolves.toBeUndefined();
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      "Failed to wait for the TP feed's last lines",
      error,
    );
  });

  it('waits for the announcements in flight', async () => {
    const sending: PromiseWithResolvers<void> = Promise.withResolvers();
    announcements.settle.mockReturnValue(sending.promise);
    let done = false;

    const destroying = service.onModuleDestroy().then(() => {
      done = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(done).toBe(false);
    sending.resolve();
    await destroying;

    expect(done).toBe(true);
    expect(Logger.prototype.warn).not.toHaveBeenCalled();
  });

  it('waits for the feed and the announcements within one shared bound', async () => {
    vi.useFakeTimers();
    feedListener.settle.mockReturnValue(new Promise<void>(() => undefined));
    announcements.settle.mockReturnValue(new Promise<void>(() => undefined));
    let done = false;

    const destroying = service.onModuleDestroy().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(SHUTDOWN_FEED_SETTLE_TIMEOUT_MS);
    await destroying;

    expect(done).toBe(true);
    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      `Sending the nomination announcements did not finish within ${SHUTDOWN_FEED_SETTLE_TIMEOUT_MS} ms`,
    );
  });

  it('never rejects when waiting for the announcements fails', async () => {
    const error = new Error('boom');
    announcements.settle.mockRejectedValue(error);

    await expect(service.onModuleDestroy()).resolves.toBeUndefined();
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to wait for the nomination announcements',
      error,
    );
  });

  it('waits for the season leader posts in flight, only after the drain', async () => {
    const drained: PromiseWithResolvers<void> = Promise.withResolvers();
    const posting: PromiseWithResolvers<void> = Promise.withResolvers();
    tpImportShutdown.drain.mockReturnValue(drained.promise);
    leaders.settle.mockReturnValue(posting.promise);
    let done = false;

    const destroying = service.onModuleDestroy().then(() => {
      done = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(leaders.settle).not.toHaveBeenCalled();
    drained.resolve();
    await new Promise((resolve) => setImmediate(resolve));
    expect(done).toBe(false);
    posting.resolve();
    await destroying;

    expect(done).toBe(true);
    expect(Logger.prototype.warn).not.toHaveBeenCalled();
  });

  it('stops waiting for the season leader posts at the bound', async () => {
    vi.useFakeTimers();
    leaders.settle.mockReturnValue(new Promise<void>(() => undefined));

    const destroying = service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(SHUTDOWN_FEED_SETTLE_TIMEOUT_MS);
    await destroying;

    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      `Posting the season leader nominations did not finish within ${SHUTDOWN_FEED_SETTLE_TIMEOUT_MS} ms`,
    );
  });

  it('never rejects when waiting for the season leader posts fails', async () => {
    const error = new Error('boom');
    leaders.settle.mockRejectedValue(error);

    await expect(service.onModuleDestroy()).resolves.toBeUndefined();
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to wait for the season leader nominations',
      error,
    );
  });

  it('bounds the wait for the TP feed handlers at five seconds', () => {
    expect(SHUTDOWN_FEED_SETTLE_TIMEOUT_MS).toBe(5_000);
  });
});
