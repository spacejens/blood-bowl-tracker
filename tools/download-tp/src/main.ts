#!/usr/bin/env node

import { runApp } from '@blood-bowl-tracker/cli-shared';
import type { INestApplicationContext } from '@nestjs/common';

import { AppModule } from './app.module';
import { DownloadTpConfigService } from './config/download-tp-config.service';
import { LeaguesDownloaderService } from './downloader/leagues-downloader.service';
import { OfficialTeamsDownloaderService } from './downloader/official-teams-downloader.service';
import { TpBlockedAbortService } from './tp-blocked-abort.service';

async function run(app: INestApplicationContext): Promise<void> {
  // The official team list is per rules set, not per competition, so it runs
  // alongside the per-tournament scrape rather than instead of it. An empty
  // download.tournaments skips the (lengthy) per-tournament scrape entirely,
  // which is how a developer downloads only the official data.
  await app.get(OfficialTeamsDownloaderService).downloadOfficialTeams();
  if (app.get(DownloadTpConfigService).getTournaments().length > 0) {
    await app.get(LeaguesDownloaderService).downloadAllLeagues();
  }
}

void runApp({
  module: AppModule,
  run,
  onOutcome: () => undefined,
  failureLabel: 'Download failed:',
  abortHandler: TpBlockedAbortService,
  // scrape-tp's warnings are the only sign that a run is waiting out a TP
  // rate limit rather than hanging.
  logger: ['warn', 'error'],
});
