import { TpIdOrderService } from '@blood-bowl-tracker/read-tp-files';
import { Injectable } from '@nestjs/common';

/** A legacy numeric TP id, as opposed to a UUID. */
const NUMERIC = /^\d+$/u;

/** One match file, as far as telling which of two is more recent needs. */
export interface TpMatchStamp {
  matchId: string;
  /** When the match was played (epoch ms); null when its file says nowhere. */
  playedAt: number | null;
}

/**
 * Which of two raw TP match files is the more recent. Two numeric match ids
 * are ordered by TP id order alone, since numeric ids grow over time. A UUID
 * match id says nothing about time, so when either id is a UUID the matches
 * are ordered by when they were played, read from the file itself; only when
 * either has no usable time, or both have the same one, does TP id order
 * decide there too (every UUID counts as newer than every numeric id; see
 * TpIdOrderService).
 *
 * Reads the raw JSON itself rather than reusing packages/parse-tp, whose
 * reading of these files is the code under review. Pure, with no I/O.
 */
@Injectable()
export class TpMatchRecencyService {
  constructor(private readonly idOrder: TpIdOrderService) {}

  /**
   * When a raw match was played: `scoreResume.startInstant` (a completed
   * match's own start), else `scheduledDate`, else `createdInstant`, the
   * first one that is a parseable date string; null when none is.
   */
  playedAt(match: unknown): number | null {
    const candidates = [
      this.property(this.property(match, 'scoreResume'), 'startInstant'),
      this.property(match, 'scheduledDate'),
      this.property(match, 'createdInstant'),
    ];
    for (const candidate of candidates) {
      if (typeof candidate === 'string') {
        const time = Date.parse(candidate);
        if (!Number.isNaN(time)) {
          return time;
        }
      }
    }
    return null;
  }

  /**
   * Whether `candidate` is at least as recent as `latest`; always true
   * before any (`latest` null). Equal recency counts, so of two equally
   * recent files the one scanned later wins. Each pair is ordered by one
   * rule, so a scan mixing dated numeric and UUID matches can still, rarely,
   * end on a different file depending on scan order.
   */
  isAtLeast(candidate: TpMatchStamp, latest: TpMatchStamp | null): boolean {
    if (latest === null) {
      return true;
    }
    const bothNumeric =
      NUMERIC.test(candidate.matchId) && NUMERIC.test(latest.matchId);
    if (
      !bothNumeric &&
      candidate.playedAt !== null &&
      latest.playedAt !== null &&
      candidate.playedAt !== latest.playedAt
    ) {
      return candidate.playedAt > latest.playedAt;
    }
    return this.idOrder.compare(candidate.matchId, latest.matchId) >= 0;
  }

  private property(value: unknown, key: string): unknown {
    return typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)[key]
      : undefined;
  }
}
