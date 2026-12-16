import { ImportModule } from '@blood-bowl-tracker/import';
import { Module } from '@nestjs/common';

import { BountiesModule } from '../bounties/bounties.module';
import { MatchEventsModule } from '../match-events/match-events.module';
import { MatchesModule } from '../matches/matches.module';
import { SourceModule } from '../source/source.module';
import { BblPlayerReferencesService } from './bbl-player-references.service';
import { BblReferencedPidsService } from './bbl-referenced-pids.service';

/**
 * Imports the modules owning the match-events reader, the trophy reader and
 * the bounty parser. Nest shares one instance of each across the app, so the
 * readers' memoized page walks are reused by the steps that run later.
 */
@Module({
  imports: [
    SourceModule,
    ImportModule,
    MatchesModule,
    MatchEventsModule,
    BountiesModule,
  ],
  providers: [BblReferencedPidsService, BblPlayerReferencesService],
  exports: [BblPlayerReferencesService],
})
export class PlayerReferencesModule {}
