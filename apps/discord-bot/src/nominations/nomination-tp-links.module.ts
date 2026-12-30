import { PlayersQueriesModule } from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { DatabaseTimeoutService } from '../database-timeout.service';
import { TpLinksModule } from '../tp-links/tp-links.module';
import { PlayerRosterUrlsService } from './player-roster-urls.service';

/**
 * What nomination posts and ballots need to link to TP, on its own so each of
 * their modules can import it without the other. Re-exports `TpLinksModule`
 * for the match links and the wording.
 */
@Module({
  imports: [PlayersQueriesModule, TpLinksModule],
  providers: [PlayerRosterUrlsService, DatabaseTimeoutService, ErrorLogService],
  exports: [PlayerRosterUrlsService, TpLinksModule],
})
export class NominationTpLinksModule {}
