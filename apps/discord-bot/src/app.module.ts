import { ApiServerModule } from '@blood-bowl-tracker/api-server';
import { AdvisoryLockModule, DbModule } from '@blood-bowl-tracker/db';
import { DiscordClientModule } from '@blood-bowl-tracker/discord-client';
import { ErasModule } from '@blood-bowl-tracker/game-data';
import {
  GameEventDispatchModule,
  GameEventsModule,
} from '@blood-bowl-tracker/game-events';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';

import { AppController } from './app.controller';
import { AppService } from './app.service';
import { BountiesChannelCheckService } from './bounty-announcements/bounties-channel-check.service';
import { BountySettlementModule } from './bounty-settlement/bounty-settlement.module';
import { BountySettlementSubscriberService } from './bounty-settlement/bounty-settlement-subscriber.service';
import { ConfiguredChannelCheckService } from './configured-channel-check.service';
import { DefaultLeagueCheckService } from './default-league-check.service';
import { DeploymentInfoService } from './deployment-info.service';
import { DiscordBotConfigModule } from './discord-bot-config.module';
import { DiscordBotConfigService } from './discord-bot-config.service';
import { EraEndClockService } from './game-events/era-end-clock.service';
import { GameEventPollingService } from './game-events/game-event-polling.service';
import { GameEventPruningClockService } from './game-events/game-event-pruning-clock.service';
import { GameEventsDebugReporterService } from './game-events/game-events-debug-reporter.service';
import { InsightsModule } from './insights/insights.module';
import { RandomInsightsSchedulerService } from './insights/random-insights-scheduler.service';
import { LeaderElectionService } from './leader-election/leader-election.service';
import { ProcessExitService } from './leader-election/process-exit.service';
import { SleepService } from './leader-election/sleep.service';
import { NominationStageClockService } from './nominations/nomination-stage-clock.service';
import { NominationVoteModule } from './nominations/nomination-vote.module';
import { NominationsModule } from './nominations/nominations.module';
import { NominationsChannelCheckService } from './nominations/nominations-channel-check.service';
import { ClockService } from './shared/clock.service';
import { ShutdownDrainService } from './shutdown-drain.service';
import { SlashCommandsModule } from './slash-commands/slash-commands.module';
import { StartupNotifierService } from './startup-notifier.service';
import { TpConnectionModule } from './tp-connection.module';
import { TpFeedModule } from './tp-feed/tp-feed.module';
import { TpImportModule } from './tp-import/tp-import.module';
import { UsageRecordingModule } from './usage/usage-recording.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    DiscordBotConfigModule,
    TpConnectionModule,
    DbModule.forRootAsync({
      useFactory: (config: DiscordBotConfigService) => config.getDatabaseUrl(),
      inject: [DiscordBotConfigService],
    }),
    AdvisoryLockModule.forRootAsync({
      useFactory: (config: DiscordBotConfigService) => config.getDatabaseUrl(),
      inject: [DiscordBotConfigService],
    }),
    ApiServerModule,
    DiscordClientModule.forRootAsync({
      useFactory: (config: DiscordBotConfigService) =>
        config.getDiscordBotToken(),
      useDebugRoleIdFactory: (config: DiscordBotConfigService) =>
        config.getDebugCommandDiscordRoleId(),
      useAdminRoleIdFactory: (config: DiscordBotConfigService) =>
        config.getAdminCommandDiscordRoleId(),
      inject: [DiscordBotConfigService],
    }),
    ErasModule,
    GameEventsModule,
    GameEventDispatchModule.register({
      imports: [BountySettlementModule],
      subscribers: [BountySettlementSubscriberService],
      poisonReporter: GameEventsDebugReporterService,
    }),
    InsightsModule,
    NominationsModule,
    NominationVoteModule,
    SlashCommandsModule,
    TpFeedModule,
    TpImportModule,
    UsageRecordingModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    DeploymentInfoService,
    StartupNotifierService,
    ConfiguredChannelCheckService,
    BountiesChannelCheckService,
    NominationsChannelCheckService,
    DefaultLeagueCheckService,
    RandomInsightsSchedulerService,
    GameEventPollingService,
    EraEndClockService,
    GameEventPruningClockService,
    NominationStageClockService,
    ClockService,
    ProcessExitService,
    SleepService,
    LeaderElectionService,
    ErrorLogService,
    ShutdownDrainService,
  ],
})
export class AppModule {}
