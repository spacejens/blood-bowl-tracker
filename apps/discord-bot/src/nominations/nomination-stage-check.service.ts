import { NominationStagesService } from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { ClockService } from '../shared/clock.service';

/**
 * Moves competitions on to their next nomination stage when due. Run by the
 * clock and after each live import; a failure is logged, never thrown, so it
 * cannot fail either.
 */
@Injectable()
export class NominationStageCheckService implements OnModuleInit {
  private readonly logger = new Logger(NominationStageCheckService.name);

  constructor(
    private readonly stages: NominationStagesService,
    private readonly config: DiscordBotConfigService,
    private readonly clock: ClockService,
    private readonly errorLog: ErrorLogService,
  ) {}

  onModuleInit(): void {
    // Read the setting now, so an invalid one fails startup rather than
    // every check.
    this.config.getNominationGracePeriodHours();
  }

  async check(): Promise<void> {
    try {
      const { graceStarted, votingStarted } = await this.stages.advance({
        now: this.clock.now(),
        gracePeriodHours: this.config.getNominationGracePeriodHours(),
      });
      if (graceStarted.length > 0) {
        this.logger.log(
          `Nomination grace period started for competition(s) ${graceStarted.join(', ')}`,
        );
      }
      if (votingStarted.length > 0) {
        this.logger.log(
          `Nominations closed for competition(s) ${votingStarted.join(', ')}`,
        );
      }
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        'Failed to check nomination stages',
        error,
      );
    }
  }
}
