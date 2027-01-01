import {
  CompetitionsQueriesService,
  MatchesQueriesService,
  TeamsQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import {
  TpMatchPathsService,
  TpRosterPathsService,
  TpTournamentPathsService,
  TpUuidSpellingService,
} from '@blood-bowl-tracker/tp-paths';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../database-timeout.service';
import {
  mockDatabaseTimeout,
  stubDatabaseTimeoutRejectionOnce,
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
  let matches: MockProxy<MatchesQueriesService>;
  let databaseTimeout: MockProxy<DatabaseTimeoutService>;
  let errorLog: MockProxy<ErrorLogService>;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(async () => {
    teams = mock<TeamsQueriesService>();
    competitions = mock<CompetitionsQueriesService>();
    matches = mock<MatchesQueriesService>();
    databaseTimeout = mockDatabaseTimeout();
    errorLog = mock<ErrorLogService>();
    const config = mock<DiscordBotConfigService>();
    config.getTpFrontendBaseUrl.mockReturnValue(BASE);
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpLinksService,
        // Pure (CLAUDE.md carve-out): passed real so the
        // UUID and slug rules are exercised, not re-implemented in a mock.
        TpMatchPathsService,
        TpRosterPathsService,
        TpTournamentPathsService,
        TpUuidSpellingService,
        { provide: TeamsQueriesService, useValue: teams },
        { provide: CompetitionsQueriesService, useValue: competitions },
        { provide: MatchesQueriesService, useValue: matches },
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
      stubDatabaseTimeoutRejectionOnce(databaseTimeout);

      await expect(service.teamEraLinks([5])).resolves.toEqual(new Map());
      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to look up the TP links of team eras 5',
        new Error('Timed out reading the database'),
      );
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
      stubDatabaseTimeoutRejectionOnce(databaseTimeout);

      await expect(service.competitionLink(7)).resolves.toBeUndefined();
      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to look up the TP links of competition 7',
        new Error('Timed out reading the database'),
      );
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

  describe('matchLink', () => {
    beforeEach(() => {
      matches.listExternalIds.mockResolvedValue([UUID_A]);
      competitions.listExternalIds.mockResolvedValue([
        '12345',
        'tloegbbl-sasong-30',
      ]);
    });

    it("links the match under its competition's slug", async () => {
      await expect(service.matchLink(9, 7)).resolves.toBe(
        `${BASE}tloegbbl-sasong-30/match/${UUID_A}`,
      );
      expect(matches.listExternalIds).toHaveBeenCalledWith(9, 'tourplay.net');
      expect(competitions.listExternalIds).toHaveBeenCalledWith(
        7,
        'tourplay.net',
      );
    });

    it('links the UUID of a match that also has a numeric id', async () => {
      matches.listExternalIds.mockResolvedValue(['576264', UUID_A]);

      await expect(service.matchLink(9, 7)).resolves.toBe(
        `${BASE}tloegbbl-sasong-30/match/${UUID_A}`,
      );
    });

    it('links no match with a numeric id only', async () => {
      matches.listExternalIds.mockResolvedValue(['576264']);

      await expect(service.matchLink(9, 7)).resolves.toBeUndefined();
    });

    it('asks for no slug when the match has no TP id', async () => {
      matches.listExternalIds.mockResolvedValue([]);

      await expect(service.matchLink(9, 7)).resolves.toBeUndefined();
      expect(competitions.listExternalIds).not.toHaveBeenCalled();
    });

    it('warns and links nothing when the match has two UUIDs', async () => {
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
      matches.listExternalIds.mockResolvedValue([UUID_B, UUID_A]);

      await expect(service.matchLink(9, 7)).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledWith(
        'Match 9 has 2 different TP UUIDs; showing no TP link',
      );
    });

    it.each([
      ['no slug', ['12345']],
      ['two slugs', ['tloegbbl-sasong-30', 'tloegbbl-sasong-31']],
    ])('links nothing when the competition has %s', async (label, tpIds) => {
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
      competitions.listExternalIds.mockResolvedValue(tpIds);

      await expect(service.matchLink(9, 7)).resolves.toBeUndefined();
      expect(warn.mock.calls).toEqual(
        label === 'two slugs'
          ? [['Competition 7 has 2 different TP slugs; showing no TP link']]
          : [],
      );
    });

    it('logs and links nothing when the slug lookup times out', async () => {
      databaseTimeout.runOrThrow.mockImplementationOnce(async (work) => work);
      stubDatabaseTimeoutRejectionOnce(databaseTimeout);

      await expect(service.matchLink(9, 7)).resolves.toBeUndefined();
      expect(competitions.listExternalIds).toHaveBeenCalled();
      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to look up the TP links of match 9',
        new Error('Timed out reading the database'),
      );
    });

    it('logs and links nothing when the lookup times out', async () => {
      stubDatabaseTimeoutRejectionOnce(databaseTimeout);

      await expect(service.matchLink(9, 7)).resolves.toBeUndefined();
      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to look up the TP links of match 9',
        new Error('Timed out reading the database'),
      );
    });

    it.each(['match', 'competition'])(
      'logs and links nothing when the %s lookup fails',
      async (failing) => {
        const error = new Error('boom');
        const queries = failing === 'match' ? matches : competitions;
        queries.listExternalIds.mockRejectedValue(error);

        await expect(service.matchLink(9, 7)).resolves.toBeUndefined();
        expect(errorLog.logError).toHaveBeenCalledWith(
          expect.anything(),
          'Failed to look up the TP links of match 9',
          error,
        );
      },
    );
  });

  describe('lookUpTeamEraLinks', () => {
    it('tells that nothing failed when there is no link', async () => {
      teams.listTeamEraExternalIds.mockResolvedValue([]);

      await expect(service.lookUpTeamEraLinks([5])).resolves.toEqual({
        links: new Map(),
        failed: false,
      });
    });

    it('tells that the lookup failed', async () => {
      teams.listTeamEraExternalIds.mockRejectedValue(new Error('boom'));

      await expect(service.lookUpTeamEraLinks([5])).resolves.toEqual({
        links: new Map(),
        failed: true,
      });
      expect(errorLog.logError).toHaveBeenCalledTimes(1);
    });
  });

  describe('lookUpMatchLinks', () => {
    const error = new Error('boom');
    const linkA = `${BASE}tloegbbl-sasong-30/match/${UUID_A}`;
    const linkB = `${BASE}tloegbbl-sasong-30/match/${UUID_B}`;

    beforeEach(() => {
      matches.listExternalIds
        .mockResolvedValueOnce([UUID_A])
        .mockResolvedValueOnce([UUID_B]);
      competitions.listExternalIds.mockResolvedValue(['tloegbbl-sasong-30']);
    });

    it('links every match, reading the slug once', async () => {
      await expect(service.lookUpMatchLinks([9, 10], 7)).resolves.toEqual({
        links: new Map([
          [9, linkA],
          [10, linkB],
        ]),
        failed: false,
      });
      expect(matches.listExternalIds.mock.calls).toEqual([
        [9, 'tourplay.net'],
        [10, 'tourplay.net'],
      ]);
      expect(competitions.listExternalIds).toHaveBeenCalledTimes(1);
    });

    it('warns once about an ambiguous competition, which is no failure', async () => {
      const warn = vi
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);
      competitions.listExternalIds.mockResolvedValue(['slug-a', 'slug-b']);

      await expect(service.lookUpMatchLinks([9, 10], 7)).resolves.toEqual({
        links: new Map(),
        failed: false,
      });
      expect(warn.mock.calls).toEqual([
        ['Competition 7 has 2 different TP slugs; showing no TP link'],
      ]);
    });

    it('does not count an ambiguous match, or one without a TP id, as failed', async () => {
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      matches.listExternalIds.mockReset();
      matches.listExternalIds
        .mockResolvedValueOnce([UUID_A, UUID_B])
        .mockResolvedValueOnce([]);

      await expect(service.lookUpMatchLinks([9, 10], 7)).resolves.toEqual({
        links: new Map(),
        failed: false,
      });
    });

    it('stops at the first failed lookup, keeping the matches linked so far', async () => {
      matches.listExternalIds.mockReset();
      matches.listExternalIds
        .mockResolvedValueOnce([UUID_A])
        .mockRejectedValueOnce(error);

      await expect(service.lookUpMatchLinks([9, 10, 11], 7)).resolves.toEqual({
        links: new Map([[9, linkA]]),
        failed: true,
      });
      expect(matches.listExternalIds).toHaveBeenCalledTimes(2);
      expect(errorLog.logError.mock.calls).toEqual([
        [
          expect.anything(),
          'Failed to look up the TP links of match 10',
          error,
        ],
      ]);
    });

    it('looks up no further match after a failed slug lookup', async () => {
      competitions.listExternalIds.mockRejectedValue(error);

      await expect(service.lookUpMatchLinks([9, 10], 7)).resolves.toEqual({
        links: new Map(),
        failed: true,
      });
      expect(matches.listExternalIds).toHaveBeenCalledTimes(1);
      expect(errorLog.logError.mock.calls).toEqual([
        [expect.anything(), 'Failed to look up the TP links of match 9', error],
      ]);
    });

    it('asks nothing for no matches', async () => {
      await expect(service.lookUpMatchLinks([], 7)).resolves.toEqual({
        links: new Map(),
        failed: false,
      });
      expect(competitions.listExternalIds).not.toHaveBeenCalled();
    });
  });
});
