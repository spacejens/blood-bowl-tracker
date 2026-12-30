import type { ClosedVote } from '@blood-bowl-tracker/game-data';
import { NominationVoteClosingService } from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { NominationDebugReporterService } from './nomination-debug-reporter.service';

/** Whether every due round was closed, or some should be tried again. */
export type ClosingOutcome = 'done' | 'failed';

/**
 * Ends the rounds of voting that are due and tells admins, in the debug
 * channel, when one ended without an award from the vote. A round that fails
 * to close does not hold up the others.
 */
@Injectable()
export class NominationVoteCloserService {
  private readonly logger = new Logger(NominationVoteCloserService.name);

  constructor(
    private readonly closing: NominationVoteClosingService,
    private readonly reporter: NominationDebugReporterService,
    private readonly errorLog: ErrorLogService,
  ) {}

  /** Rejects only when the due rounds cannot be read. */
  async closeDue(now: Date): Promise<ClosingOutcome> {
    let outcome: ClosingOutcome = 'done';
    for (const competitionId of await this.closing.dueCompetitionIds(now)) {
      try {
        const closed = await this.closing.close(competitionId, now);
        if (closed !== undefined) {
          await this.tell(competitionId, closed);
        }
      } catch (error) {
        outcome = 'failed';
        this.errorLog.logError(
          this.logger,
          `Failed to close the Season MVP vote for competition ${competitionId}`,
          error,
        );
      }
    }
    return outcome;
  }

  private async tell(competitionId: number, closed: ClosedVote): Promise<void> {
    const { competitionName } = closed;
    const vote = `Season MVP vote for competition ${competitionId}`;
    switch (closed.outcome) {
      case 'awarded':
        this.logger.log(`${vote} awarded to ${closed.playerNames.join(', ')}`);
        return;
      case 'revote':
        this.logger.log(
          `${vote} tied between ${closed.playerNames.join(', ')}; a re-vote follows`,
        );
        return;
      case 'no_votes':
        return this.reporter.report(
          `Nobody voted for the Season MVP of ${competitionName}, so nobody was awarded. A manual import batch can still award it.`,
        );
      case 'no_candidates':
        return this.reporter.report(
          `The Season MVP vote of ${competitionName} has no nominated players left, so nobody was awarded. A manual import batch can still award it.`,
        );
      case 'already_awarded':
        return this.reporter.report(
          `The Season MVP of ${competitionName} had already been awarded, so its vote ended without adding an award.`,
        );
    }
  }
}
