import { BotIdentityService } from '@blood-bowl-tracker/discord-client';
import type { SeasonLeaderCategory } from '@blood-bowl-tracker/game-data';
import {
  LeaderNominationRecordsService,
  SeasonLeadersService,
} from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { BotNominationFailureReporterService } from './bot-nomination-failure-reporter.service';
import { NominationPostsService } from './nomination-posts.service';
import { SeasonLeaderReasonService } from './season-leader-reason.service';

/**
 * Whether every due competition was dealt with, or left to the next active
 * machine by a shutdown (`done`), or some were not (`failed`).
 */
export type LeaderNominationsOutcome = 'done' | 'failed';

/**
 * Nominates, in the bot's own name, the players who lead a competition's
 * statistics once its grace period has started. Each competition is dealt with
 * once, also when nobody leads anything.
 *
 * Storing and posting are apart, so the caller can announce the grace period in
 * between and slow Discord calls do not hold up the stages. What is still to be
 * posted or reported is kept in memory, so a process that stops before sending
 * it loses it; the nominations themselves stand.
 *
 * Once shutdown has begun no further competition's nominations are stored, so
 * the next active machine nominates and posts them. `settle` lets the shutdown
 * wait for the stores and posts already under way.
 *
 * A failure that lasts is logged every time but reported only once, until it
 * has succeeded in between.
 */
@Injectable()
export class SeasonLeaderNominationsService {
  private readonly logger = new Logger(SeasonLeaderNominationsService.name);
  private readonly unpostedNominationIds: number[] = [];
  private readonly unsentReports: string[] = [];
  /** The stores under way, each queueing its nominations before it ends. */
  private readonly storing = new Set<Promise<void>>();
  private readonly inFlight = new Set<Promise<void>>();
  /** The competitions whose present failure has been reported. */
  private readonly reportedCompetitions = new Set<number>();
  private listingFailureReported = false;
  private stopping = false;

  constructor(
    private readonly records: LeaderNominationRecordsService,
    private readonly seasonLeaders: SeasonLeadersService,
    private readonly reasons: SeasonLeaderReasonService,
    private readonly identity: BotIdentityService,
    private readonly posts: NominationPostsService,
    private readonly failures: BotNominationFailureReporterService,
    private readonly errorLog: ErrorLogService,
  ) {}

  /**
   * Stores the nominations of every due competition. One that fails is logged
   * and stays due, and does not stop the others. Rejects when the due
   * competitions cannot be listed.
   */
  nominateDue(now: Date): Promise<LeaderNominationsOutcome> {
    return this.nominateAll(now);
  }

  /** Stores nothing from now on, for the rest of the process's life. */
  stopNominating(): void {
    this.stopping = true;
  }

  private async nominateAll(now: Date): Promise<LeaderNominationsOutcome> {
    let outcome: LeaderNominationsOutcome = 'done';
    for (const competitionId of await this.listDue()) {
      if (this.isStopping()) {
        break;
      }
      try {
        await this.nominateFor(competitionId, now);
        this.reportedCompetitions.delete(competitionId);
      } catch (error) {
        outcome = 'failed';
        this.errorLog.logError(
          this.logger,
          `Failed to nominate the season leaders of competition ${competitionId}`,
          error,
        );
        if (!this.reportedCompetitions.has(competitionId)) {
          this.reportedCompetitions.add(competitionId);
          this.unsentReports.push(
            `The bot failed to nominate the season leaders of competition ${competitionId}. It retries until it succeeds, and voting does not start before then; see the logs.`,
          );
        }
      }
    }
    return outcome;
  }

  /**
   * Reports the failures and posts the nominations that are waiting, one by
   * one. Each is taken off its list first, so overlapping calls send nothing
   * twice.
   */
  sendPending(): Promise<void> {
    return this.track(this.inFlight, this.send());
  }

  /** Sends the waiting reports only; never rejects. */
  async sendReports(): Promise<void> {
    for (
      let line = this.unsentReports.shift();
      line !== undefined;
      line = this.unsentReports.shift()
    ) {
      await this.failures.report(line);
    }
  }

  /**
   * Sends what is waiting, also what stores under way add to it, and
   * resolves once every send has ended, so a shutdown can wait for the posts;
   * never rejects.
   */
  async settle(): Promise<void> {
    // Each send adds itself to the ones in flight, and is awaited with them.
    // What is queued already does not wait for the stores. Searches for
    // leaders are not waited for at all: nothing new is stored once shutdown
    // has begun, and one may hang.
    void this.sendPending().catch(() => undefined);
    await Promise.allSettled(this.storing);
    void this.sendPending().catch(() => undefined);
    await Promise.allSettled(this.inFlight);
  }

  private track<T>(set: Set<Promise<T>>, work: Promise<T>): Promise<T> {
    set.add(work);
    const forget = () => {
      set.delete(work);
    };
    void work.then(forget, forget);
    return work;
  }

  // A method, so the compiler does not take the flag to be unchanged across
  // an await.
  private isStopping(): boolean {
    return this.stopping;
  }

  private async send(): Promise<void> {
    await this.sendReports();
    for (
      let id = this.unpostedNominationIds.shift();
      id !== undefined;
      id = this.unpostedNominationIds.shift()
    ) {
      if ((await this.posts.post(id)) === 'failed') {
        await this.failures.report(
          `The bot stored nomination ${id} of a season leader but could not post it. The post is not retried.`,
        );
      }
    }
  }

  private async listDue(): Promise<number[]> {
    let due: number[];
    try {
      due = await this.records.due();
    } catch (error) {
      if (!this.listingFailureReported) {
        this.listingFailureReported = true;
        this.unsentReports.push(
          'The bot failed to check which competitions need their season leaders nominated. It retries until it succeeds, and no competition moves to voting before then; see the logs.',
        );
      }
      // The stage check that asked logs it.
      throw error;
    }
    this.listingFailureReported = false;
    return due;
  }

  private async nominateFor(competitionId: number, at: Date): Promise<void> {
    const led = this.byPlayer(await this.seasonLeaders.find(competitionId));
    // Shutdown may have begun during the search, leaving too little time to
    // post. The competition stays unmarked for the next active machine.
    if (this.isStopping()) {
      return;
    }
    await this.track(this.storing, this.storeAndQueue(competitionId, led, at));
  }

  private async storeAndQueue(
    competitionId: number,
    led: ReadonlyMap<number, SeasonLeaderCategory[]>,
    at: Date,
  ): Promise<void> {
    const nominationIds = await this.records.store({
      competitionId,
      leaders: [...led].map(([playerId, categories]) => ({
        playerId,
        reason: this.reasons.reason(categories),
        nominatorDiscordUserId: this.identity.userId(),
      })),
      at,
    });
    this.unpostedNominationIds.push(...nominationIds);
    this.logger.log(
      `Nominated ${nominationIds.length} season leader(s) of competition ${competitionId}`,
    );
  }

  /** What each player leads, keeping the order of the categories. */
  private byPlayer(
    categories: readonly SeasonLeaderCategory[],
  ): Map<number, SeasonLeaderCategory[]> {
    const led = new Map<number, SeasonLeaderCategory[]>();
    for (const category of categories) {
      for (const playerId of category.playerIds) {
        led.set(playerId, [...(led.get(playerId) ?? []), category]);
      }
    }
    return led;
  }
}
