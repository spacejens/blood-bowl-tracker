import type { TpFetchSession } from '@blood-bowl-tracker/scrape-tp';
import { TpFetcherService } from '@blood-bowl-tracker/scrape-tp';
import { defined } from '@blood-bowl-tracker/test-support';
import { TpOfficialTeamsPathsService } from '@blood-bowl-tracker/tp-paths';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { DownloadTpConfigService } from '../config/download-tp-config.service';
import { ApiResponseStoringService } from './api-response-storing.service';
import { FileSystemService } from './file-system.service';
import { OfficialTeamsDownloaderService } from './official-teams-downloader.service';

const FRONTEND = 'https://tp.example/blood-bowl/';
const BACKEND = 'https://tp.example/api/';

describe('OfficialTeamsDownloaderService', () => {
  let service: OfficialTeamsDownloaderService;
  let configService: MockProxy<DownloadTpConfigService>;
  let tpFetcherService: MockProxy<TpFetcherService>;
  let storingService: MockProxy<ApiResponseStoringService>;
  let fileSystemService: MockProxy<FileSystemService>;
  let sessions: MockProxy<TpFetchSession>[];

  beforeEach(async () => {
    configService = mock<DownloadTpConfigService>();
    configService.getFrontendBaseUrl.mockReturnValue(FRONTEND);
    configService.getBackendBaseUrl.mockReturnValue(BACKEND);
    configService.getRulesSets.mockReturnValue(['BB2020', 'BB2025']);
    sessions = [];
    tpFetcherService = mock<TpFetcherService>();
    tpFetcherService.createSession.mockImplementation(() => {
      const session = mock<TpFetchSession>();
      sessions.push(session);
      return session;
    });
    storingService = mock<ApiResponseStoringService>();
    fileSystemService = mock<FileSystemService>();

    const moduleRef = await Test.createTestingModule({
      providers: [
        OfficialTeamsDownloaderService,
        // Pure, dependency-free path formatting, passed real so these tests
        // assert on the actual paths requested.
        TpOfficialTeamsPathsService,
        { provide: DownloadTpConfigService, useValue: configService },
        { provide: TpFetcherService, useValue: tpFetcherService },
        { provide: ApiResponseStoringService, useValue: storingService },
        { provide: FileSystemService, useValue: fileSystemService },
      ],
    }).compile();
    service = moduleRef.get(OfficialTeamsDownloaderService);
  });

  it('creates one output directory per configured rules set', async () => {
    await service.downloadOfficialTeams();

    expect(fileSystemService.mkdir.mock.calls.map((call) => call[0])).toEqual([
      'teams/BB2020',
      'teams/BB2025',
    ]);
  });

  it("requests each rules set's own team list into its own folder, with the teams page as referer", async () => {
    await service.downloadOfficialTeams();

    expect(
      storingService.storeOnce.mock.calls.map((call) => [
        call[1],
        call[0].dirName,
      ]),
    ).toEqual([
      [
        {
          path: 'rosters/masters?ruleSet=20',
          url: `${BACKEND}rosters/masters?ruleSet=20`,
          referer: `${FRONTEND}teams`,
        },
        'teams/BB2020',
      ],
      [
        {
          path: 'rosters/masters?ruleSet=25',
          url: `${BACKEND}rosters/masters?ruleSet=25`,
          referer: `${FRONTEND}teams`,
        },
        'teams/BB2025',
      ],
    ]);
    expect(storingService.fetchAndStore).not.toHaveBeenCalled();
  });

  it('uses one shared session for the whole official-teams run', async () => {
    await service.downloadOfficialTeams();

    const calls = storingService.storeOnce.mock.calls;
    expect(sessions).toHaveLength(1);
    const session = defined(sessions[0]);
    expect(calls[0]?.[0].session).toBe(session);
    expect(calls[1]?.[0].session).toBe(session);
  });

  it('matches rules set names case-insensitively', async () => {
    configService.getRulesSets.mockReturnValue(['db2021']);

    await service.downloadOfficialTeams();

    const [target, request] = defined(storingService.storeOnce.mock.calls[0]);
    expect(request.path).toBe('rosters/masters?ruleSet=21');
    expect(target.dirName).toBe('teams/db2021');
  });

  it('fails with a helpful message for a rules set TP has no id for', async () => {
    configService.getRulesSets.mockReturnValue(['BB2016']);

    await expect(service.downloadOfficialTeams()).rejects.toThrow(
      'No TP ruleSet id is known for rules set "BB2016". Known rules sets are BB2020, DB2021, BB2025 (matched case-insensitively).',
    );
    expect(storingService.storeOnce).not.toHaveBeenCalled();
  });

  it('does nothing when no rules set is configured', async () => {
    configService.getRulesSets.mockReturnValue([]);

    await service.downloadOfficialTeams();

    expect(tpFetcherService.createSession).not.toHaveBeenCalled();
    expect(storingService.storeOnce).not.toHaveBeenCalled();
    expect(fileSystemService.mkdir).not.toHaveBeenCalled();
  });

  it('downloads a rules set configured twice once', async () => {
    configService.getRulesSets.mockReturnValue(['BB2020', 'BB2020']);

    await service.downloadOfficialTeams();

    expect(storingService.storeOnce).toHaveBeenCalledTimes(1);
    expect(fileSystemService.mkdir).toHaveBeenCalledTimes(1);
  });

  it("shares one run's visited pages across rules sets, so a name differing only by case is not requested again", async () => {
    configService.getRulesSets.mockReturnValue(['BB2020', 'bb2020']);

    await service.downloadOfficialTeams();

    const { calls } = storingService.storeOnce.mock;
    const [first, firstRequest] = defined(calls[0]);
    const [second, secondRequest] = defined(calls[1]);
    expect(firstRequest.path).toBe(secondRequest.path);
    expect(first.visitedPages).toBe(second.visitedPages);
    expect([first.dirName, second.dirName]).toEqual([
      'teams/BB2020',
      'teams/bb2020',
    ]);
  });
});
