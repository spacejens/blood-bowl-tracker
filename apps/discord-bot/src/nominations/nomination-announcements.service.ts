import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import type { DueNominationAnnouncement } from '@blood-bowl-tracker/game-data';
import { NominationAnnouncementRecordsService } from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { DatabaseTimeoutService } from '../database-timeout.service';
import { DiscordBotConfigService } from '../discord-bot-config.service';
import { ClockService } from '../shared/clock.service';
import { NominationAnnouncementMessageService } from './nomination-announcement-message.service';
import { NominationBallotsService } from './nomination-ballots.service';

/**
 * Whether every due message was dealt with, or left to the next active machine
 * by a shutdown (`done`), or some should be tried again (`failed`).
 */
export type AnnouncementsOutcome = 'done' | 'failed';

/**
 * How long a run waits for the one before it. Longer than a send takes even
 * with every retry, so only a run that is stuck is left behind.
 */
const TURN_TIME_LIMIT_MS = 10 * 60 * 1000;

/**
 * Tells the nominations channel when nominations open, when they are about to
 * close and who won the vote. Each message is claimed before it is sent, so
 * concurrent runs never both post it; a process killed in between loses it.
 * One that cannot be sent is released, for a later run to try again. A release
 * that fails is kept in memory, and tried again by the next run; a restart
 * before then loses the message.
 *
 * Each run first brings the voting ballots in line (see
 * `NominationBallotsService`), so ballots share the turns and the shutdown
 * handling.
 *
 * Runs take turns, so none announces a grace period while an earlier one is
 * still sending the same competition's opening. At most one waits its turn.
 *
 * Once shutdown has begun nothing more is claimed, so the next active machine
 * sends what is left, and `settle` lets the shutdown wait for a send already
 * under way.
 *
 * Without a nominations channel a message is claimed all the same, so setting
 * the channel later posts no old announcements.
 */
@Injectable()
export class NominationAnnouncementsService {
  private readonly logger = new Logger(NominationAnnouncementsService.name);
  private readonly inFlight = new Set<Promise<AnnouncementsOutcome>>();
  private readonly unreleased = new Set<DueNominationAnnouncement>();
  /** Settles when the last requested run has ended. */
  private latest: Promise<unknown> = Promise.resolve();
  /** The run still waiting its turn, if any. */
  private waiting: Promise<AnnouncementsOutcome> | undefined;
  private stopping = false;

  constructor(
    private readonly config: DiscordBotConfigService,
    private readonly records: NominationAnnouncementRecordsService,
    private readonly channelMessages: ChannelMessageService,
    private readonly message: NominationAnnouncementMessageService,
    private readonly clock: ClockService,
    private readonly errorLog: ErrorLogService,
    private readonly databaseTimeout: DatabaseTimeoutService,
    private readonly ballots: NominationBallotsService,
  ) {}

  /** Sends every due message. Failures are logged and reported, not thrown. */
  announceDue(): Promise<AnnouncementsOutcome> {
    // A run not yet started reads what is due later, so it serves this too.
    if (this.waiting !== undefined) {
      return this.waiting;
    }
    const run = this.takeTurn(this.latest);
    this.waiting = run;
    // The next run takes its turn however this one ends.
    this.latest = run.catch(() => undefined);
    this.inFlight.add(run);
    const forget = () => {
      this.inFlight.delete(run);
    };
    void run.then(forget, forget);
    return run;
  }

  /** Claims nothing from now on, for the rest of the process's life. */
  stopClaiming(): void {
    this.stopping = true;
  }

  /** Resolves once the runs now in flight have ended; never rejects. */
  async settle(): Promise<void> {
    await Promise.allSettled(this.inFlight);
  }

  // A method, so the compiler does not take the flag to be unchanged across
  // an await.
  private isStopping(): boolean {
    return this.stopping;
  }

  private async takeTurn(
    previous: Promise<unknown>,
  ): Promise<AnnouncementsOutcome> {
    await this.databaseTimeout.run(previous, undefined, TURN_TIME_LIMIT_MS);
    this.waiting = undefined;
    return this.sendDue();
  }

  private async sendDue(): Promise<AnnouncementsOutcome> {
    for (const announcement of this.unreleased) {
      await this.release(announcement);
    }
    // Nothing more will be claimed, so there is nothing to look for.
    if (this.isStopping()) {
      return 'done';
    }
    const ballots = await this.ballots.sync(() => this.isStopping());
    let due: DueNominationAnnouncement[];
    try {
      due = await this.records.due(this.clock.now());
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        'Failed to find due nomination announcements',
        error,
      );
      return 'failed';
    }
    // A message still claimed is not among the due ones, so ask to be run again.
    let outcome: AnnouncementsOutcome =
      this.unreleased.size > 0 || ballots === 'failed' ? 'failed' : 'done';
    for (const announcement of due) {
      if ((await this.announce(announcement)) === 'failed') {
        outcome = 'failed';
      }
    }
    return outcome;
  }

  private async announce(
    announcement: DueNominationAnnouncement,
  ): Promise<AnnouncementsOutcome> {
    const { competitionId } = announcement;
    if (this.isStopping()) {
      this.logLeftForNextMachine(competitionId);
      return 'done';
    }
    try {
      if (!(await this.records.claim(announcement, this.clock.now()))) {
        return 'done';
      }
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to claim the nomination announcement for competition ${competitionId}`,
        error,
      );
      return 'failed';
    }
    const channelId = this.config.getNominationsDiscordChannelId();
    if (channelId === undefined) {
      this.logger.log(
        `Nomination announcement for competition ${competitionId} (${announcement.kind}) recorded as sent without posting: no nominations channel is configured`,
      );
      return 'done';
    }
    // Shutdown may have begun during the claim, leaving too little time to send.
    if (this.isStopping()) {
      await this.release(announcement);
      this.logLeftForNextMachine(competitionId);
      return 'done';
    }
    try {
      await this.channelMessages.postMessage(
        channelId,
        this.message.build(announcement),
        { title: this.message.title(announcement) },
      );
    } catch (error) {
      await this.release(announcement);
      this.errorLog.logError(
        this.logger,
        `Failed to announce nominations for competition ${competitionId} in channel ${channelId}`,
        error,
      );
      return 'failed';
    }
    this.logger.log(
      `Announced nominations for competition ${competitionId} (${announcement.kind})`,
    );
    return 'done';
  }

  private logLeftForNextMachine(competitionId: number): void {
    this.logger.log(
      `Shutting down: the nomination announcement for competition ${competitionId} is left for the next active machine`,
    );
  }

  private async release(
    announcement: DueNominationAnnouncement,
  ): Promise<void> {
    try {
      await this.records.release(announcement);
      this.unreleased.delete(announcement);
    } catch (error) {
      this.unreleased.add(announcement);
      this.errorLog.logError(
        this.logger,
        `Failed to release the nomination announcement for competition ${announcement.competitionId}; the next run tries again`,
        error,
      );
    }
  }
}
