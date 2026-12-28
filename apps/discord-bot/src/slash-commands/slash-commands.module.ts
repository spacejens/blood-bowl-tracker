import {
  AdvancementsQueriesModule,
  BountiesQueriesModule,
  TrophiesQueriesModule,
  TrophyAwardsQueriesModule,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';

import { BountyGuildWarmupService } from '../deepdive/facts/bounty-guild-warmup.service';
import { CoachDeepdiveService } from '../deepdive/facts/coach-deepdive.service';
import { CoachRecentTeamsSectionService } from '../deepdive/facts/coach-recent-teams-section.service';
import { CoachTrophiesSectionService } from '../deepdive/facts/coach-trophies-section.service';
import { CompetitionDeepdiveService } from '../deepdive/facts/competition-deepdive.service';
import { CompetitionGroupDeepdiveService } from '../deepdive/facts/competition-group-deepdive.service';
import { CompetitionTypeLabelService } from '../deepdive/facts/competition-type-label.service';
import { EraDeepdiveService } from '../deepdive/facts/era-deepdive.service';
import { LeagueDeepdiveService } from '../deepdive/facts/league-deepdive.service';
import { PlayerBountyLineService } from '../deepdive/facts/player-bounty-line.service';
import { PlayerBountySectionService } from '../deepdive/facts/player-bounty-section.service';
import { PlayerDeepdiveService } from '../deepdive/facts/player-deepdive.service';
import { PlayerKeywordsSectionService } from '../deepdive/facts/player-keywords-section.service';
import { PlayerKillsSectionService } from '../deepdive/facts/player-kills-section.service';
import { PlayerLastingInjuriesLineService } from '../deepdive/facts/player-lasting-injuries-line.service';
import { PlayerSkillPricingService } from '../deepdive/facts/player-skill-pricing.service';
import { PlayerSkillsSectionService } from '../deepdive/facts/player-skills-section.service';
import { PlayerSppSectionService } from '../deepdive/facts/player-spp-section.service';
import { PlayerStatusConflictReporterService } from '../deepdive/facts/player-status-conflict-reporter.service';
import { PlayerStatusLineService } from '../deepdive/facts/player-status-line.service';
import { PositionCharacteristicsLineFormatterService } from '../deepdive/facts/position-characteristics-line-formatter.service';
import { PositionDeepdiveService } from '../deepdive/facts/position-deepdive.service';
import { PositionKeywordsSectionService } from '../deepdive/facts/position-keywords-section.service';
import { PositionStatLineService } from '../deepdive/facts/position-stat-line.service';
import { RaceDeepdiveService } from '../deepdive/facts/race-deepdive.service';
import { StarPlayerDeepdiveService } from '../deepdive/facts/star-player-deepdive.service';
import { TeamDeepdiveService } from '../deepdive/facts/team-deepdive.service';
import { TrophyDeepdiveService } from '../deepdive/facts/trophy-deepdive.service';
import { UnspentSppLineService } from '../deepdive/facts/unspent-spp-line.service';
import { InsightsModule } from '../insights/insights.module';
import { TpLinksModule } from '../tp-links/tp-links.module';
import { AdminModule } from './admin/admin.module';
import { AutocompleteChoiceLabelService } from './autocomplete-choice-label.service';
import { BountyModule } from './bounty/bounty.module';
import { DebugModule } from './debug/debug.module';
import { DeepdiveAutocompleteService } from './deepdive-autocomplete.service';
import { DeepdiveCommandService } from './deepdive-command.service';
import { DeepdiveTargetResolverService } from './deepdive-target-resolver.service';
import { InsightsCommandService } from './insights-command.service';
import { NominationCommandsModule } from './nomination/nomination-commands.module';
import { OnThisDateCommandService } from './on-this-date-command.service';
import { SlashCommandRegistryModule } from './slash-command-registry.module';

@Module({
  // InsightsModule re-exports the game-data modules the other deepdives need;
  // trophies (TrophiesQueriesModule), trophy awards
  // (TrophyAwardsQueriesModule), bounties (BountiesQueriesModule, for the
  // player deepdive's bounty line) and advancements
  // (AdvancementsQueriesModule, for the player deepdive's unspent SPP,
  // characteristic increases and its era's advancement pricing model) are
  // needed here but not by insights, so they are imported directly rather than
  // widening the insights surface. Competition groups arrive transitively
  // through InsightsModule (it needs CompetitionGroupsQueriesService itself,
  // for the competitionGroups.list fact).
  // PlayerRowButtonService and PlayerKillerInfoFormatterService also arrive
  // transitively through InsightsModule, which provides and exports both for
  // its own on-this-date insight, so neither is redeclared here.
  // DebugModule supplies the debug-prefixed commands (/debuginteractions,
  // /debugtopusers, /debugfilterusage, /debugincompleteimport) and their own
  // dependencies, including DiscordBotUsageModule.
  // AdminModule supplies /importtp and /givenupevents and their own
  // dependencies, including packages/import-tp-server.
  // BountyModule supplies the admin-role bounty commands (/addbounty,
  // /editbounty, /removebounty) and their own dependencies.
  // NominationCommandsModule supplies the nomination commands (/nominate,
  // /nominations, /removenomination and the admin-role /opennominations) and
  // their own dependencies.
  // SlashCommandRegistryModule supplies the shared SlashCommandRegistryService
  // singleton that the command services of this module, DebugModule,
  // AdminModule, BountyModule and NominationCommandsModule register against -
  // see that module's doc comment for why it is pulled out rather than provided
  // directly here.
  // TpLinksModule supplies the deepdives' Show in TP links.
  // ClockService also arrives transitively through InsightsModule's exports.
  // ErrorLogService is dependency-free and provided here for the player
  // status conflict reporter and the player deepdive that calls it.
  imports: [
    InsightsModule,
    TrophiesQueriesModule,
    TrophyAwardsQueriesModule,
    BountiesQueriesModule,
    AdvancementsQueriesModule,
    DebugModule,
    AdminModule,
    BountyModule,
    NominationCommandsModule,
    SlashCommandRegistryModule,
    TpLinksModule,
  ],
  providers: [
    InsightsCommandService,
    OnThisDateCommandService,
    AutocompleteChoiceLabelService,
    DeepdiveAutocompleteService,
    DeepdiveCommandService,
    DeepdiveTargetResolverService,
    CoachDeepdiveService,
    CoachRecentTeamsSectionService,
    CoachTrophiesSectionService,
    TeamDeepdiveService,
    RaceDeepdiveService,
    PositionCharacteristicsLineFormatterService,
    PositionStatLineService,
    PositionKeywordsSectionService,
    PositionDeepdiveService,
    PlayerDeepdiveService,
    StarPlayerDeepdiveService,
    PlayerKillsSectionService,
    PlayerSkillPricingService,
    PlayerSkillsSectionService,
    PlayerKeywordsSectionService,
    PlayerStatusLineService,
    PlayerLastingInjuriesLineService,
    BountyGuildWarmupService,
    PlayerBountyLineService,
    PlayerBountySectionService,
    CompetitionTypeLabelService,
    PlayerSppSectionService,
    UnspentSppLineService,
    PlayerStatusConflictReporterService,
    ErrorLogService,
    CompetitionDeepdiveService,
    CompetitionGroupDeepdiveService,
    EraDeepdiveService,
    TrophyDeepdiveService,
    LeagueDeepdiveService,
  ],
  exports: [InsightsCommandService, SlashCommandRegistryModule],
})
export class SlashCommandsModule {}
