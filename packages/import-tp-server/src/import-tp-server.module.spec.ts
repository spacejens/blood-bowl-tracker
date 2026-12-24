import { DB } from '@blood-bowl-tracker/db';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { ImportTpServerModule } from './import-tp-server.module';
import { TpExtraTrophyAwardsService } from './live/tp-extra-trophy-awards.service';
import { TpFetchCompetitionImportService } from './live/tp-fetch-competition-import.service';
import { TpFetchMatchImportService } from './live/tp-fetch-match-import.service';
import { TpFetchMatchTeamsImportService } from './live/tp-fetch-match-teams-import.service';
import { TpFetchOfficialTeamsImportService } from './live/tp-fetch-official-teams-import.service';
import { TpFetchTeamImportService } from './live/tp-fetch-team-import.service';
import { TpSppAdjustmentsService } from './live/tp-spp-adjustments.service';
import { TP_CONNECTION_PROVIDER } from './tp-import-providers';

/** Stands in for the app-owned `@Global()` module that supplies the tokens. */
@Global()
@Module({
  providers: [
    {
      provide: TP_CONNECTION_PROVIDER,
      useValue: {
        getBackendBaseUrl: () => 'https://tp.example/api/',
        getFrontendBaseUrl: () => 'https://tp.example/blood-bowl/',
      },
    },
    { provide: DB, useValue: mockDb().db },
  ],
  exports: [TP_CONNECTION_PROVIDER, DB],
})
class TestTpProvidersModule {}

describe('ImportTpServerModule', () => {
  it('composes TpFetchTeamImportService with its real dependencies wired', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [TestTpProvidersModule, ImportTpServerModule],
    }).compile();

    expect(moduleRef.get(TpFetchTeamImportService)).toBeInstanceOf(
      TpFetchTeamImportService,
    );
  });

  it('composes TpFetchMatchImportService with its real dependencies wired', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [TestTpProvidersModule, ImportTpServerModule],
    }).compile();

    expect(moduleRef.get(TpFetchMatchImportService)).toBeInstanceOf(
      TpFetchMatchImportService,
    );
  });

  it('composes TpFetchMatchTeamsImportService with its real dependencies wired', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [TestTpProvidersModule, ImportTpServerModule],
    }).compile();

    expect(moduleRef.get(TpFetchMatchTeamsImportService)).toBeInstanceOf(
      TpFetchMatchTeamsImportService,
    );
  });

  it('composes TpFetchCompetitionImportService with its real dependencies wired', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [TestTpProvidersModule, ImportTpServerModule],
    }).compile();

    expect(moduleRef.get(TpFetchCompetitionImportService)).toBeInstanceOf(
      TpFetchCompetitionImportService,
    );
  });

  it('composes TpFetchOfficialTeamsImportService with its real dependencies wired', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [TestTpProvidersModule, ImportTpServerModule],
    }).compile();

    expect(moduleRef.get(TpFetchOfficialTeamsImportService)).toBeInstanceOf(
      TpFetchOfficialTeamsImportService,
    );
  });

  it('composes TpExtraTrophyAwardsService with its real dependencies wired', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [TestTpProvidersModule, ImportTpServerModule],
    }).compile();

    expect(moduleRef.get(TpExtraTrophyAwardsService)).toBeInstanceOf(
      TpExtraTrophyAwardsService,
    );
  });

  it('composes TpSppAdjustmentsService with its real dependencies wired', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [TestTpProvidersModule, ImportTpServerModule],
    }).compile();

    expect(moduleRef.get(TpSppAdjustmentsService)).toBeInstanceOf(
      TpSppAdjustmentsService,
    );
  });
});
