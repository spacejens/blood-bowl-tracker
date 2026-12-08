import type { Db } from '@blood-bowl-tracker/db';
import { DB } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import {
  extractFilterValues,
  extractJoinColumns,
  firstCallArg,
  mockDb,
  sqlText,
} from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { selectedKeys } from '../shared/select-assertions.test-helpers';
import { TrophyAwardsQueriesService } from './trophy-awards-queries.service';

describe('TrophyAwardsQueriesService', () => {
  let service: TrophyAwardsQueriesService;

  async function build(...rowsPerQuery: unknown[][]): Promise<{
    db: Db;
    chains: QueryChain[];
  }> {
    const { db, chains } = mockDb(...rowsPerQuery);
    const moduleRef = await Test.createTestingModule({
      providers: [TrophyAwardsQueriesService, { provide: DB, useValue: db }],
    }).compile();
    service = moduleRef.get(TrophyAwardsQueriesService);
    return { db, chains };
  }

  describe('listRecipients', () => {
    const teamRecipient = {
      competitionName: 'Major Season 24',
      competitionStartDate: '2024-01-15',
      eraId: 20,
      eraName: 'BB2020',
      eraStartDate: '2020-01-01',
      eraEndDate: null,
      teamId: 30,
      teamName: 'Reikland Reavers',
      playerId: null,
      playerName: null,
      playerPositionId: null,
      playerPositionName: null,
      playerIsStarPlayer: null,
    };
    const playerRecipient = {
      competitionName: 'Minor Season 23',
      competitionStartDate: '2023-01-15',
      eraId: 19,
      eraName: 'BB2016',
      eraStartDate: '2016-01-01',
      eraEndDate: '2019-12-31',
      teamId: 31,
      teamName: 'Gouged Eye',
      playerId: 40,
      playerName: 'Griff Oberwald',
      playerPositionId: 60,
      playerPositionName: 'Blitzer',
      playerIsStarPlayer: false,
    };
    const starRecipient = {
      ...playerRecipient,
      playerId: 41,
      playerName: 'Morg N Thorg',
      playerPositionId: 61,
      playerPositionName: 'Morg N Thorg',
      playerIsStarPlayer: true,
    };

    it('returns team recipients for the requested trophy, capped at the limit', async () => {
      const { chains } = await build([teamRecipient]);

      await expect(service.listRecipients(1, 30)).resolves.toEqual([
        teamRecipient,
      ]);

      expect(chains[0].limit).toHaveBeenCalledWith(30);
      expect(extractFilterValues(firstCallArg(chains[0].where))).toBe(1);
    });

    it('returns the player id and name for a player trophy', async () => {
      await build([playerRecipient]);

      await expect(service.listRecipients(1, 30)).resolves.toEqual([
        playerRecipient,
      ]);
    });

    it('carries the position and star flag of a star hire that received the trophy', async () => {
      await build([starRecipient]);

      await expect(service.listRecipients(1, 30)).resolves.toEqual([
        starRecipient,
      ]);
    });

    it('still returns a team-only recipient, whose position fields are all null', async () => {
      await build([teamRecipient]);

      await expect(service.listRecipients(1, 30)).resolves.toEqual([
        teamRecipient,
      ]);
    });

    it('orders by era start date, then era id as a tiebreaker, then competition start date, all descending (most recent first, era rows kept adjacent even on a tied era start date)', async () => {
      const { chains } = await build([teamRecipient, playerRecipient]);

      await service.listRecipients(1, 30);

      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 0))).toEqual(
        ['eras.start_date'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 0))).toContain(' desc');
      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 1))).toEqual(
        ['eras.id'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 1))).toContain(' desc');
      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 2))).toEqual(
        ['competitions.start_date'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 2))).toContain(' desc');
    });

    it('joins through competitions, eras, team eras and teams, and left-joins players and positions', async () => {
      const { chains } = await build([]);

      await service.listRecipients(1, 30);

      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 0, 1)),
      ).toEqual(['competitions.id', 'trophy_awards.competition_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 1, 1)),
      ).toEqual(['eras.id', 'competitions.era_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 2, 1)),
      ).toEqual(['team_eras.id', 'trophy_awards.team_era_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 3, 1)),
      ).toEqual(['teams.id', 'team_eras.team_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].leftJoin, 0, 1)),
      ).toEqual(['players.id', 'trophy_awards.player_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].leftJoin, 1, 1)),
      ).toEqual(['positions.id', 'players.position_id']);
    });

    it('returns the era each award was won in', async () => {
      await build([teamRecipient]);

      const [recipient] = await service.listRecipients(1, 30);

      expect(recipient.eraId).toBe(20);
      expect(recipient.eraName).toBe('BB2020');
    });

    it("selects the era's own date range alongside its name", async () => {
      const { db } = await build([]);

      await service.listRecipients(1, 30);

      const selectArg = firstCallArg(db.select, 0, 0) as Record<
        string,
        unknown
      >;
      expect(Object.keys(selectArg)).toEqual(
        expect.arrayContaining(['eraName', 'eraStartDate', 'eraEndDate']),
      );
    });

    it('returns an empty list when the trophy has never been awarded', async () => {
      await build([]);

      await expect(service.listRecipients(1, 30)).resolves.toEqual([]);
    });
  });

  describe('countRecipients', () => {
    it('returns the total number of awards of the trophy', async () => {
      const { db, chains } = await build([{ count: 42 }]);

      await expect(service.countRecipients(1)).resolves.toBe(42);

      expect(db.select).toHaveBeenCalledTimes(1);
      expect(selectedKeys(db.select)).toEqual(['count']);
      expect(extractFilterValues(firstCallArg(chains[0].where))).toBe(1);
    });

    it('returns zero when the trophy has never been awarded', async () => {
      await build([{ count: 0 }]);

      await expect(service.countRecipients(1)).resolves.toBe(0);
    });
  });

  describe('listForCompetition', () => {
    const teamAwardRecipient = {
      trophyId: 1,
      trophyName: 'Season Gold',
      recipientKind: 'team' as const,
      teamId: 30,
      teamName: 'Reikland Reavers',
      playerId: null,
      playerName: null,
      playerPositionId: null,
      playerPositionName: null,
      playerIsStarPlayer: null,
    };
    const playerAwardRecipient = {
      trophyId: 2,
      trophyName: 'Most Valuable Player',
      recipientKind: 'player' as const,
      teamId: 31,
      teamName: 'Gouged Eye',
      playerId: 40,
      playerName: 'Griff Oberwald',
      playerPositionId: 60,
      playerPositionName: 'Blitzer',
      playerIsStarPlayer: false,
    };
    const starAwardRecipient = {
      ...playerAwardRecipient,
      trophyId: 3,
      playerId: 41,
      playerName: 'Morg N Thorg',
      playerPositionId: 61,
      playerPositionName: 'Morg N Thorg',
      playerIsStarPlayer: true,
    };

    it('returns the team awards recorded for the requested competition', async () => {
      const { chains } = await build([teamAwardRecipient]);

      await expect(service.listForCompetition(7)).resolves.toEqual([
        teamAwardRecipient,
      ]);

      expect(extractFilterValues(firstCallArg(chains[0].where))).toBe(7);
    });

    it('returns the player id and name for a player award', async () => {
      await build([playerAwardRecipient]);

      await expect(service.listForCompetition(7)).resolves.toEqual([
        playerAwardRecipient,
      ]);
    });

    it('returns team and player awards together for a mixed competition', async () => {
      await build([teamAwardRecipient, playerAwardRecipient]);

      await expect(service.listForCompetition(7)).resolves.toEqual([
        teamAwardRecipient,
        playerAwardRecipient,
      ]);
    });

    it('carries the position and star flag of a star hire that received the award', async () => {
      await build([starAwardRecipient]);

      await expect(service.listForCompetition(7)).resolves.toEqual([
        starAwardRecipient,
      ]);
    });

    it('still returns a team-only award, whose position fields are all null', async () => {
      await build([teamAwardRecipient]);

      await expect(service.listForCompetition(7)).resolves.toEqual([
        teamAwardRecipient,
      ]);
    });

    it('returns one row per recipient when a trophy was tied between several players', async () => {
      const tied = {
        ...playerAwardRecipient,
        teamId: 32,
        teamName: 'Skavenblight Scramblers',
        playerId: 41,
        playerName: 'Hakflem Skuttlespike',
      };
      await build([playerAwardRecipient, tied]);

      await expect(service.listForCompetition(7)).resolves.toEqual([
        playerAwardRecipient,
        tied,
      ]);
    });

    it('orders by recipient kind (team before player, per the enum declaration order) then trophy name, then trophy id, team name/id and player name/id as tiebreakers, all ascending', async () => {
      const { chains } = await build([teamAwardRecipient]);

      await service.listForCompetition(7);

      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 0))).toEqual(
        ['trophies.recipient_kind'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 0))).toContain(' asc');
      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 1))).toEqual(
        ['trophies.name'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 1))).toContain(' asc');
      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 2))).toEqual(
        ['trophies.id'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 2))).toContain(' asc');
      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 3))).toEqual(
        ['teams.name'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 3))).toContain(' asc');
      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 4))).toEqual(
        ['teams.id'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 4))).toContain(' asc');
      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 5))).toEqual(
        ['players.name'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 5))).toContain(' asc');
      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 6))).toEqual(
        ['players.id'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 6))).toContain(' asc');
    });

    it('joins through trophies, team eras and teams, and left-joins players and positions', async () => {
      const { chains } = await build([]);

      await service.listForCompetition(7);

      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 0, 1)),
      ).toEqual(['trophies.id', 'trophy_awards.trophy_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 1, 1)),
      ).toEqual(['team_eras.id', 'trophy_awards.team_era_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 2, 1)),
      ).toEqual(['teams.id', 'team_eras.team_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].leftJoin, 0, 1)),
      ).toEqual(['players.id', 'trophy_awards.player_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].leftJoin, 1, 1)),
      ).toEqual(['positions.id', 'players.position_id']);
    });

    it('selects every column the award rows are read back through', async () => {
      const { db } = await build([]);

      await service.listForCompetition(7);

      expect(selectedKeys(db.select)).toEqual([
        'trophyId',
        'trophyName',
        'recipientKind',
        'teamId',
        'teamName',
        'playerId',
        'playerName',
        'playerPositionId',
        'playerPositionName',
        'playerIsStarPlayer',
      ]);
    });

    it('does not cap the result, since a single competition awards a bounded number of trophies', async () => {
      const { chains } = await build([teamAwardRecipient]);

      await service.listForCompetition(7);

      expect(chains[0].limit).not.toHaveBeenCalled();
    });

    it('returns an empty list when the competition awarded nothing', async () => {
      await build([]);

      await expect(service.listForCompetition(7)).resolves.toEqual([]);
    });
  });

  describe('listByTeam', () => {
    const teamHonor = {
      trophyId: 1,
      trophyName: 'Spike! Cup',
      competitionName: 'Major Season 24',
      competitionStartDate: '2024-01-15',
      eraId: 20,
      eraName: 'Season 4',
      eraStartDate: '2020-01-01',
      eraEndDate: null,
      playerId: null,
      playerName: null,
      playerPositionId: null,
      playerPositionName: null,
      playerIsStarPlayer: null,
    };
    const playerHonor = {
      trophyId: 2,
      trophyName: 'MVP',
      competitionName: 'Minor Season 23',
      competitionStartDate: '2023-01-15',
      eraId: 19,
      eraName: 'Season 2',
      eraStartDate: '2016-01-01',
      eraEndDate: '2019-12-31',
      playerId: 40,
      playerName: 'Grombrindal',
      playerPositionId: 60,
      playerPositionName: 'Blitzer',
      playerIsStarPlayer: false,
    };
    const starHonor = {
      ...playerHonor,
      trophyId: 3,
      playerId: 41,
      playerName: 'Morg N Thorg',
      playerPositionId: 61,
      playerPositionName: 'Morg N Thorg',
      playerIsStarPlayer: true,
    };

    it('returns the team-kind honors of the requested team, capped at the limit', async () => {
      const { chains } = await build([teamHonor]);

      await expect(service.listByTeam(30, 30)).resolves.toEqual([teamHonor]);

      expect(chains[0].limit).toHaveBeenCalledWith(30);
      expect(extractFilterValues(firstCallArg(chains[0].where))).toBe(30);
    });

    it('returns player-kind honors, carrying the player id and name', async () => {
      await build([playerHonor]);

      await expect(service.listByTeam(30, 30)).resolves.toEqual([playerHonor]);
    });

    it('carries the position and star flag of a star hire that won a trophy', async () => {
      await build([starHonor]);

      await expect(service.listByTeam(30, 30)).resolves.toEqual([starHonor]);
    });

    it('still returns a team-only honor, whose position fields are all null', async () => {
      await build([teamHonor]);

      await expect(service.listByTeam(30, 30)).resolves.toEqual([teamHonor]);
    });

    it('returns team-kind and player-kind honors interleaved in one list', async () => {
      await build([teamHonor, playerHonor]);

      await expect(service.listByTeam(30, 30)).resolves.toEqual([
        teamHonor,
        playerHonor,
      ]);
    });

    it('filters on the team behind the award, not on the award itself', async () => {
      const { chains } = await build([]);

      await service.listByTeam(30, 30);

      expect(extractJoinColumns(firstCallArg(chains[0].where))).toEqual([
        'team_eras.team_id',
      ]);
    });

    it('joins through team eras, trophies, competitions and eras, and left-joins players', async () => {
      const { chains } = await build([]);

      await service.listByTeam(30, 30);

      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 0, 1)),
      ).toEqual(['team_eras.id', 'trophy_awards.team_era_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 1, 1)),
      ).toEqual(['trophies.id', 'trophy_awards.trophy_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 2, 1)),
      ).toEqual(['competitions.id', 'trophy_awards.competition_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 3, 1)),
      ).toEqual(['eras.id', 'competitions.era_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].leftJoin, 0, 1)),
      ).toEqual(['players.id', 'trophy_awards.player_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].leftJoin, 1, 1)),
      ).toEqual(['positions.id', 'players.position_id']);
    });

    it('orders by era start date, then era id as a tiebreaker, then competition start date, all descending', async () => {
      const { chains } = await build([teamHonor, playerHonor]);

      await service.listByTeam(30, 30);

      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 0))).toEqual(
        ['eras.start_date'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 0))).toContain(' desc');
      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 1))).toEqual(
        ['eras.id'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 1))).toContain(' desc');
      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 2))).toEqual(
        ['competitions.start_date'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 2))).toContain(' desc');
    });

    it("selects the era's own date range alongside its name", async () => {
      const { db } = await build([]);

      await service.listByTeam(30, 30);

      const selectArg = firstCallArg(db.select, 0, 0) as Record<
        string,
        unknown
      >;
      expect(Object.keys(selectArg)).toEqual(
        expect.arrayContaining(['eraName', 'eraStartDate', 'eraEndDate']),
      );
    });

    it('passes the caller-supplied limit through unchanged', async () => {
      const { chains } = await build([]);

      await service.listByTeam(30, 5);

      expect(chains[0].limit).toHaveBeenCalledWith(5);
    });

    it('returns an empty list when the team has won nothing', async () => {
      await build([]);

      await expect(service.listByTeam(30, 30)).resolves.toEqual([]);
    });
  });

  describe('countByTeam', () => {
    it('returns the total number of honors the team has', async () => {
      const { db, chains } = await build([{ count: 7 }]);

      await expect(service.countByTeam(30)).resolves.toBe(7);

      expect(db.select).toHaveBeenCalledTimes(1);
      expect(selectedKeys(db.select)).toEqual(['count']);
      expect(extractFilterValues(firstCallArg(chains[0].where))).toBe(30);
    });

    it('counts through team eras, so player awards of the team count too', async () => {
      const { chains } = await build([{ count: 7 }]);

      await service.countByTeam(30);

      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 0, 1)),
      ).toEqual(['team_eras.id', 'trophy_awards.team_era_id']);
      expect(extractJoinColumns(firstCallArg(chains[0].where))).toEqual([
        'team_eras.team_id',
      ]);
    });

    it('returns zero when the team has won nothing', async () => {
      await build([{ count: 0 }]);

      await expect(service.countByTeam(30)).resolves.toBe(0);
    });
  });

  describe('listByCoach', () => {
    const teamHonor = {
      trophyId: 1,
      trophyName: 'Spike! Cup',
      competitionName: 'Major Season 24',
      competitionStartDate: '2024-01-15',
      eraId: 20,
      eraName: 'Season 4',
      eraStartDate: '2020-01-01',
      eraEndDate: null,
      teamId: 30,
      teamName: 'Reikland Reavers',
      playerId: null,
      playerName: null,
      playerPositionId: null,
      playerPositionName: null,
      playerIsStarPlayer: null,
    };
    const playerHonor = {
      trophyId: 2,
      trophyName: 'MVP',
      competitionName: 'Minor Season 23',
      competitionStartDate: '2023-01-15',
      eraId: 19,
      eraName: 'Season 2',
      eraStartDate: '2016-01-01',
      eraEndDate: '2019-12-31',
      teamId: 31,
      teamName: 'Gouged Eye',
      playerId: 40,
      playerName: 'Grombrindal',
      playerPositionId: 60,
      playerPositionName: 'Blitzer',
      playerIsStarPlayer: false,
    };

    it('returns team-kind and player-kind honors of every team of the coach, capped at the limit', async () => {
      const { chains } = await build([teamHonor, playerHonor]);

      await expect(service.listByCoach(7, 20)).resolves.toEqual([
        teamHonor,
        playerHonor,
      ]);

      expect(chains[0].limit).toHaveBeenCalledWith(20);
      expect(extractFilterValues(firstCallArg(chains[0].where))).toBe(7);
    });

    it('filters on the coach of the team behind the award', async () => {
      const { chains } = await build([]);

      await service.listByCoach(7, 20);

      expect(extractJoinColumns(firstCallArg(chains[0].where))).toEqual([
        'teams.coach_id',
      ]);
    });

    it('joins through team eras, teams, trophies, competitions and eras, and left-joins players and positions', async () => {
      const { chains } = await build([]);

      await service.listByCoach(7, 20);

      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 0, 1)),
      ).toEqual(['team_eras.id', 'trophy_awards.team_era_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 1, 1)),
      ).toEqual(['teams.id', 'team_eras.team_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 2, 1)),
      ).toEqual(['trophies.id', 'trophy_awards.trophy_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 3, 1)),
      ).toEqual(['competitions.id', 'trophy_awards.competition_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 4, 1)),
      ).toEqual(['eras.id', 'competitions.era_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].leftJoin, 0, 1)),
      ).toEqual(['players.id', 'trophy_awards.player_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].leftJoin, 1, 1)),
      ).toEqual(['positions.id', 'players.position_id']);
    });

    it('orders by era start date, era id, competition start date, competition id, trophy id, then the award row id, all descending', async () => {
      const { chains } = await build([]);

      await service.listByCoach(7, 20);

      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 3))).toEqual(
        ['competitions.id'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 3))).toContain(' desc');
      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 4))).toEqual(
        ['trophies.id'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 4))).toContain(' desc');
      // Awards of one trophy in one competition can differ only by team or
      // player, so the award row's own id is the key that separates them.
      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 5))).toEqual(
        ['trophy_awards.id'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 5))).toContain(' desc');

      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 0))).toEqual(
        ['eras.start_date'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 0))).toContain(' desc');
      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 1))).toEqual(
        ['eras.id'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 1))).toContain(' desc');
      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 2))).toEqual(
        ['competitions.start_date'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 2))).toContain(' desc');
    });

    it('selects the winning team alongside the honor and era columns', async () => {
      const { db } = await build([]);

      await service.listByCoach(7, 20);

      expect(selectedKeys(db.select)).toEqual([
        'trophyId',
        'trophyName',
        'competitionName',
        'competitionStartDate',
        'eraId',
        'eraName',
        'eraStartDate',
        'eraEndDate',
        'teamId',
        'teamName',
        'playerId',
        'playerName',
        'playerPositionId',
        'playerPositionName',
        'playerIsStarPlayer',
      ]);
    });

    it('returns an empty list when the coach has won nothing', async () => {
      await build([]);

      await expect(service.listByCoach(7, 20)).resolves.toEqual([]);
    });
  });

  describe('countByCoach', () => {
    it('returns the total number of honors across the coach teams', async () => {
      const { db, chains } = await build([{ count: 23 }]);

      await expect(service.countByCoach(7)).resolves.toBe(23);

      expect(db.select).toHaveBeenCalledTimes(1);
      expect(selectedKeys(db.select)).toEqual(['count']);
      expect(extractFilterValues(firstCallArg(chains[0].where))).toBe(7);
    });

    it('counts through team eras and teams, filtering on the team coach', async () => {
      const { chains } = await build([{ count: 0 }]);

      await service.countByCoach(7);

      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 0, 1)),
      ).toEqual(['team_eras.id', 'trophy_awards.team_era_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 1, 1)),
      ).toEqual(['teams.id', 'team_eras.team_id']);
      expect(extractJoinColumns(firstCallArg(chains[0].where))).toEqual([
        'teams.coach_id',
      ]);
    });

    it('returns zero when the coach has won nothing', async () => {
      await build([{ count: 0 }]);

      await expect(service.countByCoach(7)).resolves.toBe(0);
    });
  });

  describe('listByPlayer', () => {
    const mvp = {
      trophyId: 2,
      trophyName: 'MVP',
      competitionId: 50,
      competitionName: 'Major Season 24',
      competitionStartDate: '2024-01-15',
    };
    const mostViolent = {
      trophyId: 3,
      trophyName: 'Most Violent Player',
      competitionId: 49,
      competitionName: 'Minor Season 23',
      competitionStartDate: '2023-01-15',
    };

    it('returns the honors of the requested player, capped at the limit', async () => {
      const { chains } = await build([mvp, mostViolent]);

      await expect(service.listByPlayer(40, 30)).resolves.toEqual([
        mvp,
        mostViolent,
      ]);

      expect(chains[0].limit).toHaveBeenCalledWith(30);
      expect(extractFilterValues(firstCallArg(chains[0].where))).toBe(40);
    });

    it('filters on the award row own player, with no join through team eras', async () => {
      const { chains } = await build([]);

      await service.listByPlayer(40, 30);

      expect(extractJoinColumns(firstCallArg(chains[0].where))).toEqual([
        'trophy_awards.player_id',
      ]);
      expect(chains[0].leftJoin).not.toHaveBeenCalled();
      expect(chains[0].innerJoin).toHaveBeenCalledTimes(2);
    });

    it('selects the trophy and competition columns the honors are read back through', async () => {
      const { db } = await build([]);

      await service.listByPlayer(40, 30);

      expect(selectedKeys(db.select)).toEqual([
        'trophyId',
        'trophyName',
        'competitionId',
        'competitionName',
        'competitionStartDate',
      ]);
    });

    it('joins trophies and competitions only', async () => {
      const { chains } = await build([]);

      await service.listByPlayer(40, 30);

      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 0, 1)),
      ).toEqual(['trophies.id', 'trophy_awards.trophy_id']);
      expect(
        extractJoinColumns(firstCallArg(chains[0].innerJoin, 1, 1)),
      ).toEqual(['competitions.id', 'trophy_awards.competition_id']);
    });

    it('orders by competition start date, then competition id and trophy id as tiebreakers, all descending', async () => {
      const { chains } = await build([mvp, mostViolent]);

      await service.listByPlayer(40, 30);

      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 0))).toEqual(
        ['competitions.start_date'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 0))).toContain(' desc');
      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 1))).toEqual(
        ['competitions.id'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 1))).toContain(' desc');
      expect(extractJoinColumns(firstCallArg(chains[0].orderBy, 0, 2))).toEqual(
        ['trophies.id'],
      );
      expect(sqlText(firstCallArg(chains[0].orderBy, 0, 2))).toContain(' desc');
    });

    it('passes the caller-supplied limit through unchanged', async () => {
      const { chains } = await build([]);

      await service.listByPlayer(40, 5);

      expect(chains[0].limit).toHaveBeenCalledWith(5);
    });

    it('returns an empty list when the player has won nothing', async () => {
      await build([]);

      await expect(service.listByPlayer(40, 30)).resolves.toEqual([]);
    });
  });

  describe('countByPlayer', () => {
    it('returns the total number of honors the player has', async () => {
      const { db, chains } = await build([{ count: 4 }]);

      await expect(service.countByPlayer(40)).resolves.toBe(4);

      expect(db.select).toHaveBeenCalledTimes(1);
      expect(selectedKeys(db.select)).toEqual(['count']);
      expect(extractFilterValues(firstCallArg(chains[0].where))).toBe(40);
    });

    it('counts award rows directly, without joining team eras', async () => {
      const { chains } = await build([{ count: 4 }]);

      await service.countByPlayer(40);

      expect(chains[0].innerJoin).not.toHaveBeenCalled();
      expect(extractJoinColumns(firstCallArg(chains[0].where))).toEqual([
        'trophy_awards.player_id',
      ]);
    });

    it('returns zero when the player has won nothing', async () => {
      await build([{ count: 0 }]);

      await expect(service.countByPlayer(40)).resolves.toBe(0);
    });
  });
});
