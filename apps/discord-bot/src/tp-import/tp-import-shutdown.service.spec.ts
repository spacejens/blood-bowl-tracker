import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { SHUTDOWN_FEED_SETTLE_TIMEOUT_MS } from '../shutdown-drain.service';
import {
  TP_IMPORT_INTERRUPT_TIMEOUT_MS,
  TP_IMPORT_NOTICE_TIMEOUT_MS,
  TP_IMPORT_SHUTDOWN_WAIT_MS,
  TpImportShutdownService,
} from './tp-import-shutdown.service';
import { TpImportShutdownNoticeService } from './tp-import-shutdown-notice.service';

/**
 * A running import whose interruption report resolves at once, saying it
 * interrupted the import, unless given one.
 */
function running(
  description: string,
  onInterrupted: () => Promise<boolean> = () => Promise.resolve(true),
) {
  return { description, onInterrupted: vi.fn(onInterrupted) };
}

/** Whether a promise has settled, readable synchronously. */
function track(promise: Promise<unknown>): { settled: boolean } {
  const state = { settled: false };
  void promise.then(() => {
    state.settled = true;
  });
  return state;
}

describe('TpImportShutdownService', () => {
  let service: TpImportShutdownService;
  let notice: MockProxy<TpImportShutdownNoticeService>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    notice = mock<TpImportShutdownNoticeService>();
    notice.announceWaiting.mockResolvedValue(undefined);
    notice.announceInterrupted.mockResolvedValue(undefined);
    errorLog = mock<ErrorLogService>();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpImportShutdownService,
        { provide: TpImportShutdownNoticeService, useValue: notice },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(TpImportShutdownService);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('returns at once, announcing nothing, when no import is running', async () => {
    await service.drain();

    expect(notice.announceWaiting).not.toHaveBeenCalled();
    expect(notice.announceInterrupted).not.toHaveBeenCalled();
  });

  it('accepts registrations before shutdown and refuses them once it has begun', async () => {
    const registration = service.register(running('a'));
    expect(registration).toBeDefined();
    registration?.release();

    await service.drain();

    expect(service.register(running('b'))).toBeUndefined();
  });

  it('announces the running imports and the maximum wait', async () => {
    const a = service.register(running('a'));
    const b = service.register(running('b'));

    const draining = service.drain();
    await vi.advanceTimersByTimeAsync(0);

    expect(notice.announceWaiting).toHaveBeenCalledWith({
      descriptions: ['a', 'b'],
      maxWaitMs: TP_IMPORT_SHUTDOWN_WAIT_MS,
    });
    a?.release();
    b?.release();
    await draining;
  });

  it('returns as soon as the last running import is released, interrupting nothing', async () => {
    const entry = running('a');
    const registration = service.register(entry);

    const draining = track(service.drain());
    await vi.advanceTimersByTimeAsync(1000);
    expect(draining.settled).toBe(false);
    registration?.release();
    await vi.advanceTimersByTimeAsync(0);

    expect(draining.settled).toBe(true);
    expect(entry.onInterrupted).not.toHaveBeenCalled();
    expect(notice.announceInterrupted).not.toHaveBeenCalled();
  });

  it('does not wait when the imports finished while the wait was being announced', async () => {
    const registration = service.register(running('a'));
    notice.announceWaiting.mockImplementation(() => {
      registration?.release();
      return Promise.resolve();
    });

    const draining = track(service.drain());
    await vi.advanceTimersByTimeAsync(0);

    expect(draining.settled).toBe(true);
  });

  it('waits the whole limit and not a moment less', async () => {
    service.register(running('a'));

    const draining = track(service.drain());
    await vi.advanceTimersByTimeAsync(TP_IMPORT_SHUTDOWN_WAIT_MS - 1);
    expect(draining.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(draining.settled).toBe(true);
  });

  it('interrupts only the imports still running when the wait runs out, then announces them', async () => {
    const finished = running('finished');
    const stuck = running('stuck');
    const finishedRegistration = service.register(finished);
    service.register(stuck);

    const draining = service.drain();
    finishedRegistration?.release();
    await vi.advanceTimersByTimeAsync(TP_IMPORT_SHUTDOWN_WAIT_MS);
    await draining;

    expect(finished.onInterrupted).not.toHaveBeenCalled();
    expect(stuck.onInterrupted).toHaveBeenCalledTimes(1);
    expect(notice.announceInterrupted).toHaveBeenCalledWith(1);
  });

  it('does not count an import whose report says it was not interrupted', async () => {
    const delivered = running('delivered', () => Promise.resolve(false));
    service.register(delivered);
    service.register(running('stuck'));

    const draining = service.drain();
    await vi.advanceTimersByTimeAsync(TP_IMPORT_SHUTDOWN_WAIT_MS);
    await draining;

    expect(delivered.onInterrupted).toHaveBeenCalledTimes(1);
    expect(notice.announceInterrupted).toHaveBeenCalledWith(1);
  });

  it('announces no interruptions when no report says it interrupted its import', async () => {
    service.register(running('delivered', () => Promise.resolve(false)));

    const draining = service.drain();
    await vi.advanceTimersByTimeAsync(TP_IMPORT_SHUTDOWN_WAIT_MS);
    await draining;

    expect(notice.announceInterrupted).not.toHaveBeenCalled();
  });

  it('counts an import whose report hangs past its bound as interrupted', async () => {
    service.register(running('a', () => new Promise<boolean>(() => undefined)));

    const draining = service.drain();
    await vi.advanceTimersByTimeAsync(TP_IMPORT_SHUTDOWN_WAIT_MS);
    await vi.advanceTimersByTimeAsync(TP_IMPORT_INTERRUPT_TIMEOUT_MS);
    await draining;

    expect(notice.announceInterrupted).toHaveBeenCalledWith(1);
  });

  it('waits for every interruption report before announcing the interruptions', async () => {
    let finishReport!: () => void;
    service.register(
      running(
        'a',
        () =>
          new Promise<boolean>((resolve) => {
            finishReport = () => {
              resolve(true);
            };
          }),
      ),
    );

    const draining = track(service.drain());
    await vi.advanceTimersByTimeAsync(TP_IMPORT_SHUTDOWN_WAIT_MS);
    expect(notice.announceInterrupted).not.toHaveBeenCalled();
    finishReport();
    await vi.advanceTimersByTimeAsync(0);

    expect(notice.announceInterrupted).toHaveBeenCalledWith(1);
    expect(draining.settled).toBe(true);
  });

  it('logs a report that rejects and still reports the others', async () => {
    const error = new Error('Discord down');
    const failing = running('a', () => Promise.reject(error));
    const other = running('b');
    service.register(failing);
    service.register(other);

    const draining = service.drain();
    await vi.advanceTimersByTimeAsync(TP_IMPORT_SHUTDOWN_WAIT_MS);
    await draining;

    expect(other.onInterrupted).toHaveBeenCalledTimes(1);
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to report the interrupted a',
      error,
    );
    expect(notice.announceInterrupted).toHaveBeenCalledWith(2);
  });

  it('logs a report that throws synchronously', async () => {
    const error = new Error('bug');
    service.register(
      running('a', () => {
        throw error;
      }),
    );

    const draining = service.drain();
    await vi.advanceTimersByTimeAsync(TP_IMPORT_SHUTDOWN_WAIT_MS);
    await draining;

    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to report the interrupted a',
      error,
    );
  });

  it('stops waiting for a report that hangs past its bound, and logs it', async () => {
    service.register(running('a', () => new Promise<boolean>(() => undefined)));

    const draining = track(service.drain());
    await vi.advanceTimersByTimeAsync(TP_IMPORT_SHUTDOWN_WAIT_MS);
    await vi.advanceTimersByTimeAsync(TP_IMPORT_INTERRUPT_TIMEOUT_MS - 1);
    expect(draining.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(draining.settled).toBe(true);
    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      `Reporting the interrupted a did not finish within ${TP_IMPORT_INTERRUPT_TIMEOUT_MS} ms`,
    );
  });

  it('starts the wait before the waiting notice is sent, so a slow notice cannot delay it', async () => {
    service.register(running('a'));
    const {
      promise: noticeSent,
      resolve: finishNotice,
    }: PromiseWithResolvers<void> = Promise.withResolvers();
    notice.announceWaiting.mockImplementation(() => noticeSent);

    const draining = track(service.drain());
    await vi.advanceTimersByTimeAsync(TP_IMPORT_NOTICE_TIMEOUT_MS - 1);
    expect(notice.announceWaiting).toHaveBeenCalledTimes(1);
    finishNotice();
    await vi.advanceTimersByTimeAsync(
      TP_IMPORT_SHUTDOWN_WAIT_MS - TP_IMPORT_NOTICE_TIMEOUT_MS,
    );
    expect(draining.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(draining.settled).toBe(true);
  });

  it('stops waiting for a waiting notice that hangs, and logs it', async () => {
    const registration = service.register(running('a'));
    notice.announceWaiting.mockReturnValue(new Promise<void>(() => undefined));

    const draining = track(service.drain());
    await vi.advanceTimersByTimeAsync(0);
    registration?.release();
    await vi.advanceTimersByTimeAsync(TP_IMPORT_NOTICE_TIMEOUT_MS - 1);
    expect(draining.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(draining.settled).toBe(true);
    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      `Announcing the wait for running TP imports did not finish within ${TP_IMPORT_NOTICE_TIMEOUT_MS} ms`,
    );
  });

  it('stops waiting for an interruption notice that hangs, finishing within the overall budget', async () => {
    service.register(running('a', () => new Promise<boolean>(() => undefined)));
    notice.announceWaiting.mockReturnValue(new Promise<void>(() => undefined));
    notice.announceInterrupted.mockReturnValue(
      new Promise<void>(() => undefined),
    );

    const draining = track(service.drain());
    const budget =
      TP_IMPORT_SHUTDOWN_WAIT_MS +
      TP_IMPORT_INTERRUPT_TIMEOUT_MS +
      TP_IMPORT_NOTICE_TIMEOUT_MS;
    await vi.advanceTimersByTimeAsync(budget - 1);
    expect(draining.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(draining.settled).toBe(true);
    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      `Announcing the interrupted TP imports did not finish within ${TP_IMPORT_NOTICE_TIMEOUT_MS} ms`,
    );
  });

  it("keeps the longest shutdown, with the TP feed's last lines, inside fly.toml's kill_timeout", () => {
    const longestShutdownMs =
      TP_IMPORT_SHUTDOWN_WAIT_MS +
      TP_IMPORT_INTERRUPT_TIMEOUT_MS +
      TP_IMPORT_NOTICE_TIMEOUT_MS +
      SHUTDOWN_FEED_SETTLE_TIMEOUT_MS;
    const flyKillTimeoutMs = 300_000;

    expect(longestShutdownMs).toBeLessThan(flyKillTimeoutMs);
  });

  it('logs an interruption notice that rejects', async () => {
    const error = new Error('Discord down');
    service.register(running('a'));
    notice.announceInterrupted.mockRejectedValue(error);

    const draining = service.drain();
    await vi.advanceTimersByTimeAsync(TP_IMPORT_SHUTDOWN_WAIT_MS);
    await expect(draining).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to announce the interrupted TP imports',
      error,
    );
  });

  it('never rejects when the waiting notice throws synchronously', async () => {
    const error = new Error('no debug channel');
    const registration = service.register(running('a'));
    notice.announceWaiting.mockImplementation(() => {
      throw error;
    });

    const draining = service.drain();
    registration?.release();
    await expect(draining).resolves.toBeUndefined();

    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to announce the wait for running TP imports',
      error,
    );
  });

  it('returns the same drain to a second call while the first is running', async () => {
    const registration = service.register(running('a'));

    const first = service.drain();
    const second = service.drain();
    expect(second).toBe(first);
    await vi.advanceTimersByTimeAsync(1000);
    registration?.release();
    await vi.advanceTimersByTimeAsync(0);

    const settled = track(first);
    await vi.advanceTimersByTimeAsync(0);
    expect(settled.settled).toBe(true);
    expect(notice.announceWaiting).toHaveBeenCalledTimes(1);
  });

  it('ignores a registration released twice', async () => {
    const registration = service.register(running('a'));
    service.register(running('b'));
    registration?.release();
    registration?.release();

    const draining = service.drain();
    await vi.advanceTimersByTimeAsync(TP_IMPORT_SHUTDOWN_WAIT_MS);
    await draining;

    expect(notice.announceInterrupted).toHaveBeenCalledWith(1);
  });

  it('is not shutting down until the drain begins, and is from then on', async () => {
    expect(service.isShuttingDown()).toBe(false);
    const registration = service.register(running('a'));
    expect(service.isShuttingDown()).toBe(false);

    const draining = service.drain();
    expect(service.isShuttingDown()).toBe(true);
    registration?.release();
    await draining;

    expect(service.isShuttingDown()).toBe(true);
  });

  it('is shutting down even when the drain found no import running', async () => {
    await service.drain();

    expect(service.isShuttingDown()).toBe(true);
  });

  it("calls an interrupted import's report on the registered object itself", async () => {
    class ClassImport {
      readonly description = 'a';
      reported = false;
      onInterrupted(): Promise<boolean> {
        this.reported = true;
        return Promise.resolve(true);
      }
    }
    const entry = new ClassImport();
    service.register(entry);

    const draining = service.drain();
    await vi.advanceTimersByTimeAsync(TP_IMPORT_SHUTDOWN_WAIT_MS);
    await draining;

    expect(entry.reported).toBe(true);
    expect(errorLog.logError).not.toHaveBeenCalled();
  });

  it('keeps one object registered twice as two running imports', async () => {
    const entry = running('a');
    const first = service.register(entry);
    service.register(entry);
    first?.release();

    const draining = service.drain();
    await vi.advanceTimersByTimeAsync(TP_IMPORT_SHUTDOWN_WAIT_MS);
    await draining;

    expect(entry.onInterrupted).toHaveBeenCalledTimes(1);
    expect(notice.announceInterrupted).toHaveBeenCalledWith(1);
  });
});
