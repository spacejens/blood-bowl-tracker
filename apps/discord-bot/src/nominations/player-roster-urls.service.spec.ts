import {
  PlayerDeathService,
  PlayersQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../database-timeout.service';
import {
  mockDatabaseTimeout,
  stubDatabaseTimeoutRejectionOnce,
} from '../database-timeout-mock.test-helpers';
import { griff } from '../deepdive/facts/player-deepdive.test-helpers';
import { PlayerTpLinkEligibilityService } from '../tp-links/player-tp-link-eligibility.service';
import { TpLinksService } from '../tp-links/tp-links.service';
import { makeTpLinks } from '../tp-links/tp-links-mock.test-helpers';
import { PlayerRosterUrlsService } from './player-roster-urls.service';

const failure = new Error('db down');
const none = { links: [], failed: false };

describe('PlayerRosterUrlsService', () => {
  let service: PlayerRosterUrlsService;
  let players: MockProxy<PlayersQueriesService>;
  let playerDeath: MockProxy<PlayerDeathService>;
  let databaseTimeout: MockProxy<DatabaseTimeoutService>;
  let tpLinks: MockProxy<TpLinksService>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    players = mock<PlayersQueriesService>();
    players.findById.mockResolvedValue({ ...griff, status: 'active' });
    playerDeath = mock<PlayerDeathService>();
    playerDeath.getKillerInfo.mockResolvedValue(undefined);
    databaseTimeout = mockDatabaseTimeout();
    tpLinks = makeTpLinks({
      teamEraLinks: new Map([[70, ['roster-a', 'roster-b']]]),
    });
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayerRosterUrlsService,
        // Pure and dependency-free (CLAUDE.md carve-out): passed real.
        PlayerTpLinkEligibilityService,
        { provide: PlayersQueriesService, useValue: players },
        { provide: PlayerDeathService, useValue: playerDeath },
        { provide: DatabaseTimeoutService, useValue: databaseTimeout },
        { provide: TpLinksService, useValue: tpLinks },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(PlayerRosterUrlsService);
  });

  it("gives the roster pages of the player's team, in order", async () => {
    await expect(service.forPlayer(7)).resolves.toEqual({
      links: ['roster-a', 'roster-b'],
      failed: false,
    });
    expect(players.findById).toHaveBeenCalledWith(7);
    expect(playerDeath.getKillerInfo).toHaveBeenCalledWith(7);
    expect(tpLinks.lookUpTeamEraLinks).toHaveBeenCalledWith([70]);
  });

  it('gives none when the team era has none in TP', async () => {
    tpLinks.lookUpTeamEraLinks.mockResolvedValue({
      links: new Map(),
      failed: false,
    });

    await expect(service.forPlayer(7)).resolves.toEqual(none);
  });

  it('tells that the roster lookup failed, which is logged there', async () => {
    tpLinks.lookUpTeamEraLinks.mockResolvedValue({
      links: new Map(),
      failed: true,
    });

    await expect(service.forPlayer(7)).resolves.toEqual({
      links: [],
      failed: true,
    });
    expect(errorLog.logError).not.toHaveBeenCalled();
  });

  it.each(['retired', 'dead'] as const)(
    'gives none for a %s player',
    async (status) => {
      players.findById.mockResolvedValue({ ...griff, status });

      await expect(service.forPlayer(7)).resolves.toEqual(none);
      expect(tpLinks.lookUpTeamEraLinks).not.toHaveBeenCalled();
    },
  );

  it('gives none for a player whose death is recorded in a match', async () => {
    playerDeath.getKillerInfo.mockResolvedValue({
      kind: 'unknown',
      viaFoul: false,
    });

    await expect(service.forPlayer(7)).resolves.toEqual(none);
    expect(tpLinks.lookUpTeamEraLinks).not.toHaveBeenCalled();
  });

  it('gives none for a player that is not found', async () => {
    players.findById.mockResolvedValue(undefined);

    await expect(service.forPlayer(7)).resolves.toEqual(none);
    expect(errorLog.logError).not.toHaveBeenCalled();
  });

  it.each(['player', 'death'])(
    'logs a failed %s lookup and gives none',
    async (failing) => {
      if (failing === 'player') {
        players.findById.mockRejectedValue(failure);
      } else {
        playerDeath.getKillerInfo.mockRejectedValue(failure);
      }

      await expect(service.forPlayer(7)).resolves.toEqual({
        links: [],
        failed: true,
      });
      expect(errorLog.logError.mock.calls).toEqual([
        [
          service['logger'],
          'Failed to look up whether player 7 is on a TP roster',
          failure,
        ],
      ]);
    },
  );

  it.each([
    ['player', 0],
    ['death', 1],
  ])(
    'logs a %s lookup that times out and gives none',
    async (_label, readsBefore) => {
      for (let read = 0; read < readsBefore; read += 1) {
        databaseTimeout.runOrThrow.mockImplementationOnce(async (work) => work);
      }
      stubDatabaseTimeoutRejectionOnce(databaseTimeout);

      await expect(service.forPlayer(7)).resolves.toEqual({
        links: [],
        failed: true,
      });
      expect(errorLog.logError).toHaveBeenCalledWith(
        service['logger'],
        'Failed to look up whether player 7 is on a TP roster',
        new Error('Timed out reading the database'),
      );
    },
  );
});
