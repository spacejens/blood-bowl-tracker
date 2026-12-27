import { ErrorLogService } from '@blood-bowl-tracker/logging';
import type { TpFeedEvent } from '@blood-bowl-tracker/parse-tp-feed';
import { defined } from '@blood-bowl-tracker/test-support';
import type { TpPageClassification } from '@blood-bowl-tracker/tp-paths';
import { TpPageClassifierService } from '@blood-bowl-tracker/tp-paths';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { SleepService } from '../leader-election/sleep.service';
import { ClockService } from '../shared/clock.service';
import type { TpImportOutcome } from '../tp-import/tp-import-dispatch.service';
import { TpImportDispatchService } from '../tp-import/tp-import-dispatch.service';
import { TpImportFailureService } from '../tp-import/tp-import-failure.service';
import type {
  RunningTpImport,
  TpImportRegistration,
} from '../tp-import/tp-import-shutdown.service';
import { TpImportShutdownService } from '../tp-import/tp-import-shutdown.service';
import { TpFeedBlockNoticeService } from './tp-feed-block-notice.service';
import {
  TP_FEED_INTERRUPTED_HEADLINE,
  TP_FEED_NOT_RUN_HEADLINE,
  TpFeedImportService,
} from './tp-feed-import.service';

const BASE = 'https://tourplay.net/en/blood-bowl/';
const ROSTER_LINK = `${BASE}roster/167242`;
const ROSTER_PAGE: TpPageClassification = {
  kind: 'roster',
  rosterId: '167242',
};
const HIRED: TpFeedEvent = {
  kind: 'hired',
  playerNumber: '3',
  playerName: 'P',
  position: 'Lineman',
  teamName: 'A',
  link: ROSTER_LINK,
};
const TROPHY_LINK = `${BASE}tloegbbl-sasong-30/awards`;
const TROPHY: TpFeedEvent = { kind: 'competition-trophy', link: TROPHY_LINK };
const COMPETITION_PAGE: TpPageClassification = {
  kind: 'competition',
  tournamentSlug: 'tloegbbl-sasong-30',
};
const OUTCOME = { kind: 'roster', rosterId: '167242' } as TpImportOutcome;
const INTERRUPTED = {
  failed: true,
  headline: TP_FEED_INTERRUPTED_HEADLINE,
  errors: [],
  alreadyReported: true,
};

/** A promise the test settles by hand. */
function deferred<T = void>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

