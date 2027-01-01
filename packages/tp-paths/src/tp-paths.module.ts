import { Module } from '@nestjs/common';

import { TpMatchPathsService } from './tp-match-paths.service';
import { TpOfficialTeamsPathsService } from './tp-official-teams-paths.service';
import { TpPageClassifierService } from './tp-page-classifier.service';
import { TpRosterPathsService } from './tp-roster-paths.service';
import { TpTournamentPathsService } from './tp-tournament-paths.service';
import { TpUuidSpellingService } from './tp-uuid-spelling.service';

/**
 * TP's URL paths, as TP's own frontend requests them, and the reverse: which
 * kind of TP page a URL points to. Pure path building and matching with no
 * I/O, so both a client-only tool (tools/download-tp) and the server-side
 * live import (packages/import-tp-server) can depend on it.
 */
@Module({
  providers: [
    TpMatchPathsService,
    TpOfficialTeamsPathsService,
    TpPageClassifierService,
    TpRosterPathsService,
    TpTournamentPathsService,
    TpUuidSpellingService,
  ],
  exports: [
    TpMatchPathsService,
    TpOfficialTeamsPathsService,
    TpPageClassifierService,
    TpRosterPathsService,
    TpTournamentPathsService,
  ],
})
export class TpPathsModule {}
