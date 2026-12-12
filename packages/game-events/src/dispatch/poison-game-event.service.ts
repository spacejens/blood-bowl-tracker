import type { DbOrTx, GameEventRow } from '@blood-bowl-tracker/db';
import { and, eq, gameEvents, isNull } from '@blood-bowl-tracker/db';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import type { PoisonGameEventReporter } from './game-event-subscriber';
import { POISON_GAME_EVENT_REPORTER } from './game-event-subscriber';

/**
 * A stored event that does not parse is skipped by every subscriber. It is
 * logged each time a subscriber skips it, and reported to the reporter (in
 * the bot, the game events debug channel) once: the first subscriber to meet
 * it marks it reported in the same transaction that moves its cursor past it.
 * Without a reporter the event is still marked and logged, never reported.
 */
@Injectable()
export class PoisonGameEventService {
  private readonly logger = new Logger(PoisonGameEventService.name);

  constructor(
    private readonly errorLog: ErrorLogService,
    @Optional()
    @Inject(POISON_GAME_EVENT_REPORTER)
    private readonly reporter?: PoisonGameEventReporter,
  ) {}

  async handle(
    tx: DbOrTx,
    poison: { row: GameEventRow; reason: string },
  ): Promise<void> {
    const { row, reason } = poison;
    const claimed = await tx
      .update(gameEvents)
      .set({ poisonReportedAt: new Date() })
      .where(
        and(eq(gameEvents.id, row.id), isNull(gameEvents.poisonReportedAt)),
      )
      .returning({ id: gameEvents.id });
    const summary = `Poison game event ${row.id} (${row.type} from ${row.origin}) skipped: ${reason}`;
    if (claimed.length === 0) {
      this.logger.warn(summary);
      return;
    }
    this.logger.error(summary);
    try {
      await this.reporter?.report({
        id: row.id,
        type: row.type,
        origin: row.origin,
        payload: row.payload,
        reason,
      });
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to report poison game event ${row.id}`,
        error,
      );
    }
  }
}
