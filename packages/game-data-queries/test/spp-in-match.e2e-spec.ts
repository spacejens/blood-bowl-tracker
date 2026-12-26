import 'reflect-metadata';

import type { Db } from '@blood-bowl-tracker/db';
import {
  DB,
  matches,
  matchEvents,
  matchTeams,
  players,
  positions,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import { MatchScopeFilterService } from '@blood-bowl-tracker/game-data';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { SppInMatchService } from '../src/spp/spp-in-match.service';
import { connectTestDb, insertOne } from './e2e-database';
import { joinEra, seedLeague, seedTeam } from './match-fixtures';

interface ScoringSide {
  teamEraId: number;
  /** One touchdown event per entry, by `playerId`, awarding `sppValue`. */
  events: { playerId: number; sppValue: number | null }[];
}

interface PlayMatchOptions {
  competitionId: number;
  /** Day of March 2020 the match is played on. */
  day: number;
  sides: ScoringSide[];
}

/** One two-sided match whose events carry an acting player and an SPP value. */
async function playMatch(db: Db, options: PlayMatchOptions): Promise<void> {
  const match = await insertOne(
    db
      .insert(matches)
      .values({
        competitionId: options.competitionId,
        playedAt: new Date(Date.UTC(2020, 2, options.day, 12)),
        name: `Match ${options.day}`,
        category: 'normal',
      })
      .returning(),
  );
  for (const side of options.sides) {
    const matchTeam = await insertOne(
      db
        .insert(matchTeams)
        .values({ matchId: match.id, teamEraId: side.teamEraId, score: 0 })
        .returning(),
    );
    if (side.events.length > 0) {
      await db.insert(matchEvents).values(
        side.events.map((event) => ({
          matchId: match.id,
          actingMatchTeamId: matchTeam.id,
          actingPlayerId: event.playerId,
          actionType: 'touchdown' as const,
          sppValue: event.sppValue,
        })),
      );
    }
  }
}

async function seedPlayer(
  db: Db,
  values: { name: string; teamEraId: number; positionId: number },
): Promise<number> {
  const player = await insertOne(db.insert(players).values(values).returning());
  return player.id;
}

async function seedPosition(db: Db, isStarPlayer: boolean): Promise<number> {
  const position = await insertOne(
    db
      .insert(positions)
      .values({ name: isStarPlayer ? 'Star' : 'Lineman', isStarPlayer })
      .returning(),
  );
  return position.id;
}

describe('SppInMatchService (real Postgres)', () => {
  let db: Db;
  let service: SppInMatchService;

  beforeAll(async () => {
    db = await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    // Same Test.createTestingModule shape as the unit specs; DB is a real
    // migrated database instead of mockDb(), which is the point of an e2e spec.
    const moduleRef = await Test.createTestingModule({
      providers: [
        SppInMatchService,
        MatchScopeFilterService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(SppInMatchService);
  });

  it('sums each player SPP per match and labels both teams, date, category, competition and era', async () => {
    const league = await seedLeague(db, 'One');
    const reaversId = await seedTeam(db, 'Reavers');
    const orcsId = await seedTeam(db, 'Orcs');
    const reavers = await joinEra(db, reaversId, league.eraId);
    const orcs = await joinEra(db, orcsId, league.eraId);
    const lineman = await seedPosition(db, false);
    const griff = await seedPlayer(db, {
      name: 'Griff',
      teamEraId: reavers,
      positionId: lineman,
    });
    const varag = await seedPlayer(db, {
      name: 'Varag',
      teamEraId: orcs,
      positionId: lineman,
    });
    await playMatch(db, {
      competitionId: league.competitionId,
      day: 1,
      sides: [
        {
          teamEraId: reavers,
          events: [
            { playerId: griff, sppValue: 3 },
            { playerId: griff, sppValue: 4 },
          ],
        },
        { teamEraId: orcs, events: [{ playerId: varag, sppValue: 2 }] },
      ],
    });
    await playMatch(db, {
      competitionId: league.competitionId,
      day: 2,
      sides: [
        { teamEraId: reavers, events: [{ playerId: griff, sppValue: 3 }] },
        { teamEraId: orcs, events: [] },
      ],
    });

    const shared = {
      category: 'normal',
      competitionId: league.competitionId,
      competitionName: 'Season One 1',
      eraName: 'Era One',
    };
    const griffForReavers = {
      playerId: griff,
      name: 'Griff',
      teamId: reaversId,
      teamName: 'Reavers',
      opponents: [{ teamId: orcsId, teamName: 'Orcs' }],
      ...shared,
    };
    await expect(service.topPlayersBySppInMatch({}, 21)).resolves.toEqual([
      { ...griffForReavers, count: 7, date: '2020-03-01' },
      { ...griffForReavers, count: 3, date: '2020-03-02' },
      {
        playerId: varag,
        name: 'Varag',
        teamId: orcsId,
        teamName: 'Orcs',
        opponents: [{ teamId: reaversId, teamName: 'Reavers' }],
        count: 2,
        date: '2020-03-01',
        ...shared,
      },
    ]);
  });

  it('leaves out zero-SPP matches and star players', async () => {
    const league = await seedLeague(db, 'One');
    const reavers = await joinEra(
      db,
      await seedTeam(db, 'Reavers'),
      league.eraId,
    );
    const orcs = await joinEra(db, await seedTeam(db, 'Orcs'), league.eraId);
    const griff = await seedPlayer(db, {
      name: 'Griff',
      teamEraId: reavers,
      positionId: await seedPosition(db, false),
    });
    const morg = await seedPlayer(db, {
      name: 'Morg',
      teamEraId: orcs,
      positionId: await seedPosition(db, true),
    });
    await playMatch(db, {
      competitionId: league.competitionId,
      day: 1,
      sides: [
        {
          teamEraId: reavers,
          events: [
            { playerId: griff, sppValue: 0 },
            { playerId: griff, sppValue: null },
          ],
        },
        { teamEraId: orcs, events: [{ playerId: morg, sppValue: 5 }] },
      ],
    });

    await expect(service.topPlayersBySppInMatch({}, 21)).resolves.toEqual([]);
  });

  it('scopes to one era', async () => {
    const one = await seedLeague(db, 'One');
    const two = await seedLeague(db, 'Two');
    const lineman = await seedPosition(db, false);
    for (const league of [one, two]) {
      const home = await joinEra(
        db,
        await seedTeam(db, `Home ${league.eraId}`),
        league.eraId,
      );
      const away = await joinEra(
        db,
        await seedTeam(db, `Away ${league.eraId}`),
        league.eraId,
      );
      const scorer = await seedPlayer(db, {
        name: `Scorer ${league.eraId}`,
        teamEraId: home,
        positionId: lineman,
      });
      await playMatch(db, {
        competitionId: league.competitionId,
        day: 1,
        sides: [
          { teamEraId: home, events: [{ playerId: scorer, sppValue: 3 }] },
          { teamEraId: away, events: [] },
        ],
      });
    }

    const rows = await service.topPlayersBySppInMatch({ eraId: two.eraId }, 21);
    expect(rows.map((row) => row.name)).toEqual([`Scorer ${two.eraId}`]);
    expect(rows[0]?.eraName).toBe('Era Two');
  });

  it("labels the match with its competition's era, not the acting team's era", async () => {
    const teamLeague = await seedLeague(db, 'One');
    const competitionLeague = await seedLeague(db, 'Two');
    const lineman = await seedPosition(db, false);
    const home = await joinEra(
      db,
      await seedTeam(db, 'Home'),
      teamLeague.eraId,
    );
    const away = await joinEra(
      db,
      await seedTeam(db, 'Away'),
      teamLeague.eraId,
    );
    const scorer = await seedPlayer(db, {
      name: 'Scorer',
      teamEraId: home,
      positionId: lineman,
    });
    await playMatch(db, {
      competitionId: competitionLeague.competitionId,
      day: 1,
      sides: [
        { teamEraId: home, events: [{ playerId: scorer, sppValue: 3 }] },
        { teamEraId: away, events: [] },
      ],
    });

    const unscoped = await service.topPlayersBySppInMatch({}, 21);
    expect(unscoped.map((row) => row.eraName)).toEqual(['Era Two']);
    const byTeamEra = await service.topPlayersBySppInMatch(
      { eraId: teamLeague.eraId },
      21,
    );
    expect(byTeamEra.map((row) => row.eraName)).toEqual(['Era Two']);
    await expect(
      service.topPlayersBySppInMatch({ eraId: competitionLeague.eraId }, 21),
    ).resolves.toEqual([]);
  });

  it('sums every non-star player of a team per match and labels both teams, date, category, competition and era', async () => {
    const league = await seedLeague(db, 'One');
    const reaversId = await seedTeam(db, 'Reavers');
    const orcsId = await seedTeam(db, 'Orcs');
    const reavers = await joinEra(db, reaversId, league.eraId);
    const orcs = await joinEra(db, orcsId, league.eraId);
    const lineman = await seedPosition(db, false);
    const griff = await seedPlayer(db, {
      name: 'Griff',
      teamEraId: reavers,
      positionId: lineman,
    });
    const rookie = await seedPlayer(db, {
      name: 'Rookie',
      teamEraId: reavers,
      positionId: lineman,
    });
    const varag = await seedPlayer(db, {
      name: 'Varag',
      teamEraId: orcs,
      positionId: lineman,
    });
    await playMatch(db, {
      competitionId: league.competitionId,
      day: 1,
      sides: [
        {
          teamEraId: reavers,
          events: [
            { playerId: griff, sppValue: 3 },
            { playerId: griff, sppValue: 4 },
            { playerId: rookie, sppValue: 2 },
          ],
        },
        { teamEraId: orcs, events: [{ playerId: varag, sppValue: 2 }] },
      ],
    });
    await playMatch(db, {
      competitionId: league.competitionId,
      day: 2,
      sides: [
        { teamEraId: reavers, events: [{ playerId: rookie, sppValue: 3 }] },
        { teamEraId: orcs, events: [] },
      ],
    });

    const shared = {
      category: 'normal',
      competitionId: league.competitionId,
      competitionName: 'Season One 1',
      eraName: 'Era One',
    };
    const reaversVsOrcs = {
      teamId: reaversId,
      teamName: 'Reavers',
      opponents: [{ teamId: orcsId, teamName: 'Orcs' }],
      ...shared,
    };
    await expect(service.topTeamsBySppInMatch({}, 21)).resolves.toEqual([
      { ...reaversVsOrcs, count: 9, date: '2020-03-01' },
      { ...reaversVsOrcs, count: 3, date: '2020-03-02' },
      {
        teamId: orcsId,
        teamName: 'Orcs',
        opponents: [{ teamId: reaversId, teamName: 'Reavers' }],
        count: 2,
        date: '2020-03-01',
        ...shared,
      },
    ]);
  });

  it('leaves out zero-SPP team matches and star-player-only team matches', async () => {
    const league = await seedLeague(db, 'One');
    const reavers = await joinEra(
      db,
      await seedTeam(db, 'Reavers'),
      league.eraId,
    );
    const orcs = await joinEra(db, await seedTeam(db, 'Orcs'), league.eraId);
    const griff = await seedPlayer(db, {
      name: 'Griff',
      teamEraId: reavers,
      positionId: await seedPosition(db, false),
    });
    const morg = await seedPlayer(db, {
      name: 'Morg',
      teamEraId: orcs,
      positionId: await seedPosition(db, true),
    });
    await playMatch(db, {
      competitionId: league.competitionId,
      day: 1,
      sides: [
        {
          teamEraId: reavers,
          events: [
            { playerId: griff, sppValue: 0 },
            { playerId: griff, sppValue: null },
          ],
        },
        { teamEraId: orcs, events: [{ playerId: morg, sppValue: 5 }] },
      ],
    });

    await expect(service.topTeamsBySppInMatch({}, 21)).resolves.toEqual([]);
  });

  it('does not count a star player toward the team sum', async () => {
    const league = await seedLeague(db, 'One');
    const reaversId = await seedTeam(db, 'Reavers');
    const reavers = await joinEra(db, reaversId, league.eraId);
    const orcs = await joinEra(db, await seedTeam(db, 'Orcs'), league.eraId);
    const griff = await seedPlayer(db, {
      name: 'Griff',
      teamEraId: reavers,
      positionId: await seedPosition(db, false),
    });
    const morg = await seedPlayer(db, {
      name: 'Morg',
      teamEraId: reavers,
      positionId: await seedPosition(db, true),
    });
    await playMatch(db, {
      competitionId: league.competitionId,
      day: 1,
      sides: [
        {
          teamEraId: reavers,
          events: [
            { playerId: griff, sppValue: 3 },
            { playerId: morg, sppValue: 5 },
          ],
        },
        { teamEraId: orcs, events: [] },
      ],
    });

    const rows = await service.topTeamsBySppInMatch({}, 21);
    expect(rows.map((row) => [row.teamId, row.count])).toEqual([
      [reaversId, 3],
    ]);
  });

  describe('a merged four-team final', () => {
    async function playMergedFinal(): Promise<{
      griff: number;
      rookie: number;
      teamIds: number[];
    }> {
      const league = await seedLeague(db, 'One');
      const lineman = await seedPosition(db, false);
      const teamIds: number[] = [];
      const sides: ScoringSide[] = [];
      const players: number[] = [];
      for (const name of ['Reavers', 'Orcs', 'Elves', 'Dwarfs']) {
        const teamId = await seedTeam(db, name);
        const teamEraId = await joinEra(db, teamId, league.eraId);
        const playerId = await seedPlayer(db, {
          name: `${name} Player`,
          teamEraId,
          positionId: lineman,
        });
        teamIds.push(teamId);
        players.push(playerId);
        sides.push({ teamEraId, events: [] });
      }
      const firstSide = defined(sides[0]);
      const griff = defined(players[0]);
      const rookie = await seedPlayer(db, {
        name: 'Rookie',
        teamEraId: firstSide.teamEraId,
        positionId: lineman,
      });
      firstSide.events = [
        { playerId: griff, sppValue: 3 },
        { playerId: griff, sppValue: 4 },
        { playerId: rookie, sppValue: 2 },
      ];
      await playMatch(db, {
        competitionId: league.competitionId,
        day: 1,
        sides,
      });
      return { griff, rookie, teamIds };
    }

    it('lists one team row with every other side as an opponent and the SPP counted once', async () => {
      const { teamIds } = await playMergedFinal();

      const rows = await service.topTeamsBySppInMatch({}, 21);

      expect(rows).toHaveLength(1);
      expect(rows[0]?.teamId).toBe(defined(teamIds[0]));
      expect(rows[0]?.count).toBe(9);
      expect(rows[0]?.opponents).toEqual([
        { teamId: teamIds[1], teamName: 'Orcs' },
        { teamId: teamIds[2], teamName: 'Elves' },
        { teamId: teamIds[3], teamName: 'Dwarfs' },
      ]);
    });

    it('lists one row per player with every other side as an opponent and the SPP counted once', async () => {
      const { griff, rookie, teamIds } = await playMergedFinal();

      const rows = await service.topPlayersBySppInMatch({}, 21);

      expect(rows.map((row) => [row.playerId, row.count])).toEqual([
        [griff, 7],
        [rookie, 2],
      ]);
      for (const row of rows) {
        expect(row.opponents).toEqual([
          { teamId: teamIds[1], teamName: 'Orcs' },
          { teamId: teamIds[2], teamName: 'Elves' },
          { teamId: teamIds[3], teamName: 'Dwarfs' },
        ]);
      }
    });
  });

  it('leaves out a match recorded with only one side', async () => {
    const league = await seedLeague(db, 'One');
    const reavers = await joinEra(
      db,
      await seedTeam(db, 'Reavers'),
      league.eraId,
    );
    const griff = await seedPlayer(db, {
      name: 'Griff',
      teamEraId: reavers,
      positionId: await seedPosition(db, false),
    });
    await playMatch(db, {
      competitionId: league.competitionId,
      day: 1,
      sides: [
        { teamEraId: reavers, events: [{ playerId: griff, sppValue: 3 }] },
      ],
    });

    await expect(service.topTeamsBySppInMatch({}, 21)).resolves.toEqual([]);
    await expect(service.topPlayersBySppInMatch({}, 21)).resolves.toEqual([]);
  });

  it('scopes the team ranking to one era', async () => {
    const one = await seedLeague(db, 'One');
    const two = await seedLeague(db, 'Two');
    const lineman = await seedPosition(db, false);
    for (const league of [one, two]) {
      const home = await joinEra(
        db,
        await seedTeam(db, `Home ${league.eraId}`),
        league.eraId,
      );
      const away = await joinEra(
        db,
        await seedTeam(db, `Away ${league.eraId}`),
        league.eraId,
      );
      const scorer = await seedPlayer(db, {
        name: `Scorer ${league.eraId}`,
        teamEraId: home,
        positionId: lineman,
      });
      await playMatch(db, {
        competitionId: league.competitionId,
        day: 1,
        sides: [
          { teamEraId: home, events: [{ playerId: scorer, sppValue: 3 }] },
          { teamEraId: away, events: [] },
        ],
      });
    }

    const rows = await service.topTeamsBySppInMatch({ eraId: two.eraId }, 21);
    expect(rows.map((row) => row.teamName)).toEqual([`Home ${two.eraId}`]);
    expect(rows[0]?.eraName).toBe('Era Two');
  });

  describe('players by matches with SPP gained', () => {
    it('counts each match once per player, however many SPP events it has, most matches first', async () => {
      const league = await seedLeague(db, 'One');
      const reavers = await joinEra(
        db,
        await seedTeam(db, 'Reavers'),
        league.eraId,
      );
      const orcs = await joinEra(db, await seedTeam(db, 'Orcs'), league.eraId);
      const lineman = await seedPosition(db, false);
      const griff = await seedPlayer(db, {
        name: 'Griff',
        teamEraId: reavers,
        positionId: lineman,
      });
      const varag = await seedPlayer(db, {
        name: 'Varag',
        teamEraId: orcs,
        positionId: lineman,
      });
      await playMatch(db, {
        competitionId: league.competitionId,
        day: 1,
        sides: [
          {
            teamEraId: reavers,
            events: [
              { playerId: griff, sppValue: 3 },
              { playerId: griff, sppValue: 4 },
            ],
          },
          { teamEraId: orcs, events: [{ playerId: varag, sppValue: 2 }] },
        ],
      });
      await playMatch(db, {
        competitionId: league.competitionId,
        day: 2,
        sides: [
          { teamEraId: reavers, events: [{ playerId: griff, sppValue: 1 }] },
          { teamEraId: orcs, events: [] },
        ],
      });

      await expect(service.topPlayersByMatchesWithSpp({}, 21)).resolves.toEqual(
        [
          { playerId: griff, name: 'Griff', count: 2 },
          { playerId: varag, name: 'Varag', count: 1 },
        ],
      );
    });

    it('does not count zero-SPP matches, star players or one-sided matches', async () => {
      const league = await seedLeague(db, 'One');
      const reavers = await joinEra(
        db,
        await seedTeam(db, 'Reavers'),
        league.eraId,
      );
      const orcs = await joinEra(db, await seedTeam(db, 'Orcs'), league.eraId);
      const griff = await seedPlayer(db, {
        name: 'Griff',
        teamEraId: reavers,
        positionId: await seedPosition(db, false),
      });
      const morg = await seedPlayer(db, {
        name: 'Morg',
        teamEraId: orcs,
        positionId: await seedPosition(db, true),
      });
      await playMatch(db, {
        competitionId: league.competitionId,
        day: 1,
        sides: [
          {
            teamEraId: reavers,
            events: [
              { playerId: griff, sppValue: 2 },
              { playerId: griff, sppValue: -2 },
              { playerId: griff, sppValue: null },
            ],
          },
          { teamEraId: orcs, events: [{ playerId: morg, sppValue: 5 }] },
        ],
      });
      await playMatch(db, {
        competitionId: league.competitionId,
        day: 2,
        sides: [
          { teamEraId: reavers, events: [{ playerId: griff, sppValue: 3 }] },
        ],
      });

      await expect(service.topPlayersByMatchesWithSpp({}, 21)).resolves.toEqual(
        [],
      );
    });

    it('scopes to one era', async () => {
      const one = await seedLeague(db, 'One');
      const two = await seedLeague(db, 'Two');
      const lineman = await seedPosition(db, false);
      for (const league of [one, two]) {
        const home = await joinEra(
          db,
          await seedTeam(db, `Home ${league.eraId}`),
          league.eraId,
        );
        const away = await joinEra(
          db,
          await seedTeam(db, `Away ${league.eraId}`),
          league.eraId,
        );
        const scorer = await seedPlayer(db, {
          name: `Scorer ${league.eraId}`,
          teamEraId: home,
          positionId: lineman,
        });
        await playMatch(db, {
          competitionId: league.competitionId,
          day: 1,
          sides: [
            { teamEraId: home, events: [{ playerId: scorer, sppValue: 3 }] },
            { teamEraId: away, events: [] },
          ],
        });
      }

      const rows = await service.topPlayersByMatchesWithSpp(
        { eraId: two.eraId },
        21,
      );
      expect(rows.map((row) => [row.name, row.count])).toEqual([
        [`Scorer ${two.eraId}`, 1],
      ]);
    });
  });
});
