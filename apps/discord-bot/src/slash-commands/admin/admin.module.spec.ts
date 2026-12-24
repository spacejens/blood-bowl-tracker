import { DB, DbModule } from '@blood-bowl-tracker/db';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { DiscordClientModule } from '@blood-bowl-tracker/discord-client';
import type { TpConnectionProvider } from '@blood-bowl-tracker/import-tp-server';
import { TP_CONNECTION_PROVIDER } from '@blood-bowl-tracker/import-tp-server';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { DiscordBotConfigModule } from '../../discord-bot-config.module';
import { stubGameEventDispatchModule } from '../../game-events/game-event-dispatch-stub.test-helpers';
import { TpConnectionModule } from '../../tp-connection.module';
import { AdminModule } from './admin.module';
import { GivenUpEventsButtonHandlerService } from './given-up-events-button-handler.service';
import { GivenUpEventsCommandService } from './given-up-events-command.service';
import { ImportTpCommandService } from './import-tp-command.service';

/**
 * Compiles the real `AdminModule` — and through it the real
 * `TpImportModule`, `ImportTpServerModule` and `TpPathsModule` — together
 * with the real `TpConnectionModule` and config module (per CLAUDE.md's
 * module-composition exception), to verify the whole graph wires together:
 * in particular that `TP_CONNECTION_PROVIDER` reaches `ImportTpServerModule`
 * from the app's `@Global()` module. Only the database is mocked. The global
 * game event dispatch module is supplied by `stubGameEventDispatchModule()`,
 * as `AppModule` supplies the real one.
 */
describe('AdminModule', () => {
  it('resolves /importtp and /givenupevents with their dependencies wired', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              TP_FRONTEND_BASE_URL: 'https://tp.example/blood-bowl/',
              TP_BACKEND_BASE_URL: 'https://tp.example/api/',
              TP_SCRAPING_ENABLED: 'true',
            }),
          ],
        }),
        DiscordBotConfigModule,
        TpConnectionModule,
        DbModule.forRootAsync({ useFactory: () => 'unused' }),
        DiscordClientModule.forRoot({ token: 'test-token' }),
        stubGameEventDispatchModule(),
        AdminModule,
      ],
    })
      .overrideProvider(DB)
      .useValue(mockDb().db)
      .compile();

    expect(moduleRef.get(ImportTpCommandService)).toBeInstanceOf(
      ImportTpCommandService,
    );
    expect(moduleRef.get(GivenUpEventsCommandService)).toBeInstanceOf(
      GivenUpEventsCommandService,
    );
    expect(moduleRef.get(GivenUpEventsButtonHandlerService)).toBeInstanceOf(
      GivenUpEventsButtonHandlerService,
    );
    const connection = moduleRef.get<TpConnectionProvider>(
      TP_CONNECTION_PROVIDER,
    );
    expect(connection.getFrontendBaseUrl()).toBe(
      'https://tp.example/blood-bowl/',
    );
    expect(connection.getBackendBaseUrl()).toBe('https://tp.example/api/');
  });
});
