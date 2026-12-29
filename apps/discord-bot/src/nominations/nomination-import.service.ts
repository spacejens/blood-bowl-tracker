import { TP_EXTERNAL_SYSTEM } from '@blood-bowl-tracker/domain-enums';
import {
  CompetitionsService,
  ExternalSystemsService,
  NominationStagesService,
} from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { BotMatchNominationsService } from './bot-match-nominations.service';
import { NominationStageCheckService } from './nomination-stage-check.service';

/**
 * What a live TP import means for nominations: opens the imported competition
 * if it is due, nominates players for what they did in the matches the import
 * newly recorded as played, then checks every competition's stage, since the
 * import may have brought a final or bronze match. The check comes last, so a
 * final's own feats are nominated before its grace period can start or end.
 * Never rejects, so it cannot fail the import. Only the bot's live imports
 * call it, once finished; bulk imports open and nominate nothing.
 */
@Injectable()
export class NominationImportService {
  private readonly logger = new Logger(NominationImportService.name);

  constructor(
    private readonly externalSystems: ExternalSystemsService,
    private readonly competitions: CompetitionsService,
    private readonly stages: NominationStagesService,
    private readonly botNominations: BotMatchNominationsService,
    private readonly stageCheck: NominationStageCheckService,
    private readonly errorLog: ErrorLogService,
  ) {}

  /**
   * `tournamentSlug` is undefined for an import that names no competition.
   * `matchIds` are the matches to nominate from, as database ids.
   */
  async afterImport(
    tournamentSlug: string | undefined,
    matchIds: readonly number[],
  ): Promise<void> {
    if (tournamentSlug !== undefined) {
      await this.openIfDue(tournamentSlug);
    }
    await this.botNominations.nominateFrom(matchIds);
    await this.stageCheck.check();
  }

  private async openIfDue(tournamentSlug: string): Promise<void> {
    try {
      // Every TP competition import records the slug as a TP external id.
      // ExternalSystemsService has no lookup that does not create, and the
      // import creates the same row anyway.
      const { system } = await this.externalSystems.upsert(TP_EXTERNAL_SYSTEM);
      const competition = await this.competitions.resolve({
        externalSystemId: system.id,
        externalId: tournamentSlug,
      });
      if (
        competition.found &&
        (await this.stages.openAfterImport(competition.id))
      ) {
        this.logger.log(`Opened nominations for competition ${competition.id}`);
      }
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to open nominations after importing ${tournamentSlug}`,
        error,
      );
    }
  }
}
