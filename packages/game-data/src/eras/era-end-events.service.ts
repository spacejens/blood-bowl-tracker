import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  DB,
  eraEndEvents,
  eras,
  getTableName,
  isUniqueViolationOn,
  lt,
  sql,
} from '@blood-bowl-tracker/db';
import { GameEventPublisherService } from '@blood-bowl-tracker/game-events';
import { Inject, Injectable } from '@nestjs/common';

/**
 * Publishes `era_ended` once per era whose end date has passed. Each era's
 * bookkeeping row and its event are written in one transaction; the row's
 * unique era id makes a concurrent run's duplicate fail, and that era is
 * then skipped as already published.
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
  async publishEndedEras(today: string): Promise<number> {
    const ended = await this.db
      .select({ id: eras.id })
      .from(eras)
      .where(
        and(
          lt(eras.endDate, today),
          sql`not exists (select 1 from ${eraEndEvents} where ${eraEndEvents.eraId} = ${eras.id})`,
        ),
      )
      .orderBy(asc(eras.id));
    let published = 0;
    for (const era of ended) {
      if (await this.publishOne(era.id)) {
        published += 1;
      }
    }
    return published;
  }

  private async publishOne(eraId: number): Promise<boolean> {
    try {
      await this.db.transaction(async (tx) => {
        await tx.insert(eraEndEvents).values({ eraId });
        await this.publisher.publish(
          { type: 'era_ended', payload: { eraId } },
          tx,
        );
      });
      return true;
    } catch (error) {
      if (isUniqueViolationOn(error, getTableName(eraEndEvents))) {
        return false;
      }
      throw error;
    }
  }
}
