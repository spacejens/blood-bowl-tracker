import { TpIdOrderService } from '@blood-bowl-tracker/read-tp-files';
import { LenientPropertyService } from '@blood-bowl-tracker/review-harness';
import { Injectable } from '@nestjs/common';

/** A legacy numeric TP id, as opposed to a UUID. */
const NUMERIC = /^\d+$/u;

/** One match file, as far as telling which of two is more recent needs. */
export interface TpMatchStamp {
  matchId: string;
  /** When the match was played; undefined when its file says nowhere. */
  playedAt: Date | undefined;
}

/** One match's snapshot of a player: the match, and what it says. */
export interface TpMatchSnapshot<T> {
  stamp: TpMatchStamp;
  value: T;
}

/**
 * The latest of the snapshots offered so far, kept under both orders the
 * final choice may need, so the choice does not depend on the order the
 * snapshots were offered in.
 */
export interface TpLatestSnapshot<T> {
  /** The latest by TP id order alone. */
  byId: TpMatchSnapshot<T>;
  /** The latest by play time, undated counting as oldest, then TP id order. */
  byPlayTime: TpMatchSnapshot<T>;
  /** Whether any snapshot offered came from a match with a UUID id. */
  hasUuidMatch: boolean;
}

/**
 * Which of a player's raw TP match files is the most recent, over the whole
 * set of them, so the answer does not depend on scan order. When every match
 * id is numeric, the set is ordered by TP id order alone, since numeric ids
 * grow over time. A UUID match id says nothing about time, so when the set
 * holds any UUID match, the whole set, numeric matches included, is ordered
 * by when each was played, read from the file itself: an undated match
 * counts as older than every dated one, and equal times (undated ones
 * included) fall back to TP id order (every UUID counts as newer than every
 * numeric id; see TpIdOrderService). Each order is a total order, so no
 * three matches can cycle.
 *
 * Callers choose per value, not per player: each value is offered its own set
 * of snapshots (the line-up values from every match the player appears in,
 * the match status only from matches whose entry carries a numeric
 * `state` or a boolean `isActive`), and the rule above is applied to that set alone. A set holding
 * a UUID match is ordered by play time and one holding only numeric ids by
 * id, so the line-up and the status of one player can come from different
 * matches.
 *
 * Reads the raw JSON itself rather than reusing packages/parse-tp, whose
 * reading of these files is the code under review. Pure, with no I/O.
 */
@Injectable()
export class TpMatchRecencyService {
  constructor(
    private readonly idOrder: TpIdOrderService,
    private readonly properties: LenientPropertyService,
  ) {}

  /**
   * When a raw match was played: `scoreResume.startInstant` (a completed
   * match's own start), else `scheduledDate`, else `createdInstant`, the
   * first one that is a parseable date string; undefined when none is.
   */
  playedAt(match: unknown): Date | undefined {
    const candidates = [
      this.properties.property(
        this.properties.property(match, 'scoreResume'),
        'startInstant',
      ),
      this.properties.property(match, 'scheduledDate'),
      this.properties.property(match, 'createdInstant'),
    ];
    for (const candidate of candidates) {
      if (typeof candidate === 'string') {
        const time = new Date(candidate);
        if (!Number.isNaN(time.getTime())) {
          return time;
        }
      }
    }
    return undefined;
  }

  /**
   * The latest snapshots once `snapshot` is offered too; `latest` is undefined
   * before the first. Of two snapshots equally recent under an order (two
   * copies of one match), the one offered later wins.
   */
  offer<T>(
    latest: TpLatestSnapshot<T> | undefined,
    snapshot: TpMatchSnapshot<T>,
  ): TpLatestSnapshot<T> {
    const hasUuidMatch = !NUMERIC.test(snapshot.stamp.matchId);
    if (latest === undefined) {
      return { byId: snapshot, byPlayTime: snapshot, hasUuidMatch };
    }
    return {
      byId:
        this.idOrder.compare(
          snapshot.stamp.matchId,
          latest.byId.stamp.matchId,
        ) >= 0
          ? snapshot
          : latest.byId,
      byPlayTime:
        this.comparePlayTime(snapshot.stamp, latest.byPlayTime.stamp) >= 0
          ? snapshot
          : latest.byPlayTime,
      hasUuidMatch: latest.hasUuidMatch || hasUuidMatch,
    };
  }

  /** The most recent snapshot's value, by the rule for the set offered. */
  latestValue<T>(latest: TpLatestSnapshot<T>): T {
    return (latest.hasUuidMatch ? latest.byPlayTime : latest.byId).value;
  }

  /** Play-time order, undated first, then TP id order. */
  private comparePlayTime(a: TpMatchStamp, b: TpMatchStamp): number {
    // Compared as numbers: two Date objects of one instant are never `===`.
    const aTime = a.playedAt?.getTime();
    const bTime = b.playedAt?.getTime();
    if (aTime !== bTime) {
      if (aTime === undefined) {
        return -1;
      }
      if (bTime === undefined) {
        return 1;
      }
      return aTime - bTime;
    }
    return this.idOrder.compare(a.matchId, b.matchId);
  }
}
