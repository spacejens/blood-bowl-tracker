import { createHash } from 'node:crypto';

import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import type { Ballot, BallotMessage } from '@blood-bowl-tracker/game-data';
import { NominationBallotRecordsService } from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';
import type { RESTPostAPIChannelMessageJSONBody } from 'discord.js';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { ClockService } from '../shared/clock.service';
import type { BallotReading } from './nomination-ballot-content.service';
import { NominationBallotContentService } from './nomination-ballot-content.service';
import type { BallotEnding } from './nomination-ballot-message.service';
import { NominationBallotMessageService } from './nomination-ballot-message.service';
import { NominationDebugReporterService } from './nomination-debug-reporter.service';

/** Whether every ballot is in line, or some should be tried again. */
export type BallotsOutcome = 'done' | 'failed';

const MS_PER_HOUR = 60 * 60 * 1000;

/** One ballot being worked on. */
interface BallotJob extends BallotReading {
  ballot: Ballot;
  channelId: string;
  shouldStop: () => boolean;
}

/** Where a ballot's posting goes on from, and how the ballot ends. */
interface PostingPlan {
  standing: readonly BallotMessage[];
  ending: () => BallotEnding;
}

/** What posting did; without `ending` it was cut short by a shutdown. */
interface PostingResult {
  posted: BallotMessage[];
  ending: BallotEnding | undefined;
}

/** Posting failed after some parts were posted. */
class BallotPostingError extends Error {
  constructor(
    readonly posted: BallotMessage[],
    cause: unknown,
  ) {
    super('Posting a ballot failed partway', { cause });
  }
}

/**
 * Keeps the ballots in the nominations channel in line with what is stored:
 * posts the ballot of a round about to start, edits it when a nomination is
 * removed, and marks it once the round is over. Each run compares the stored
 * content hashes of every ballot with what it should show, so whatever a
 * failure or restart left undone is done by the next run. The messages
 * themselves are not read, so one deleted by hand goes unnoticed until its
 * content changes.
 *
 * A round starts, with its deadline, only once its ballot is posted in full. A
 * ballot that cannot be is taken down and posted from the start by a later run.
 * A round without candidates gets no ballot and does not start.
 *
 * A failed lookup of links to TP holds up neither the ballot nor its round: the
 * ballot goes without those links, and the outcome is `failed` so that a run
 * soon restores them. Until then the ballot of a finished round stays open.
 *
 * `NominationAnnouncementsService`, which calls this, takes turns. Should two
 * runs overlap all the same, only one can store a given part, and the other
 * deletes its copy. A process killed between posting a part and storing it
 * leaves that message behind.
 */
@Injectable()
export class NominationBallotsService {
  private readonly logger = new Logger(NominationBallotsService.name);
  private missingChannelReported = false;

  constructor(
    private readonly config: DiscordBotConfigService,
    private readonly records: NominationBallotRecordsService,
    private readonly content: NominationBallotContentService,
    private readonly messages: NominationBallotMessageService,
    private readonly channelMessages: ChannelMessageService,
    private readonly clock: ClockService,
    private readonly reporter: NominationDebugReporterService,
    private readonly errorLog: ErrorLogService,
  ) {}