/** Lets every already-settled promise callback run. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('TpFeedImportService at shutdown', () => {
  let service: TpFeedImportService;
  let classifier: MockProxy<TpPageClassifierService>;
  let dispatch: MockProxy<TpImportDispatchService>;
  let sleep: MockProxy<SleepService>;
  let blockNotice: MockProxy<TpFeedBlockNoticeService>;
  let shutdown: MockProxy<TpImportShutdownService>;
  let registration: MockProxy<TpImportRegistration>;

  /** The import registered by the n-th job to start. */
  const registered = (index = 0): RunningTpImport =>
    defined(shutdown.register.mock.calls[index]?.[0]);

  beforeEach(async () => {
    const config = mock<DiscordBotConfigService>();
    config.getTpFrontendBaseUrl.mockReturnValue(BASE);
    classifier = mock<TpPageClassifierService>();
    classifier.classify.mockReturnValue(ROSTER_PAGE);
    dispatch = mock<TpImportDispatchService>();
    dispatch.dispatch.mockResolvedValue(OUTCOME);
    const failure = mock<TpImportFailureService>();
    failure.assess.mockReturnValue({
      subject: 'team 167242',
      status: 'completed',
      notes: [],
      rows: [],
      errors: [],
    });
    failure.isRealFailure.mockReturnValue(false);
    sleep = mock<SleepService>();
    sleep.sleep.mockResolvedValue(undefined);
    const clock = mock<ClockService>();
    clock.now.mockReturnValue(new Date('2026-12-09T12:00:00.000Z'));
    blockNotice = mock<TpFeedBlockNoticeService>();
    blockNotice.announceInterrupted.mockResolvedValue(undefined);
    registration = mock<TpImportRegistration>();
    shutdown = mock<TpImportShutdownService>();
    shutdown.register.mockReturnValue(registration);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpFeedImportService,
        { provide: DiscordBotConfigService, useValue: config },
        { provide: TpPageClassifierService, useValue: classifier },
        { provide: TpImportDispatchService, useValue: dispatch },
        { provide: TpImportFailureService, useValue: failure },
        { provide: SleepService, useValue: sleep },
        { provide: ClockService, useValue: clock },
        { provide: TpFeedBlockNoticeService, useValue: blockNotice },
        { provide: ErrorLogService, useValue: mock<ErrorLogService>() },
        { provide: TpImportShutdownService, useValue: shutdown },
      ],
    }).compile();
    service = moduleRef.get(TpFeedImportService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('registers each job as it starts, describing its link, and releases it when done', async () => {
    const result = await service.enqueue(HIRED);

    expect(result).toEqual({ failed: false });
    expect(registered().description).toBe(`TP feed import of ${ROSTER_LINK}`);
    expect(registration.release).toHaveBeenCalledTimes(1);
  });

  it('does not run a job once shutdown has begun, failing it as not run, and logs it', async () => {
    shutdown.register.mockReturnValue(undefined);

    const result = await service.enqueue(HIRED);

    expect(result).toEqual({
      failed: true,
      headline: TP_FEED_NOT_RUN_HEADLINE,
      errors: [],
    });
    expect(sleep.sleep).not.toHaveBeenCalled();
    expect(dispatch.dispatch).not.toHaveBeenCalled();
    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      `${TP_FEED_NOT_RUN_HEADLINE} — ${ROSTER_LINK}`,
    );
  });

  it('fails the jobs queued behind the running one as not run once shutdown has begun', async () => {
    const running = deferred<TpImportOutcome>();
    dispatch.dispatch.mockReturnValueOnce(running.promise);
    shutdown.register
      .mockReturnValueOnce(registration)
      .mockReturnValue(undefined);

    const first = service.enqueue(HIRED);
    const second = service.enqueue({ ...HIRED, link: `${BASE}roster/999` });
    await flush();
    running.resolve(OUTCOME);

    await expect(first).resolves.toEqual({ failed: false });
    await expect(second).resolves.toMatchObject({
      headline: TP_FEED_NOT_RUN_HEADLINE,
    });
    expect(dispatch.dispatch).toHaveBeenCalledTimes(1);
  });

  it('when interrupted, fails the running job at once as interrupted and already reported', async () => {
    dispatch.dispatch.mockReturnValue(
      new Promise<TpImportOutcome>(() => undefined),
    );

    const job = service.enqueue(HIRED);
    await flush();

    await expect(registered().onInterrupted()).resolves.toBe(true);
    await expect(job).resolves.toEqual(INTERRUPTED);
    expect(registration.release).toHaveBeenCalledTimes(1);
  });

  it('posts the interrupted job to the debug channel, finishing only once it is posted', async () => {
    dispatch.dispatch.mockReturnValue(
      new Promise<TpImportOutcome>(() => undefined),
    );
    const posted = deferred();
    blockNotice.announceInterrupted.mockReturnValue(posted.promise);

    void service.enqueue(HIRED);
    await flush();
    let reported = false;
    const reporting = registered()
      .onInterrupted()
      .then(() => {
        reported = true;
      });
    await flush();
    expect(reported).toBe(false);
    posted.resolve();
    await reporting;

    expect(blockNotice.announceInterrupted).toHaveBeenCalledWith(
      INTERRUPTED,
      ROSTER_LINK,
    );
  });

  it('ignores the import finishing after the interruption', async () => {
    const running = deferred<TpImportOutcome>();
    dispatch.dispatch.mockReturnValue(running.promise);

    const job = service.enqueue(HIRED);
    await flush();
    await registered().onInterrupted();
    running.resolve(OUTCOME);
    await flush();

    await expect(job).resolves.toEqual(INTERRUPTED);
  });

  it('posts no interruption for a job whose import already finished', async () => {
    const running = deferred<TpImportOutcome>();
    dispatch.dispatch.mockReturnValue(running.promise);

    const job = service.enqueue(HIRED);
    await flush();
    running.resolve(OUTCOME);
    await flush();

    await expect(registered().onInterrupted()).resolves.toBe(false);
    await expect(job).resolves.toEqual({ failed: false });
    expect(blockNotice.announceInterrupted).not.toHaveBeenCalled();
    expect(registration.release).toHaveBeenCalledTimes(1);
  });

  it('interrupts a job still in its import delay', async () => {
    sleep.sleep.mockReturnValue(new Promise<void>(() => undefined));

    const job = service.enqueue(HIRED);
    await flush();
    await registered().onInterrupted();

    await expect(job).resolves.toEqual(INTERRUPTED);
    expect(dispatch.dispatch).not.toHaveBeenCalled();
  });

  it('frees a trophy announcement not run for shutdown, so a later one queues its own job', async () => {
    classifier.classify.mockReturnValue(COMPETITION_PAGE);
    shutdown.register
      .mockReturnValueOnce(undefined)
      .mockReturnValue(registration);

    await service.enqueue(TROPHY);
    await service.enqueue(TROPHY);

    expect(dispatch.dispatch).toHaveBeenCalledTimes(1);
  });
});
