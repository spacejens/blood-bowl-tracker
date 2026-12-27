import { Injectable } from '@nestjs/common';

import { StoredBackup } from '../storage/stored-backup';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface RetentionPolicy {
  readonly now: Date;
  readonly retentionDays: number;
  /** Recent calendar weeks (from Monday 00:00 UTC) whose last backup is kept; 0 disables. */
  readonly retentionWeeks: number;
  /** Recent calendar months (from the 1st, 00:00 UTC) whose last backup is kept; 0 disables. */
  readonly retentionMonths: number;
}

interface TimedBackup {
  readonly backup: StoredBackup;
  readonly time: number;
}

/**
 * One calendar tier: how many periods it reaches back, and the start of the
 * period `periodsBack` periods before the one holding `time`.
 */
interface CalendarTier {
  readonly count: number;
  readonly periodStart: (time: number, periodsBack: number) => number;
}

/**
 * Decides which backups `prune` deletes. A backup is kept when it is the
 * newest, when it was uploaded within `retentionDays` of `now`, or when it is
 * the last backup of one of the `retentionWeeks` most recent calendar weeks
 * or `retentionMonths` most recent calendar months (counting the current
 * one); everything else expires. The calendar tiers only ever add to what is
 * kept. Keeping the newest means a wrong clock, a mistyped retention setting,
 * or a run of failed backups can never leave the bucket empty.
 */
@Injectable()
export class RetentionService {
  selectExpired(
    backups: readonly StoredBackup[],
    policy: RetentionPolicy,
  ): StoredBackup[] {
    this.validate(policy);
    if (backups.length === 0) {
      return [];
    }
    const timed = backups.map((backup) => {
      const time = Date.parse(backup.lastModified);
      if (Number.isNaN(time)) {
        throw new Error(
          `Backup ${backup.key} has an unparseable lastModified timestamp`,
        );
      }
      return { backup, time };
    });
    const newest = timed.reduce((latest, candidate) =>
      candidate.time > latest.time ? candidate : latest,
    );
    const now = policy.now.getTime();
    const kept = new Set<TimedBackup>([newest]);
    const tiers: CalendarTier[] = [
      {
        count: policy.retentionWeeks,
        periodStart: (time, periodsBack) => this.weekStart(time, periodsBack),
      },
      {
        count: policy.retentionMonths,
        periodStart: (time, periodsBack) => this.monthStart(time, periodsBack),
      },
    ];
    for (const tier of tiers) {
      for (const representative of this.lastPerPeriod(timed, tier, now)) {
        kept.add(representative);
      }
    }
    const cutoff = now - policy.retentionDays * DAY_MS;
    return timed
      .filter((candidate) => !kept.has(candidate) && candidate.time < cutoff)
      .map((candidate) => candidate.backup);
  }

  private validate(policy: RetentionPolicy): void {
    if (!Number.isFinite(policy.retentionDays)) {
      throw new Error('retentionDays must be a finite number');
    }
    const tiers = [
      ['retentionWeeks', policy.retentionWeeks],
      ['retentionMonths', policy.retentionMonths],
    ] as const;
    for (const [name, value] of tiers) {
      if (!Number.isInteger(value) || value < 0) {
        throw new Error(`${name} must be a non-negative integer`);
      }
    }
  }

  /**
   * The last backup of each of the tier's `count` most recent periods,
   * counting back from and including the one holding `now`. A period with no
   * backups is skipped, never replaced by an older one.
   */
  private lastPerPeriod(
    timed: readonly TimedBackup[],
    tier: CalendarTier,
    now: number,
  ): TimedBackup[] {
    if (tier.count === 0) {
      return [];
    }
    const earliest = tier.periodStart(now, tier.count - 1);
    const latest = new Map<number, TimedBackup>();
    for (const candidate of timed) {
      if (candidate.time < earliest) {
        continue;
      }
      const period = tier.periodStart(candidate.time, 0);
      const current = latest.get(period);
      if (current === undefined || this.isLater(candidate, current)) {
        latest.set(period, candidate);
      }
    }
    return latest.values().toArray();
  }

  /** Later upload time wins; a tie goes to the lexically later key. */
  private isLater(candidate: TimedBackup, current: TimedBackup): boolean {
    return (
      candidate.time > current.time ||
      (candidate.time === current.time &&
        candidate.backup.key > current.backup.key)
    );
  }

  /** Monday 00:00 UTC of the week `weeksBack` weeks before the one holding `time`. */
  private weekStart(time: number, weeksBack: number): number {
    const date = new Date(time);
    const daysSinceMonday = (date.getUTCDay() + 6) % 7;
    return Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() - daysSinceMonday - 7 * weeksBack,
    );
  }

  /** The 1st, 00:00 UTC, of the month `monthsBack` months before the one holding `time`. */
  private monthStart(time: number, monthsBack: number): number {
    const date = new Date(time);
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - monthsBack, 1);
  }
}
