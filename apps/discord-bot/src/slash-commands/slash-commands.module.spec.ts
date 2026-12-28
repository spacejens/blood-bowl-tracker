import { DB, DbModule } from '@blood-bowl-tracker/db';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { DiscordClientModule } from '@blood-bowl-tracker/discord-client';
import { TP_CONNECTION_PROVIDER } from '@blood-bowl-tracker/import-tp-server';
import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { BountyAnnouncementService } from '../bounty-announcements/bounty-announcement.service';
import { CoachDeepdiveService } from '../deepdive/facts/coach-deepdive.service';
import { PlayerDeepdiveService } from '../deepdive/facts/player-deepdive.service';
import { TrophyDeepdiveService } from '../deepdive/facts/trophy-deepdive.service';
import { DiscordBotConfigModule } from '../discord-bot-config.module';
import { stubGameEventDispatchModule } from '../game-events/game-event-dispatch-stub.test-helpers';
import { AutocompleteChoiceLabelService } from './autocomplete-choice-label.service';
import { AddBountyCommandService } from './bounty/add-bounty-command.service';
import { EditBountyCommandService } from './bounty/edit-bounty-command.service';
import { RemoveBountyCommandService } from './bounty/remove-bounty-command.service';
import { DeepdiveCommandService } from './deepdive-command.service';
import { InsightsCommandService } from './insights-command.service';
import { NominateCommandService } from './nomination/nominate-command.service';
import { NominationsCommandService } from './nomination/nominations-command.service';
import { OpenNominationsCommandService } from './nomination/open-nominations-command.service';
import { RemoveNominationCommandService } from './nomination/remove-nomination-command.service';
import { SlashCommandsModule } from './slash-commands.module';

// Stands in for the app's `TpConnectionModule`, whose factory reads the TP
// URLs from environment config that a unit test has no business setting.
@Global()
@Module({
  providers: [
    {
      provide: TP_CONNECTION_PROVIDER,
      useValue: {
        getBackendBaseUrl: () => 'http://tp-backend.test',
        getFrontendBaseUrl: () => 'http://tp-frontend.test',
      },
    },
  ],
  exports: [TP_CONNECTION_PROVIDER],
})
class StubTpConnectionModule {}

/**
 * Compiles the real `SlashCommandsModule` with its real providers (per
 * CLAUDE.md's module-composition exception) to verify the deepdive and insight
 * commands' dependency graph wires together across `game-data` and
 * `game-data-queries`: the deepdive services inject queries services that in
 * turn inject `game-data` services, and a missing module import would
 * otherwise only surface when the bot starts.
 *
 * `DbModule` is imported with its real `DB` provider overridden by a mock
 * chain - the only unavoidable mock, since a real Postgres connection has no
 * place in a unit test.
 */
describe('SlashCommandsModule', () => {
  async function compileModule() {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        DbModule.forRootAsync({ useFactory: () => 'unused' }),
        DiscordBotConfigModule,
        StubTpConnectionModule,
        DiscordClientModule.forRoot({
          token: 'test-token',
          debugRoleId: 'role-1',
        }),
        stubGameEventDispatchModule(),
        SlashCommandsModule,
      ],
    })
      .overrideProvider(DB)
      .useValue(mockDb().db)
      .compile();
    return moduleRef;
  }

  it('resolves the insight and deepdive commands with their dependencies wired', async () => {
    const moduleRef = await compileModule();

    expect(moduleRef.get(InsightsCommandService)).toBeInstanceOf(
      InsightsCommandService,
    );
    expect(moduleRef.get(DeepdiveCommandService)).toBeInstanceOf(
      DeepdiveCommandService,
    );
    expect(moduleRef.get(PlayerDeepdiveService)).toBeInstanceOf(
      PlayerDeepdiveService,
    );
    expect(moduleRef.get(CoachDeepdiveService)).toBeInstanceOf(
      CoachDeepdiveService,
    );
    expect(moduleRef.get(TrophyDeepdiveService)).toBeInstanceOf(
      TrophyDeepdiveService,
    );
    expect(moduleRef.get(AutocompleteChoiceLabelService)).toBeInstanceOf(
      AutocompleteChoiceLabelService,
    );
  });

  it('resolves the bounty admin commands with their dependencies wired', async () => {
    const moduleRef = await compileModule();

    expect(moduleRef.get(AddBountyCommandService)).toBeInstanceOf(
      AddBountyCommandService,
    );
    expect(moduleRef.get(EditBountyCommandService)).toBeInstanceOf(
      EditBountyCommandService,
    );
    expect(moduleRef.get(RemoveBountyCommandService)).toBeInstanceOf(
      RemoveBountyCommandService,
    );
    expect(moduleRef.get(BountyAnnouncementService)).toBeInstanceOf(
      BountyAnnouncementService,
    );
  });

  it('resolves the nomination commands with their dependencies wired', async () => {
    const moduleRef = await compileModule();

    expect(moduleRef.get(NominateCommandService)).toBeInstanceOf(
      NominateCommandService,
    );
    expect(moduleRef.get(NominationsCommandService)).toBeInstanceOf(
      NominationsCommandService,
    );
    expect(moduleRef.get(RemoveNominationCommandService)).toBeInstanceOf(
      RemoveNominationCommandService,
    );

    expect(moduleRef.get(OpenNominationsCommandService)).toBeInstanceOf(
      OpenNominationsCommandService,
    );
  });
});
