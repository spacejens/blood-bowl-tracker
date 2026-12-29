import 'reflect-metadata';

import type { Db, NewMatchEvent } from '@blood-bowl-tracker/db';
import {
  eq,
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
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { MatchFeatsService } from '../src/nominations/match-feats.service';
import { NominationsQueriesModule } from '../src/nominations/nominations-queries.module';
import { makeDbModule } from './db-module';
import { connectTestDb, insertOne } from './e2e-database';
import type { LeagueFixture } from './match-fixtures';
import { joinEra, planMatch, seedLeague, seedTeam } from './match-fixtures';

interface PlayedMatch {
  id: number;
  /** Match team ids. */
  home: number;
  away: number;
}

describe('MatchFeatsService (real Postgres)', () => {
  let db: Db;
  let service: MatchFeatsService;
  let league: LeagueFixture;
  let homeId: number;
  let awayId: number;
  let positionId: number;
  let starPositionId: number;
  let playerId: number;

  beforeAll(async () => {
    db = await connectTestDb();
    const moduleRef = await Test.createTestingModule({
      imports: [makeDbModule(db), NominationsQueriesModule],
    }).compile();
    service = moduleRef.get(MatchFeatsService);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    league = await seedLeague(db, 'A');
    homeId = await joinEra(db, await seedTeam(db, 'Reavers'), league.eraId);
    awayId = await joinEra(db, await seedTeam(db, 'Gougers'), league.eraId);
    positionId = await addPosition('Blitzer', false);
    starPositionId = await addPosition('Star', true);
    playerId = await addPlayer({ name: 'Griff', teamEraId: homeId });
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  async function addPosition(
    name: string,
    isStarPlayer: boolean,
  ): Promise<number> {
    const position = await insertOne(
      db.insert(positions).values({ name, isStarPlayer }).returning(),
    );
    return position.id;
  }

  async function addPlayer(values: {
    name: string;
    teamEraId: number;
    positionId?: number;
    sppTotal?: number;
  }): Promise<number> {
    const player = await insertOne(
      db
        .insert(players)
        .values({ positionId, ...values })
        .returning(),
    );
    return player.id;
  }

  /** A match on a day of March 2020, won by the home team. */
  async function play(day: number): Promise<PlayedMatch> {
    const match = await insertOne(
      db
        .insert(matches)
        .values({
          competitionId: league.competitionId,
          playedAt: new Date(Date.UTC(2020, 2, day, 12)),
          name: `Match ${day}`,
          category: 'normal',
        })
        .returning(),
    );
    const addTeam = async (teamEraId: number) => {
      const matchTeam = await insertOne(
        db
          .insert(matchTeams)
          .values({ matchId: match.id, teamEraId })
          .returning(),
      );
      return matchTeam.id;
    };
    const home = await addTeam(homeId);
    const away = await addTeam(awayId);
    await db
      .update(matches)
      .set({ winningMatchTeamId: home })
      .where(eq(matches.id, match.id));
    return { id: match.id, home, away };
  }

  const touchdown = (
    match: PlayedMatch,
    actingPlayerId: number,
    sppValue: number,
  ): NewMatchEvent => ({
    matchId: match.id,
    actionType: 'touchdown',
    actingPlayerId,
    actingMatchTeamId: actingPlayerId === playerId ? match.home : match.away,
    sppValue,
  });

  const kill = (match: PlayedMatch, victimId: number): NewMatchEvent => ({
    matchId: match.id,
    actionType: 'death',
    actingPlayerId: playerId,
    actingMatchTeamId: match.home,
    consequenceType: 'death',
    consequencePlayerId: victimId,
    consequenceMatchTeamId: match.away,
    sppValue: 2,
  });

  it.each([
    {
      sppTotal: 40,
      feats: [{ kind: 'veteran_slayer', victimName: 'Varag', careerSpp: 31 }],
    },
    { sppTotal: 39, feats: undefined },
  ])(
    'counts the career SPP of a victim with $sppTotal in total up to the match',
    async ({ sppTotal, feats }) => {
      const victimId = await addPlayer({
        name: 'Varag',
        teamEraId: awayId,
        sppTotal,
      });
      const earlier = await play(1);
      const current = await play(2);
      const later = await play(3);
      await db
        .insert(matchEvents)
        .values([
          touchdown(earlier, victimId, 5),
          touchdown(current, victimId, 4),
          touchdown(later, victimId, 5),
          kill(current, victimId),
        ]);

      await expect(service.findByMatch(current.id)).resolves.toEqual({
        competitionId: league.competitionId,
        players: feats === undefined ? [] : [{ playerId, feats }],
      });
    },
  );

  it('recognises a killed star player', async () => {
    const starId = await addPlayer({
      name: 'Morg',
      teamEraId: awayId,
      positionId: starPositionId,
    });
    const match = await play(1);
    await db.insert(matchEvents).values(kill(match, starId));

    await expect(service.findByMatch(match.id)).resolves.toEqual({
      competitionId: league.competitionId,
      players: [
        { playerId, feats: [{ kind: 'star_slayer', victimName: 'Morg' }] },
      ],
    });
  });

  it('recognises a win carried by one scorer', async () => {
    const match = await play(1);
    await db
      .insert(matchEvents)
      .values(Array.from({ length: 4 }, () => touchdown(match, playerId, 3)));

    await expect(service.findByMatch(match.id)).resolves.toEqual({
      competitionId: league.competitionId,
      players: [
        {
          playerId,
          feats: [
            { kind: 'carried_the_win', spp: 12 },
            { kind: 'big_haul', spp: 12 },
            { kind: 'touchdowns', count: 4 },
          ],
        },
      ],
    });
  });

  it('finds nothing for a match still to be played', async () => {
    const matchId = await planMatch(db, {
      competitionId: league.competitionId,
      teamEraIds: [homeId, awayId],
    });

    await expect(service.findByMatch(matchId)).resolves.toBeUndefined();
  });
});
