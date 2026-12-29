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

/** Whether every due competition was dealt with (`done`) or some were not. */
export type LeaderNominationsOutcome = 'done' | 'failed';

/**
 * Nominates, in the bot's own name, the players who lead a competition's
 * statistics once its grace period has started. Each competition is dealt with
 * once, also when nobody leads anything.
 *
 * Storing and posting are apart, so the caller can announce the grace period in
 * between and slow Discord calls do not hold up the stages. What is still to be
 * posted or reported is kept in memory, so stopping the process loses it; the
 * nominations themselves stand.
 */
@Injectable()
export class SeasonLeaderNominationsService {
  private readonly logger = new Logger(SeasonLeaderNominationsService.name);
  private readonly unpostedNominationIds: number[] = [];
  private readonly unsentReports: string[] = [];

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
   * and stays due, and does not stop the others.
   */
  async nominateDue(now: Date): Promise<LeaderNominationsOutcome> {
    let outcome: LeaderNominationsOutcome = 'done';
    for (const competitionId of await this.records.due()) {
      try {
        await this.nominateFor(competitionId, now);
      } catch (error) {
        outcome = 'failed';
        this.errorLog.logError(
          this.logger,
          `Failed to nominate the season leaders of competition ${competitionId}`,
          error,
        );
        this.unsentReports.push(
          `The bot failed to nominate the season leaders of competition ${competitionId}. It tries again in a few minutes, and voting does not start before it succeeds; see the logs.`,
        );
      }
    }
    return outcome;
  }

  /**
   * Reports the failures and posts the nominations that are waiting, one by
   * one. Each is taken off its list first, so overlapping calls send nothing
   * twice.
   */
  async sendPending(): Promise<void> {
    for (
      let line = this.unsentReports.shift();
      line !== undefined;
      line = this.unsentReports.shift()
    ) {
      await this.failures.report(line);
    }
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

  private async nominateFor(competitionId: number, at: Date): Promise<void> {
    const led = this.byPlayer(await this.seasonLeaders.find(competitionId));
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
