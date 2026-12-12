import { DB, DbModule } from '@blood-bowl-tracker/db';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { DiscordClientModule } from '@blood-bowl-tracker/discord-client';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { DiscordBotConfigModule } from '../discord-bot-config.module';
import { BountySettlementModule } from './bounty-settlement.module';
import { BountySettlementSubscriberService } from './bounty-settlement-subscriber.service';

/**
 * Compiles the real `BountySettlementModule` — and through it the real
 * `BountyAnnouncementsModule`, `InsightsModule` and bounty storage and query
 * modules — with the real config and Discord client modules (per CLAUDE.md's
 * module-composition exception), to verify the subscriber's wiring. Only the
 * database is mocked.
 */
describe('BountySettlementModule', () => {
  it('resolves the subscriber with its dependencies wired', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        DiscordBotConfigModule,
        DbModule.forRootAsync({ useFactory: () => 'unused' }),
        DiscordClientModule.forRoot({ token: 'test-token' }),
        BountySettlementModule,
      ],
    })
      .overrideProvider(DB)
      .useValue(mockDb().db)
      .compile();

    expect(moduleRef.get(BountySettlementSubscriberService)).toBeInstanceOf(
      BountySettlementSubscriberService,
    );
  });
});
