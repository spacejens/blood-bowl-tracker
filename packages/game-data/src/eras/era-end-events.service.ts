import type { Db } from '@blood-bowl-tracker/db';
import { and, DB, eq, eras, lt } from '@blood-bowl-tracker/db';
import { GameEventPublisherService } from '@blood-bowl-tracker/game-events';
import { Inject, Injectable } from '@nestjs/common';

/**
 * Publishes `era_ended` once per era whose end date has passed. One
 * transaction sets `end_event_published` on every such era that does not
 * have it yet and publishes an event for each era it set, so a flag and its
 * event commit or roll back together. A concurrent run's update waits for
 * this one's row locks, then finds the flags already set and publishes
 * nothing.
 */
@Injectable()
export class EraEndEventsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly publisher: GameEventPublisherService,
  ) {}

  /**
   * Publish `era_ended` for every era ending before `today` (an ISO date)
   * that has none yet; returns how many this call published.
   */
  publishEndedEras(today: string): Promise<number> {
    return this.db.transaction(async (tx) => {
      const flagged = await tx
        .update(eras)
        .set({ endEventPublished: true })
        .where(and(lt(eras.endDate, today), eq(eras.endEventPublished, false)))
        .returning({ id: eras.id });
      const eraIds = flagged.map((row) => row.id).sort((a, b) => a - b);
      for (const eraId of eraIds) {
        await this.publisher.publish(
          { type: 'era_ended', payload: { eraId } },
          tx,
        );
      }
      return eraIds.length;
    });
  }
}
