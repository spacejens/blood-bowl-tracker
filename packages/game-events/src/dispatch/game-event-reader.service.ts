import type { DbOrTx, GameEventRow } from '@blood-bowl-tracker/db';
import { and, asc, gameEvents, gt, inArray } from '@blood-bowl-tracker/db';
import type { GameEventType } from '@blood-bowl-tracker/domain-enums';
import { Injectable } from '@nestjs/common';

@Injectable()
export class GameEventReaderService {
  /** The lowest-id event above `after` whose type is wanted, if any. */
  async next(
    tx: DbOrTx,
    query: { after: number; eventTypes: readonly GameEventType[] },
  ): Promise<GameEventRow | undefined> {
    const [row] = await tx
      .select()
      .from(gameEvents)
      .where(
        and(
          gt(gameEvents.id, query.after),
          inArray(gameEvents.type, [...query.eventTypes]),
        ),
      )
      .orderBy(asc(gameEvents.id))
      .limit(1);
    return row;
  }
}
