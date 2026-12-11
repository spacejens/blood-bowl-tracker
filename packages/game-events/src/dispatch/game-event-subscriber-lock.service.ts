import type { DbOrTx } from '@blood-bowl-tracker/db';
import { sql } from '@blood-bowl-tracker/db';
import { Injectable } from '@nestjs/common';

import { GAME_EVENT_LOCK_CLASS_ID } from './game-event-subscriber';

@Injectable()
export class GameEventSubscriberLockService {
  /**
   * Takes the subscriber's advisory lock for the rest of `tx`, or reports
   * that another session holds it. Transaction-scoped, so it is released
   * when `tx` commits or rolls back, and a dropped connection frees it.
   */
  async tryLock(tx: DbOrTx, subscriber: string): Promise<boolean> {
    const rows = (await tx.execute(
      sql`select pg_try_advisory_xact_lock(${GAME_EVENT_LOCK_CLASS_ID}, hashtext(${subscriber})) as locked`,
    )) as unknown as Array<{ locked: boolean }>;
    return rows[0]?.locked === true;
  }
}