  /**
   * Never rejects: failures are logged and reported. `shouldStop` turns true
   * when the bot shuts down; the next active machine does what is left.
   */
  async sync(shouldStop: () => boolean): Promise<BallotsOutcome> {
    let ballots: Ballot[];
    try {
      ballots = await this.records.list();
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        'Failed to read the voting ballots',
        error,
      );
      return 'failed';
    }
    const channelId = this.config.getNominationsDiscordChannelId();
    if (channelId === undefined) {
      await this.reportMissingChannel(ballots);
      return 'done';
    }
    let outcome: BallotsOutcome = 'done';
    for (const ballot of ballots) {
      if (shouldStop()) {
        break;
      }
      try {
        const reading = await this.content.read(ballot);
        if (reading.tpLookupFailed) {
          // Logged by the lookup. Trying again soon restores the links.
          outcome = 'failed';
        }
        await this.syncOne({ ballot, ...reading, channelId, shouldStop });
      } catch (error) {
        outcome = 'failed';
        this.errorLog.logError(
          this.logger,
          `Failed to update the ${ballot.round} ballot for competition ${ballot.competitionId} in channel ${channelId}`,
          error instanceof BallotPostingError ? error.cause : error,
        );
      }
    }
    return outcome;
  }

  private async syncOne(job: BallotJob): Promise<void> {
    switch (job.ballot.status) {
      case 'pending':
        return this.postAndStart(job);
      case 'running':
        return this.updateRunning(job, job.ballot.endsAt);
      case 'over':
        return this.close(job);
    }
  }

  private async postAndStart(job: BallotJob): Promise<void> {
    const { ballot, channelId } = job;
    await this.takeDown(channelId, ballot.messages);
    // A round nobody can be voted for in is not opened: closing it gives up.
    if (job.content.candidates.length === 0) {
      return;
    }
    let result: PostingResult;
    try {
      result = await this.postRest(job, {
        standing: [],
        ending: () => ({
          status: 'running',
          endsAt: this.deadlineFromNow(ballot),
        }),
      });
    } catch (error) {
      if (error instanceof BallotPostingError) {
        await this.takeDownUnfinished(job, error.posted);
      }
      throw error;
    }
    if (result.ending?.status !== 'running') {
      return;
    }
    const { endsAt } = result.ending;
    if (!(await this.records.start(ballot, endsAt))) {
      // The round moved on meanwhile. The next run, soon after a failure,
      // brings what was posted in line with that.
      throw new Error('The round was no longer waiting for its ballot');
    }
    this.logger.log(
      `Posted the ${ballot.round} ballot for competition ${ballot.competitionId}; voting ends ${endsAt.toISOString()}`,
    );
  }

  private async updateRunning(job: BallotJob, endsAt: Date): Promise<void> {
    const { ballot, content, channelId, shouldStop } = job;
    const running: BallotEnding = { status: 'running', endsAt };
    const wanted = this.messages.build(content, running);
    const ending = () => running;
    // A gap is left when two runs overlapped on the same ballot.
    const hasGap = ballot.messages.some(
      (message, index) => message.position !== index,
    );
    if (hasGap || !(await this.editChanged(job, wanted))) {
      if (shouldStop()) {
        return;
      }
      // Posting only the missing part would put the parts out of order.
      await this.takeDown(channelId, ballot.messages);
      await this.postRest(job, { standing: [], ending });
      return;
    }
    await this.postRest(job, {
      standing: ballot.messages.slice(0, wanted.length),
      ending,
    });
  }

  private async close(job: BallotJob): Promise<void> {
    const over: BallotEnding = { status: 'over' };
    const intact = await this.editChanged(
      job,
      this.messages.build(job.content, over),
    );
    // Restored links, or a layout that changed since it was posted, can need
    // more parts than it has. One that lost a part by hand gets no new ones.
    if (intact && job.ballot.messages.length > 0) {
      const { ending } = await this.postRest(job, {
        standing: job.ballot.messages,
        ending: () => over,
      });
      if (ending === undefined) {
        return;
      }
    }
    // A closed ballot is never edited again, so its links must be there first.
    if (!job.tpLookupFailed) {
      await this.records.markClosed(job.ballot, this.clock.now());
    }
  }

  /**
   * Edits the messages that show something else than `wanted` and deletes those
   * beyond it. False when a message turned out to have been deleted: a running
   * ballot is then to be posted again. A finished ballot just loses the
   * message, once no further check is needed to restore links.
   */
  private async editChanged(
    { ballot, channelId, tpLookupFailed }: BallotJob,
    wanted: readonly RESTPostAPIChannelMessageJSONBody[],
  ): Promise<boolean> {
    const location = this.postLocation(ballot.messages);
    // Before adding to a finished ballot, every part is edited, changed or
    // not: posting into a deleted forum post would fail on every run.
    const verify =
      ballot.status === 'over' &&
      wanted.length > (ballot.messages.at(-1)?.position ?? -1) + 1;
    const surplus: BallotMessage[] = [];
    const gone: BallotMessage[] = [];
    for (const message of ballot.messages) {
      const body = wanted[message.position];
      if (body === undefined) {
        surplus.push(message);
        continue;
      }
      const contentHash = this.hash(body);
      if (contentHash === message.contentHash && !verify) {
        continue;
      }
      const edited = await this.channelMessages.editMessage(
        { channelId, messageId: message.discordMessageId, ...location },
        body,
      );
      if (edited) {
        await this.records.setContentHash(message.id, contentHash);
      } else if (ballot.status === 'over') {
        gone.push(message);
      } else {
        return false;
      }
    }
    // Together, so they go from the end and a failure leaves no gap.
    await this.takeDown(channelId, surplus, location.postId);
    // Only now: the first message's id is needed to find the others in a
    // forum post, also in a later run if an edit above or a TP lookup failed.
    if (!tpLookupFailed) {
      for (const { id } of gone.toReversed()) {
        await this.records.markRemoved(id, this.clock.now());
      }
    }
    return gone.length === 0;
  }

  /**
   * Posts the parts after those standing. The ballot is laid out anew for each
   * part, so the last one, which names the deadline, counts from when it is
   * posted.
   */
  private async postRest(
    { ballot, content, channelId, shouldStop }: BallotJob,
    { standing, ending }: PostingPlan,
  ): Promise<PostingResult> {
    const posted: BallotMessage[] = [];
    const title = this.messages.title(ballot);
    let shown = ending();
    for (let position = (standing.at(-1)?.position ?? -1) + 1; ; position++) {
      const candidate = ending();
      const body = this.messages.build(content, candidate).at(position);
      if (body === undefined) {
        return { posted, ending: shown };
      }
      if (shouldStop()) {
        return { posted, ending: undefined };
      }
      shown = candidate;
      const location = this.postLocation([...standing, ...posted]);
      try {
        const discordMessageId = await this.channelMessages.postMessage(
          channelId,
          body,
          { title, ...location },
        );
        posted.push(
          await this.record(channelId, location.postId, {
            competitionId: ballot.competitionId,
            round: ballot.round,
            position,
            discordMessageId,
            contentHash: this.hash(body),
          }),
        );
      } catch (error) {
        throw new BallotPostingError(posted, error);
      }
    }
  }

  /** Stores a posted message, or deletes it when that is not possible. */
  private async record(
    channelId: string,
    postId: string | undefined,
    message: Parameters<NominationBallotRecordsService['addMessage']>[0],
  ): Promise<BallotMessage> {
    try {
      return await this.records.addMessage(message);
    } catch (error) {
      const { discordMessageId } = message;
      await this.channelMessages
        .deleteMessage(channelId, discordMessageId, postId ?? discordMessageId)
        .catch((deleteError: unknown) => {
          this.errorLog.logError(
            this.logger,
            `Failed to delete ballot message ${discordMessageId} in channel ${channelId}, whose id could not be stored; it stays posted until deleted by hand`,
            deleteError,
          );
        });
      throw error;
    }
  }

  private async takeDownUnfinished(
    { ballot, channelId }: BallotJob,
    posted: readonly BallotMessage[],
  ): Promise<void> {
    try {
      await this.takeDown(channelId, posted);
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to take down the unfinished ${ballot.round} ballot for competition ${ballot.competitionId}; the next check tries again`,
        error,
      );
    }
  }

  /** Deletes messages from the end, so what a failure leaves has no gap. */
  private async takeDown(
    channelId: string,
    messages: readonly BallotMessage[],
    postId = messages[0]?.discordMessageId,
  ): Promise<void> {
    for (const { id, discordMessageId } of messages.toReversed()) {
      await this.channelMessages.deleteMessage(
        channelId,
        discordMessageId,
        postId,
      );
      await this.records.markRemoved(id, this.clock.now());
    }
  }

  /** The first message's id is the forum post the others are in. */
  private postLocation(messages: readonly BallotMessage[]): {
    postId?: string;
  } {
    const [first] = messages;
    return first === undefined ? {} : { postId: first.discordMessageId };
  }

  private deadlineFromNow({ round }: Ballot): Date {
    const hours =
      round === 'revote'
        ? this.config.getNominationRevotePeriodHours()
        : this.config.getNominationVotingPeriodHours();
    return new Date(this.clock.now().getTime() + hours * MS_PER_HOUR);
  }

  private hash(body: RESTPostAPIChannelMessageJSONBody): string {
    return createHash('sha256').update(JSON.stringify(body)).digest('hex');
  }

  /** Once per process: the setting cannot change without a restart. */
  private async reportMissingChannel(ballots: Ballot[]): Promise<void> {
    const waiting = ballots.filter((ballot) => ballot.status === 'pending');
    if (waiting.length === 0 || this.missingChannelReported) {
      return;
    }
    this.missingChannelReported = true;
    await this.reporter.report(
      `Season MVP voting cannot start for ${waiting.map((ballot) => ballot.competitionName).join(', ')}: NOMINATIONS_DISCORD_CHANNEL_ID is not set. Set it and restart the bot to post the ballot.`,
    );
  }
}
