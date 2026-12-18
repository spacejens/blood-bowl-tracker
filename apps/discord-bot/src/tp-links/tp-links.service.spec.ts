import {
  CompetitionsQueriesService,
  TeamsQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import {
  TpRosterPathsService,
  TpTournamentPathsService,
} from '@blood-bowl-tracker/tp-paths';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../database-timeout.service';
import {
  mockDatabaseTimeout,
  stubDatabaseTimeoutOnce,
} from '../database-timeout-mock.test-helpers';
import { DiscordBotConfigService } from '../discord-bot-config.service';
import { TpLinksService } from './tp-links.service';

const BASE = 'https://tp.example/blood-bowl/';
const UUID_A = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
const UUID_B = '9f1c2a44-1111-4222-8333-444455556666';

describe('TpLinksService', () => {
  let service: TpLinksService;
  let teams: MockProxy<TeamsQueriesService>;
  let competitions: MockProxy<CompetitionsQueriesService>;
  let databaseTimeout: MockProxy<DatabaseTimeoutService>;
  let errorLog: MockProxy<ErrorLogService>;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(async () => {
    teams = mock<TeamsQueriesService>();
    competitions = mock<CompetitionsQueriesService>();
    databaseTimeout = mockDatabaseTimeout();
    errorLog = mock<ErrorLogService>();
    const config = mock<DiscordBotConfigService>();
    config.getTpFrontendBaseUrl.mockReturnValue(BASE);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpLinksService,
        // Pure and dependency-free (CLAUDE.md carve-out): passed real so the
        // UUID and slug rules are exercised, not re-implemented in a mock.
        TpRosterPathsService,
        TpTournamentPathsService,
        { provide: TeamsQueriesService, useValue: teams },
        { provide: CompetitionsQueriesService, useValue: competitions },
        { provide: DatabaseTimeoutService, useValue: databaseTimeout },
        { provide: DiscordBotConfigService, useValue: config },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(TpLinksService);
  });

  describe('teamEraLinks', () => {
    it('links each team era with a UUID roster id', async () => {
      teams.listTeamEraExternalIds.mockResolvedValue([
        { teamEraId: 5, externalId: UUID_A },
        { teamEraId: 6, externalId: UUID_B },
      ]);

      await expect(service.teamEraLinks([5, 6])).resolves.toEqual(
        new Map([
          [5, [`${BASE}roster/${UUID_A}`]],
          [6, [`${BASE}roster/${UUID_B}`]],
        ]),
      );
      expect(teams.listTeamEraExternalIds).toHaveBeenCalledWith(
        [5, 6],
        'tourplay.net',
      );
    });

    it('links the UUID of a team era that also has a legacy numeric id', async () => {
      teams.listTeamEraExternalIds.mockResolvedValue([
        { teamEraId: 5, externalId: '220540' },
        { teamEraId: 5, externalId: UUID_A },
      ]);

      await expect(service.teamEraLinks([5])).resolves.toEqual(
        new Map([[5, [`${BASE}roster/${UUID_A}`]]]),
      );
    });

    it('links every UUID roster of a team era, ordered by UUID', async () => {
      teams.listTeamEraExternalIds.mockResolvedValue([
        { teamEraId: 5, externalId: UUID_A },
        { teamEraId: 5, externalId: '220540' },
        { teamEraId: 5, externalId: UUID_B },
        { teamEraId: 6, externalId: UUID_B },
      ]);

      await expect(service.teamEraLinks([5, 6])).resolves.toEqual(
        new Map([
          [5, [`${BASE}roster/${UUID_B}`, `${BASE}roster/${UUID_A}`]],
          [6, [`${BASE}roster/${UUID_B}`]],
        ]),
      );
    });

    it('logs no warning for a team era with several roster ids', async () => {
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
      teams.listTeamEraExternalIds.mockResolvedValue([
        { teamEraId: 5, externalId: UUID_A },
        { teamEraId: 5, externalId: UUID_B },
      ]);

      await service.teamEraLinks([5]);

      expect(warn).not.toHaveBeenCalled();
    });

    it('links a team era whose UUID id is recorded twice identically', async () => {
      teams.listTeamEraExternalIds.mockResolvedValue([
        { teamEraId: 5, externalId: UUID_A },
        { teamEraId: 5, externalId: UUID_A },
      ]);

      await expect(service.teamEraLinks([5])).resolves.toEqual(
        new Map([[5, [`${BASE}roster/${UUID_A}`]]]),
      );
    });

    it('links no team era with numeric ids only', async () => {
      teams.listTeamEraExternalIds.mockResolvedValue([
        { teamEraId: 5, externalId: '220540' },
      ]);

      await expect(service.teamEraLinks([5])).resolves.toEqual(new Map());
    });

    it('links nothing when no TP id is recorded (or TP is no known system)', async () => {
      teams.listTeamEraExternalIds.mockResolvedValue([]);

      await expect(service.teamEraLinks([5])).resolves.toEqual(new Map());
    });

    it('asks nothing for no team eras', async () => {
      await expect(service.teamEraLinks([])).resolves.toEqual(new Map());
      expect(teams.listTeamEraExternalIds).not.toHaveBeenCalled();
    });

    it('links nothing when the lookup times out', async () => {
      teams.listTeamEraExternalIds.mockResolvedValue([
        { teamEraId: 5, externalId: UUID_A },
      ]);
      stubDatabaseTimeoutOnce(databaseTimeout);

      await expect(service.teamEraLinks([5])).resolves.toEqual(new Map());
    });

    it('logs and links nothing when the lookup fails', async () => {
      const error = new Error('boom');
      teams.listTeamEraExternalIds.mockRejectedValue(error);

      await expect(service.teamEraLinks([5, 6])).resolves.toEqual(new Map());
      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to look up the TP links of team eras 5, 6',
        error,
      );
    });
  });

  describe('competitionLink', () => {
    it("links the competition's slug, not its numeric id", async () => {
      competitions.listExternalIds.mockResolvedValue([
        '12345',
        'tloegbbl-sasong-30',
      ]);

      await expect(service.competitionLink(7)).resolves.toBe(
        `${BASE}tloegbbl-sasong-30`,
      );
      expect(competitions.listExternalIds).toHaveBeenCalledWith(
        7,
        'tourplay.net',
      );
    });

    it('links nothing when the competition has two different slugs', async () => {
      competitions.listExternalIds.mockResolvedValue([
        'tloegbbl-sasong-30',
        'tloegbbl-sasong-31',
      ]);

      await expect(service.competitionLink(7)).resolves.toBeUndefined();
    });

    it('logs a warning when the competition has two different slugs', async () => {
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
      competitions.listExternalIds.mockResolvedValue([
        'tloegbbl-sasong-30',
        'tloegbbl-sasong-31',
      ]);

      await service.competitionLink(7);

      expect(warn).toHaveBeenCalledWith(
        'Competition 7 has 2 different TP slugs; showing no TP link',
      );
    });

    it('links nothing without a slug', async () => {
      competitions.listExternalIds.mockResolvedValue(['12345']);

      await expect(service.competitionLink(7)).resolves.toBeUndefined();
    });

    it('links nothing when the lookup times out', async () => {
      competitions.listExternalIds.mockResolvedValue(['tloegbbl-sasong-30']);
      stubDatabaseTimeoutOnce(databaseTimeout);

      await expect(service.competitionLink(7)).resolves.toBeUndefined();
    });

    it('logs and links nothing when the lookup fails', async () => {
      const error = new Error('boom');
      competitions.listExternalIds.mockRejectedValue(error);

      await expect(service.competitionLink(7)).resolves.toBeUndefined();
      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to look up the TP links of competition 7',
        error,
      );
    });
  });
});
