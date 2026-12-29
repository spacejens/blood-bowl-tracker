import { DB, DbModule } from '@blood-bowl-tracker/db';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import {
  DiscordClientService,
  MemberRoleAccessService,
} from '@blood-bowl-tracker/discord-client';
import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { DiscordBotConfigModule } from '../discord-bot-config.module';
import { NominationVoteModule } from './nomination-vote.module';

/** Stands in for the app's `DiscordClientModule`. */
@Global()
@Module({
  providers: [
    {
      provide: DiscordClientService,
      useFactory: () => mock<DiscordClientService>(),
    },
    {
      provide: MemberRoleAccessService,
      useFactory: () => mock<MemberRoleAccessService>(),
    },
  ],
  exports: [DiscordClientService, MemberRoleAccessService],
})
class StubDiscordClientModule {}

/** The real module graph, per CLAUDE.md's module-composition exception. */
describe('NominationVoteModule', () => {
  it('registers the voting components when the app starts', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        DiscordBotConfigModule,
        DbModule.forRootAsync({ useFactory: () => 'unused' }),
        StubDiscordClientModule,
        NominationVoteModule,
      ],
    })
      .overrideProvider(DB)
      .useValue(mockDb().db)
      .compile();
    const discordClient = moduleRef.get(DiscordClientService, {
      strict: false,
    });

    await moduleRef.init();

    expect(discordClient.registerButtonHandler).toHaveBeenCalledTimes(2);
    expect(discordClient.registerSelectMenuHandler).toHaveBeenCalledTimes(1);
    await moduleRef.close();
  });
});
