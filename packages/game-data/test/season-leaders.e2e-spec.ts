import type { Db } from '@blood-bowl-tracker/db';
import {
  competitionGroups,
  competitions,
  DB,
  eq,
  matches,
  matchEvents,
  matchTeams,
  players,
  positions,
  trophies,
  trophyAwardRuleMatchEventTypes,
} from '@blood-bowl-tracker/db';
import {
  closeTestDb,
  resetGameDataTables,
} from '@blood-bowl-tracker/db/test-helpers';
import type { ActionType } from '@blood-bowl-tracker/domain-enums';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { MatchScopeFilterService } from '../src/shared/match-scope-filter.service';
import { MaxCountTrophyRuleService } from '../src/trophy-awards/max-count-trophy-rule.service';
import { MaxSppSumTrophyRuleService } from '../src/trophy-awards/max-spp-sum-trophy-rule.service';
import { MaxTrophyLeadersService } from '../src/trophy-awards/max-trophy-leaders.service';
import { SeasonLeadersService } from '../src/trophy-awards/season-leaders.service';
import { TrophyRuleEventTypeFilterService } from '../src/trophy-awards/trophy-rule-event-type-filter.service';
import { TrophyRulePositionFilterService } from '../src/trophy-awards/trophy-rule-position-filter.service';
import { TrophyRulesService } from '../src/trophy-awards/trophy-rules.service';
import { TrophyTiedWinnersService } from '../src/trophy-awards/trophy-tied-winners.service';
import { connectTestDb, insertOne } from './e2e-database';
import { seedMatchFixtures } from './match-fixtures.test-helpers';

/**
 * The leaders against the real schema: which trophies count, the figures and
 * the tie cutoff.
 */
describe('season leaders (real Postgres)', () => {
  let db: Db;
  let service: SeasonLeadersService;
  let competitionId: number;
  let competitionGroupId: number;
  let teamEraId: number;
  let positionId: number;
  let matchId: number;
  let matchTeamId: number;

  beforeAll(async () => {
    db = await connectTestDb();
    const moduleRef = await Test.createTestingModule({
      providers: [
        SeasonLeadersService,
        TrophyRulesService,
        MaxTrophyLeadersService,
        MaxCountTrophyRuleService,
        MaxSppSumTrophyRuleService,
        TrophyRuleEventTypeFilterService,
        TrophyRulePositionFilterService,
        TrophyTiedWinnersService,
        MatchScopeFilterService,
        { provide: DB, useValue: db },
      ],
    }).compile();
    service = moduleRef.get(SeasonLeadersService);
  });

  afterAll(async () => {
    await closeTestDb(db);
  });

  beforeEach(async () => {
    await resetGameDataTables(db);
    const fixtures = await seedMatchFixtures(db);
    ({ competitionId } = fixtures);
    [teamEraId] = fixtures.teamEraIds;
    const [competition] = await db
      .select()
      .from(competitions)
      .where(eq(competitions.id, competitionId));
    ({ competitionGroupId } = defined(competition));
    const position = await insertOne(
      db
        .insert(positions)
        .values({ name: 'Blitzer', isStarPlayer: false })
        .returning(),
    );
    positionId = position.id;
    const match = await insertOne(
      db
        .insert(matches)
        .values({
          competitionId,
          name: 'Round 1',
          category: 'normal',
          playedAt: new Date('2026-12-01T18:00:00Z'),
        })
        .returning(),
    );
    matchId = match.id;
    const matchTeam = await insertOne(
      db.insert(matchTeams).values({ matchId, teamEraId }).returning(),
    );
    matchTeamId = matchTeam.id;
  });

  /** A player with one event of the type per SPP value given. */
  const addPlayer = async (
    name: string,
    actionType: ActionType,
    sppValues: readonly number[],
  ): Promise<number> => {
    const player = await insertOne(
      db.insert(players).values({ name, teamEraId, positionId }).returning(),
    );
    await db.insert(matchEvents).values(
      sppValues.map((sppValue) => ({
        matchId,
        actingMatchTeamId: matchTeamId,
        actingPlayerId: player.id,
        actionType,
        sppValue,
      })),
    );
    return player.id;
  };

  const addTrophy = async (
    name: string,
    values: {
      sortOrder: number;
      tieCutoff?: number;
      actionType?: ActionType;
      nominates?: boolean;
      leagueId?: number;
    },
  ): Promise<void> => {
    const trophy = await insertOne(
      db
        .insert(trophies)
        .values({
          name,
          recipientKind: 'player',
          sortOrder: values.sortOrder,
          ...(values.leagueId === undefined
            ? { competitionGroupId }
            : { leagueId: values.leagueId }),
          awardRuleKind:
            values.actionType === undefined ? 'max_spp_sum' : 'max_count',
          awardProcedure: null,
          awardRuleRole: 'acting',
          awardRuleTieCutoff: values.tieCutoff ?? 4,
          nominatesSeasonLeaders: values.nominates ?? true,
        })
        .returning(),
    );
    if (values.actionType !== undefined) {
      await db
        .insert(trophyAwardRuleMatchEventTypes)
        .values({ trophyId: trophy.id, actionType: values.actionType });
    }
  };

  it('finds the leaders of the flagged trophies, in sort order', async () => {
    await addTrophy('Most SPP', { sortOrder: 20 });
    await addTrophy('Top Scorer', { sortOrder: 10, actionType: 'touchdown' });
    await addTrophy('Top Thrower', {
      sortOrder: 5,
      actionType: 'completion',
      nominates: false,
    });
    const scorer = await addPlayer('Scorer', 'touchdown', [3, 3]);
    const thrower = await addPlayer('Thrower', 'completion', [9]);

    await expect(service.find(competitionId)).resolves.toMatchObject([
      { trophyName: 'Top Scorer', figure: 2, playerIds: [scorer] },
      { trophyName: 'Most SPP', figure: 9, playerIds: [thrower] },
    ]);
  });

  it('counts a flagged trophy awarded across the whole league', async () => {
    const group = await insertOne(
      db
        .select()
        .from(competitionGroups)
        .where(eq(competitionGroups.id, competitionGroupId)),
    );
    await addTrophy('League Scorer', {
      sortOrder: 10,
      actionType: 'touchdown',
      leagueId: group.leagueId,
    });
    const scorer = await addPlayer('Scorer', 'touchdown', [3]);

    await expect(service.find(competitionId)).resolves.toMatchObject([
      { trophyName: 'League Scorer', figure: 1, playerIds: [scorer] },
    ]);
  });

  it('finds all players of a tie within the cutoff', async () => {
    await addTrophy('Top Scorer', {
      sortOrder: 10,
      tieCutoff: 2,
      actionType: 'touchdown',
    });
    const tied = [
      await addPlayer('A', 'touchdown', [3]),
      await addPlayer('B', 'touchdown', [3]),
    ];

    const [category] = await service.find(competitionId);

    expect(new Set(defined(category).playerIds)).toEqual(new Set(tied));
  });

  it('finds nobody for a tie over the cutoff or a category without events', async () => {
    await addTrophy('Top Scorer', {
      sortOrder: 10,
      tieCutoff: 1,
      actionType: 'touchdown',
    });
    await addTrophy('Top Fouler', { sortOrder: 20, actionType: 'foul' });
    await addPlayer('A', 'touchdown', [3]);
    await addPlayer('B', 'touchdown', [3]);

    await expect(service.find(competitionId)).resolves.toEqual([]);
  });
});
