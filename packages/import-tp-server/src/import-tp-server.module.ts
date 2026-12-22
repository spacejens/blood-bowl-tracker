import {
  ErasModule,
  ExternalSystemsModule,
  MatchesModule,
  RacesModule,
  SppModule,
  TrophyAwardsModule,
} from '@blood-bowl-tracker/game-data';
import { ImportSharedModule } from '@blood-bowl-tracker/import-shared';
import { ParseTpModule } from '@blood-bowl-tracker/parse-tp';
import { ScrapeTpModule } from '@blood-bowl-tracker/scrape-tp';
import { TpPathsModule } from '@blood-bowl-tracker/tp-paths';
import { Module } from '@nestjs/common';

import { TpCompetitionModule } from './competition/tp-competition.module';
import { TpAwardsFetchService } from './live/tp-awards-fetch.service';
import { TpBracketFetchService } from './live/tp-bracket-fetch.service';
import { TpCompetitionMatchesBackfillService } from './live/tp-competition-matches-backfill.service';
import { TpCompetitionParticipantsBackfillService } from './live/tp-competition-participants-backfill.service';
import { TpEraResolutionService } from './live/tp-era-resolution.service';
import { TpExtraTrophyAwardsService } from './live/tp-extra-trophy-awards.service';
import { TpFetchCompetitionImportService } from './live/tp-fetch-competition-import.service';
import { TpFetchMatchImportService } from './live/tp-fetch-match-import.service';
import { TpFetchMatchTeamsImportService } from './live/tp-fetch-match-teams-import.service';
import { TpFetchOfficialTeamsImportService } from './live/tp-fetch-official-teams-import.service';
import { TpFetchTeamImportService } from './live/tp-fetch-team-import.service';
import { TpInscriptionsFetchService } from './live/tp-inscriptions-fetch.service';
import { TpMatchDataImportService } from './live/tp-match-data-import.service';
import { TpMatchEventsImportedService } from './live/tp-match-events-imported.service';
import { TpMatchFetchService } from './live/tp-match-fetch.service';
import { TpOfficialTeamsFetchService } from './live/tp-official-teams-fetch.service';
import { TpPlannedMatchesImportService } from './live/tp-planned-matches-import.service';
import { TpPlayerSppFactsService } from './live/tp-player-spp-facts.service';
import { TpRequestFetchService } from './live/tp-request-fetch.service';
import { TpRosterFetchService } from './live/tp-roster-fetch.service';
import { TpSppAdjustmentsService } from './live/tp-spp-adjustments.service';
import { TpMatchModule } from './match/tp-match.module';
import { TpOfficialTeamsModule } from './official-teams/tp-official-teams.module';
import { TpRosterModule } from './roster/tp-roster.module';

/**
 * Server-side TP import. Its live entry points fetch one roster; one match,
 * completed or (when asked to) planned, with its teams and competition; both
 * teams of one match in any state; one competition with its registered teams
 * and trophy awards; or TP's official team list for every rules set. Each is
 * fetched from TP's API and imported in-process through TpRosterModule,
 * TpMatchModule, TpCompetitionModule and TpOfficialTeamsModule. Live
 * match and competition imports finish by settling their players' SPP
 * through game-data's SppModule. The importing app provides
 * TP_CONNECTION_PROVIDER from a `@Global()` module and packages/db's
 * `DB`.
 */
@Module({
  imports: [
    ParseTpModule,
    ScrapeTpModule,
    ImportSharedModule,
    TpPathsModule,
    TpRosterModule,
    TpMatchModule,
    ErasModule,
    ExternalSystemsModule,
    MatchesModule,
    RacesModule,
    SppModule,
    TrophyAwardsModule,
    TpCompetitionModule,
    TpOfficialTeamsModule,
  ],
  providers: [
    TpRequestFetchService,
    TpRosterFetchService,
    TpEraResolutionService,
    TpFetchTeamImportService,
    TpPlayerSppFactsService,
    TpSppAdjustmentsService,
    TpMatchFetchService,
    TpMatchDataImportService,
    TpMatchEventsImportedService,
    TpCompetitionMatchesBackfillService,
    TpBracketFetchService,
    TpFetchMatchImportService,
    TpFetchMatchTeamsImportService,
    TpAwardsFetchService,
    TpInscriptionsFetchService,
    TpCompetitionParticipantsBackfillService,
    TpExtraTrophyAwardsService,
    TpFetchCompetitionImportService,
    TpOfficialTeamsFetchService,
    TpFetchOfficialTeamsImportService,
    TpPlannedMatchesImportService,
  ],
  exports: [
    TpFetchTeamImportService,
    TpFetchMatchImportService,
    TpFetchMatchTeamsImportService,
    TpFetchCompetitionImportService,
    TpFetchOfficialTeamsImportService,
  ],
})
export class ImportTpServerModule {}
