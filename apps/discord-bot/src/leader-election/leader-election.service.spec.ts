import { AdvisoryLockService } from '@blood-bowl-tracker/db';
import { DiscordClientService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { BountiesChannelCheckService } from '../bounty-announcements/bounties-channel-check.service';
import { DefaultLeagueCheckService } from '../default-league-check.service';
import { EraEndClockService } from '../game-events/era-end-clock.service';
import { GameEventPollingService } from '../game-events/game-event-polling.service';
import { GameEventPruningClockService } from '../game-events/game-event-pruning-clock.service';
import { RandomInsightsSchedulerService } from '../insights/random-insights-scheduler.service';
import { NominationStageClockService } from '../nominations/nomination-stage-clock.service';
import { NominationsChannelCheckService } from '../nominations/nominations-channel-check.service';
import { SlashCommandRegistryService } from '../slash-commands/slash-command-registry.service';
import { StartupNotifierService } from '../startup-notifier.service';
import {
  LeaderElectionService,
  LOCK_HEALTH_CHECK_INTERVAL_MS,
  LOCK_RETRY_INTERVAL_MS,
} from './leader-election.service';
import { ProcessExitService } from './process-exit.service';
import { SleepService } from './sleep.service';

describe('LeaderElectionService', () => {
  let lock: MockProxy<AdvisoryLockService>;
  let discordClient: MockProxy<DiscordClientService>;
  let commandRegistry: MockProxy<SlashCommandRegistryService>;
  let scheduler: MockProxy<RandomInsightsSchedulerService>;
  let gameEventPolling: MockProxy<GameEventPollingService>;
  let eraEndClock: MockProxy<EraEndClockService>;
  let gameEventPruningClock: MockProxy<GameEventPruningClockService>;
  let nominationStageClock: MockProxy<NominationStageClockService>;
  let startupNotifier: MockProxy<StartupNotifierService>;
  let bountiesChannelCheck: MockProxy<BountiesChannelCheckService>;
  let nominationsChannelCheck: MockProxy<NominationsChannelCheckService>;
  let defaultLeagueCheck: MockProxy<DefaultLeagueCheckService>;
  let sleep: MockProxy<SleepService>;
  let processExit: MockProxy<ProcessExitService>;
  let errorLog: MockProxy<ErrorLogService>;
  let service: LeaderElectionService;

  beforeEach(async () => {
    lock = mock<AdvisoryLockService>();
    lock.tryAcquire.mockResolvedValue(true);
    lock.isStillHeld.mockResolvedValue(true);
    lock.release.mockResolvedValue(undefined);
    lock.isClosed.mockReturnValue(false);
    discordClient = mock<DiscordClientService>();
    discordClient.connect.mockResolvedValue(undefined);
    commandRegistry = mock<SlashCommandRegistryService>();
    commandRegistry.flush.mockResolvedValue(undefined);
    scheduler = mock<RandomInsightsSchedulerService>();
    gameEventPolling = mock<GameEventPollingService>();
    eraEndClock = mock<EraEndClockService>();
    gameEventPruningClock = mock<GameEventPruningClockService>();
    nominationStageClock = mock<NominationStageClockService>();
    startupNotifier = mock<StartupNotifierService>();
    startupNotifier.postActiveStartupMessage.mockResolvedValue(undefined);
    startupNotifier.postStandbyStartupMessage.mockResolvedValue(undefined);
    bountiesChannelCheck = mock<BountiesChannelCheckService>();
    bountiesChannelCheck.check.mockResolvedValue(undefined);
    nominationsChannelCheck = mock<NominationsChannelCheckService>();
    nominationsChannelCheck.check.mockResolvedValue(undefined);
    defaultLeagueCheck = mock<DefaultLeagueCheckService>();
    defaultLeagueCheck.check.mockResolvedValue(undefined);
    sleep = mock<SleepService>();
    // monitorLock is an intentional infinite loop, so an always-resolving
    // sleep would spin it forever inside a test. Only the retry sleep
    // resolves by default; the monitorLock test opts back in.
    sleep.sleep.mockImplementation((ms: number) =>
      ms === LOCK_RETRY_INTERVAL_MS
        ? Promise.resolve()
        : new Promise<void>(() => undefined),
    );
    processExit = mock<ProcessExitService>();
    errorLog = mock<ErrorLogService>();

    const moduleRef = await Test.createTestingModule({
      providers: [
        LeaderElectionService,
        { provide: AdvisoryLockService, useValue: lock },
        { provide: DiscordClientService, useValue: discordClient },
        { provide: SlashCommandRegistryService, useValue: commandRegistry },
        { provide: RandomInsightsSchedulerService, useValue: scheduler },
        { provide: GameEventPollingService, useValue: gameEventPolling },
        { provide: EraEndClockService, useValue: eraEndClock },
        {
          provide: GameEventPruningClockService,
          useValue: gameEventPruningClock,
        },
        {
          provide: NominationStageClockService,
          useValue: nominationStageClock,
        },
        { provide: StartupNotifierService, useValue: startupNotifier },
        {
          provide: BountiesChannelCheckService,
          useValue: bountiesChannelCheck,
        },
        {
          provide: NominationsChannelCheckService,
          useValue: nominationsChannelCheck,
        },
        { provide: DefaultLeagueCheckService, useValue: defaultLeagueCheck },
        { provide: SleepService, useValue: sleep },
        { provide: ProcessExitService, useValue: processExit },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(LeaderElectionService);
  });

  it('runs the became-active sequence in order once the lock is acquired', async () => {
    const order: string[] = [];
    discordClient.connect.mockImplementation(() => {
      order.push('connect');
      return Promise.resolve();
    });
    commandRegistry.flush.mockImplementation(() => {
      order.push('flush');
      return Promise.resolve();
    });
    scheduler.start.mockImplementation(() => {
      order.push('cron');
    });
    startupNotifier.postActiveStartupMessage.mockImplementation(() => {
      order.push('announce');
      return Promise.resolve();
    });
    bountiesChannelCheck.check.mockImplementation(() => {
      order.push('check bounties channel');
      return Promise.resolve();
    });
    nominationsChannelCheck.check.mockImplementation(() => {
      order.push('check nominations channel');
      return Promise.resolve();
    });
    defaultLeagueCheck.check.mockImplementation(() => {
      order.push('check default league');
      return Promise.resolve();
    });

    await service.run();

    expect(order).toEqual([
      'connect',
      'flush',
      'cron',
      'announce',
      'check bounties channel',
      'check nominations channel',
      'check default league',
    ]);
    expect(errorLog.logError).not.toHaveBeenCalled();
    expect(startupNotifier.postStandbyStartupMessage).not.toHaveBeenCalled();
  });

  it('does not wait for the bounties channel check before finishing startup', async () => {
    bountiesChannelCheck.check.mockReturnValue(new Promise(() => undefined));

    await service.run();

    expect(bountiesChannelCheck.check).toHaveBeenCalledTimes(1);
    expect(errorLog.logError).not.toHaveBeenCalled();
  });

  it('does not wait for the nominations channel check before finishing startup', async () => {
    nominationsChannelCheck.check.mockReturnValue(new Promise(() => undefined));

    await service.run();

    expect(nominationsChannelCheck.check).toHaveBeenCalledTimes(1);
    expect(errorLog.logError).not.toHaveBeenCalled();
  });

  it('does not wait for the default league check before finishing startup', async () => {
    defaultLeagueCheck.check.mockReturnValue(new Promise(() => undefined));

    await service.run();

    expect(defaultLeagueCheck.check).toHaveBeenCalledTimes(1);
    expect(errorLog.logError).not.toHaveBeenCalled();
  });

  it('starts game event polling, the era-end clock, pruning and nominations after the cron scheduler once active', async () => {
    const order: string[] = [];
    scheduler.start.mockImplementation(() => {
      order.push('cron');
    });
    gameEventPolling.start.mockImplementation(() => {
      order.push('polling');
    });
    eraEndClock.start.mockImplementation(() => {
      order.push('clock');
    });
    gameEventPruningClock.start.mockImplementation(() => {
      order.push('pruning');
    });
    nominationStageClock.start.mockImplementation(() => {
      order.push('nominations');
    });

    await service.run();

    expect(order).toEqual([
      'cron',
      'polling',
      'clock',
      'pruning',
      'nominations',
    ]);
  });

  it('announces standby once and retries after the interval', async () => {
    lock.tryAcquire.mockResolvedValueOnce(false).mockResolvedValueOnce(false);

    await service.run();

    expect(lock.tryAcquire).toHaveBeenCalledTimes(3);
    expect(startupNotifier.postStandbyStartupMessage).toHaveBeenCalledTimes(1);
    expect(sleep.sleep).toHaveBeenCalledWith(LOCK_RETRY_INTERVAL_MS);
    // Counted by interval rather than in total: once active, run() also kicks
    // off monitorLock, whose first health-check sleep lands before it returns.
    expect(
      sleep.sleep.mock.calls.filter(([ms]) => ms === LOCK_RETRY_INTERVAL_MS),
    ).toHaveLength(2);
  });

  it('does not touch Discord while it is standby', async () => {
    lock.tryAcquire.mockResolvedValueOnce(false);

    await service.run();

    // Exactly one connect: the successful second attempt, never the standby one.
    expect(discordClient.connect).toHaveBeenCalledTimes(1);
    expect(scheduler.start).toHaveBeenCalledTimes(1);
    expect(gameEventPolling.start).toHaveBeenCalledTimes(1);
    expect(eraEndClock.start).toHaveBeenCalledTimes(1);
    expect(gameEventPruningClock.start).toHaveBeenCalledTimes(1);
    expect(nominationStageClock.start).toHaveBeenCalledTimes(1);
    expect(bountiesChannelCheck.check).toHaveBeenCalledTimes(1);
  });

  it('releases the lock and retries when Discord login fails', async () => {
    const error = new Error('Invalid token');
    discordClient.connect
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(undefined);

    await service.run();

    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to connect to Discord; releasing the lock and retrying',
      error,
    );
    expect(lock.release).toHaveBeenCalledTimes(1);
    expect(lock.tryAcquire).toHaveBeenCalledTimes(2);
    expect(startupNotifier.postActiveStartupMessage).toHaveBeenCalledTimes(1);
    expect(processExit.exit).not.toHaveBeenCalled();
  });

  it('exits fatally without releasing the lock when a step after connect fails', async () => {
    // Once connect() has succeeded, the gateway session is open — retrying by
    // releasing the lock and looping back would either leave two live
    // sessions or fail to reconnect an already-open Client. This must be
    // fatal instead, exactly like losing the lock while active.
    const error = new Error('channel not found');
    startupNotifier.postActiveStartupMessage.mockRejectedValueOnce(error);

    await service.run();

    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to complete startup after connecting to Discord; exiting',
      error,
    );
    expect(processExit.exit).toHaveBeenCalledTimes(1);
    expect(processExit.exit).toHaveBeenCalledWith(1);
    expect(lock.release).not.toHaveBeenCalled();
  });

  it('does not treat a startup step that fails during shutdown as fatal', async () => {
    const error = new Error('client destroyed');
    startupNotifier.postActiveStartupMessage.mockImplementationOnce(() => {
      lock.isClosed.mockReturnValue(true);
      return Promise.reject(error);
    });
    lock.tryAcquire.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    await service.run();

    expect(errorLog.logWarn).toHaveBeenCalledWith(
      service['logger'],
      'Startup stopped by shutdown',
      error,
    );
    expect(errorLog.logError).not.toHaveBeenCalled();
    expect(processExit.exit).not.toHaveBeenCalled();
  });

  it('exits fatally when the lock is lost while active', async () => {
    sleep.sleep.mockResolvedValue(undefined);
    lock.isStillHeld.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    await service.monitorLock();

    expect(sleep.sleep).toHaveBeenCalledWith(LOCK_HEALTH_CHECK_INTERVAL_MS);
    // Keeps monitoring while the lock is held and stops after exiting once.
    expect(lock.isStillHeld).toHaveBeenCalledTimes(2);
    expect(processExit.exit).toHaveBeenCalledTimes(1);
    expect(processExit.exit).toHaveBeenCalledWith(1);
  });

  it('stops monitoring quietly when the lock is closed during a health check', async () => {
    const logError = vi.spyOn(service['logger'], 'error');
    sleep.sleep.mockResolvedValue(undefined);
    lock.isStillHeld.mockImplementationOnce(() => {
      lock.isClosed.mockReturnValue(true);
      return Promise.resolve(false);
    });

    await service.monitorLock();

    expect(lock.isStillHeld).toHaveBeenCalledTimes(1);
    expect(logError).not.toHaveBeenCalled();
    expect(processExit.exit).not.toHaveBeenCalled();
  });

  it('stops retrying without becoming active once the lock is closed', async () => {
    // Only the first attempt fails, so a loop that wrongly carried on would
    // become active and fail the assertions instead of spinning forever.
    lock.tryAcquire.mockResolvedValueOnce(false);
    lock.isClosed.mockReturnValue(true);

    await service.run();

    expect(lock.tryAcquire).toHaveBeenCalledTimes(1);
    expect(sleep.sleep).not.toHaveBeenCalled();
    expect(startupNotifier.postStandbyStartupMessage).not.toHaveBeenCalled();
    expect(discordClient.connect).not.toHaveBeenCalled();
    expect(processExit.exit).not.toHaveBeenCalled();
  });

  it('starts the election loop from bootstrap without blocking it', async () => {
    const { promise: acquired, resolve: resolveAcquire } =
      Promise.withResolvers<boolean>();
    lock.tryAcquire.mockReturnValue(acquired);

    const bootstrap = vi.spyOn(service, 'onApplicationBootstrap');

    service.onApplicationBootstrap();
    expect(bootstrap).toHaveReturnedWith(undefined);
    expect(discordClient.connect).not.toHaveBeenCalled();

    resolveAcquire(true);
    await Promise.resolve();
  });

  it('exits fatally if the election loop throws unexpectedly', async () => {
    const error = new Error('unexpected bug');
    lock.tryAcquire.mockRejectedValue(error);

    service.onApplicationBootstrap();
    await Promise.resolve();
    await Promise.resolve();

    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Leader election loop failed; exiting',
      error,
    );
    expect(processExit.exit).toHaveBeenCalledWith(1);
  });
});
