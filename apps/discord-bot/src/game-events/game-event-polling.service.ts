import { GameEventDispatcherService } from '@blood-bowl-tracker/game-events';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';

export const GAME_EVENT_POLL_INTERVAL_MS = 5_000;
export const GAME_EVENT_POLLING_INTERVAL_NAME = 'game-event-dispatch';

/**
 * Polls the game event outbox while this machine is active. Started by
 * leader election; the dispatcher's per-subscriber locks keep deliveries
 * single even if two machines ever poll at once. Every tick calls the
 * dispatcher, which skips a subscriber whose previous poll is still running,
 * so one slow subscriber never delays the others. Polling with no
 * subscribers does nothing.
 */
@Injectable()
export class GameEventPollingService implements OnModuleDestroy {
  private readonly logger = new Logger(GameEventPollingService.name);
  private interval: NodeJS.Timeout | undefined;

  constructor(
    private readonly dispatcher: GameEventDispatcherService,
    private readonly registry: SchedulerRegistry,
    private readonly errorLog: ErrorLogService,
  ) {}

  start(): void {
    this.interval = setInterval(
      () => void this.tick(),
      GAME_EVENT_POLL_INTERVAL_MS,
    );
    this.registry.addInterval(GAME_EVENT_POLLING_INTERVAL_NAME, this.interval);
    this.logger.log(
      `Polling game events every ${GAME_EVENT_POLL_INTERVAL_MS} ms`,
    );
  }

  /** Stops polling on shutdown. */
  onModuleDestroy(): void {
    if (this.interval !== undefined) {
      clearInterval(this.interval);
      this.interval = undefined;
    }
  }

  /** One poll; a failure is logged, never thrown into the timer. */
  async tick(): Promise<void> {
    try {
      await this.dispatcher.pollAll();
    } catch (error) {
      this.errorLog.logError(this.logger, 'Game event poll failed', error);
    }
  }
}
