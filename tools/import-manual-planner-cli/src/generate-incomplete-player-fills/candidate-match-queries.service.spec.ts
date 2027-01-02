import {
  competitions,
  isPlayed,
  matches,
  matchTeams,
} from '@blood-bowl-tracker/db';
import {
  containsCondition,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { FillCharacteristicNamesService } from '@blood-bowl-tracker/manual-batch';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { CandidateMatchQueriesService } from './candidate-match-queries.service';
import { renderedWhere, renderSql } from './fill-query.test-helpers';
import { FillRowShapesService } from './fill-row-shapes.service';

const at = (iso: string): Date => new Date(iso);

const selectedFields = (
  db: unknown,
  callIndex: number,
): Record<string, unknown> =>
  defined(
    (db as { select: { mock: { calls: unknown[][] } } }).select.mock.calls[
      callIndex
    ]?.[0],
  ) as Record<string, unknown>;

describe('CandidateMatchQueriesService', () => {
  let service: CandidateMatchQueriesService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      // FillRowShapesService is a pure chain: passed real.
      providers: [
        CandidateMatchQueriesService,
        FillRowShapesService,
        FillCharacteristicNamesService,
      ],
    }).compile();
    service = moduleRef.get(CandidateMatchQueriesService);
  });

  it('reads whether match events record a stat reduction or a death per candidate', async () => {
    const rows = [
      { playerId: 1, hasStatReduction: false, hasDeath: true },
      { playerId: 2, hasStatReduction: true, hasDeath: false },
    ];
    const { db, chains } = mockDb(rows);

    await expect(service.consequences(db, [1, 2])).resolves.toEqual(rows);

    const where = renderedWhere(defined(chains[0]));
    expect(where.params).toEqual([
      1,
      2,
      'stat_reduction_ma',
      'stat_reduction_st',
      'stat_reduction_ag',
      'stat_reduction_av',
      'stat_reduction_pa',
      'death',
    ]);
    const fields = selectedFields(db, 0);
    expect(renderSql(fields.playerId).sql).toBe(
      '"game_data"."match_events"."consequence_player_id"',
    );
    expect(renderSql(fields.hasStatReduction).sql).toMatch(
      /^bool_or\(.*"consequence_type" in /v,
    );
    expect(renderSql(fields.hasDeath).sql).toMatch(
      /^bool_or\(.*"consequence_type" = \$1\)$/v,
    );
  });

  it('times each death by its earliest match, unless a later match event names him', async () => {
    const { db, chains } = mockDb(
      [
        { playerId: 1, diedAt: at('2024-03-15T19:00:00Z') },
        { playerId: 2, diedAt: at('2024-01-01T19:00:00Z') },
        { playerId: 3, diedAt: at('2024-01-01T19:00:00Z') },
      ],
      [
        {
          actingPlayerId: 7,
          consequencePlayerId: 1,
          lastPlayedAt: at('2024-03-15T19:00:00Z'),
        },
        {
          actingPlayerId: 2,
          consequencePlayerId: null,
          lastPlayedAt: at('2024-02-01T19:00:00Z'),
        },
        {
          actingPlayerId: 8,
          consequencePlayerId: 3,
          lastPlayedAt: at('2024-06-01T19:00:00Z'),
        },
        {
          actingPlayerId: 8,
          consequencePlayerId: 9,
          lastPlayedAt: at('2024-05-01T19:00:00Z'),
        },
      ],
    );

    await expect(service.deathTimes(db, [1, 2, 3])).resolves.toEqual([
      { playerId: 1, diedAt: new Date('2024-03-15T19:00:00.000Z') },
    ]);

    expect(renderedWhere(defined(chains[0])).params).toEqual([
      'death',
      1,
      2,
      3,
    ]);
    expect(renderSql(selectedFields(db, 0).playerId).sql).toBe(
      '"game_data"."match_events"."consequence_player_id"',
    );
    expect(renderedWhere(defined(chains[1])).params).toEqual([
      1, 2, 3, 1, 2, 3,
    ]);
  });

  it('drops a death when a time naming him cannot be read', async () => {
    const { db } = mockDb(
      [{ playerId: 1, diedAt: at('2024-03-15T19:00:00Z') }],
      [
        {
          actingPlayerId: 1,
          consequencePlayerId: null,
          lastPlayedAt: new Date('unreadable'),
        },
      ],
    );

    await expect(service.deathTimes(db, [1])).resolves.toEqual([]);
  });

  it('reads each stat reduction with its characteristic, competition and match time', async () => {
    const { db, chains } = mockDb([
      {
        playerId: 2,
        consequenceType: 'stat_reduction_pa',
        competitionId: 50,
        playedAt: at('2024-03-01T19:00:00Z'),
      },
    ]);

    await expect(service.statReductionEvents(db, [2])).resolves.toEqual([
      {
        playerId: 2,
        characteristic: 'pa',
        competitionId: 50,
        playedAt: new Date('2024-03-01T19:00:00.000Z'),
      },
    ]);

    expect(renderedWhere(defined(chains[0])).params).toEqual(
      expect.arrayContaining([2, 'stat_reduction_ma', 'stat_reduction_pa']),
    );
    const fields = selectedFields(db, 0);
    expect(renderSql(fields.playerId).sql).toBe(
      '"game_data"."match_events"."consequence_player_id"',
    );
    expect(renderSql(fields.consequenceType).sql).toBe(
      '"game_data"."match_events"."consequence_type"',
    );
  });

  it('gives each player every competition his team era played, with its matches and its end', async () => {
    const { db, chains } = mockDb(
      [
        {
          teamEraId: 21,
          competitionId: 50,
          competitionType: 'season' as const,
          firstPlayedAt: at('2024-02-01T19:00:00Z'),
          lastPlayedAt: at('2024-04-01T19:00:00Z'),
        },
        {
          teamEraId: 22,
          competitionId: 51,
          competitionType: 'cup' as const,
          firstPlayedAt: at('2024-05-01T19:00:00Z'),
          lastPlayedAt: at('2024-05-01T19:00:00Z'),
        },
      ],
      [
        { competitionId: 50, endedAt: at('2024-04-20T19:00:00Z') },
        { competitionId: 51, endedAt: at('2024-05-01T19:00:00Z') },
      ],
    );

    await expect(
      service.teamCompetitions(db, [
        { playerId: 2, teamEraId: 21 },
        { playerId: 3, teamEraId: 21 },
      ]),
    ).resolves.toEqual([
      {
        playerId: 2,
        competitionId: 50,
        competitionType: 'season' as const,
        firstPlayedAt: new Date('2024-02-01T19:00:00.000Z'),
        lastPlayedAt: new Date('2024-04-01T19:00:00.000Z'),
        competitionEndedAt: new Date('2024-04-20T19:00:00.000Z'),
      },
      {
        playerId: 3,
        competitionId: 50,
        competitionType: 'season' as const,
        firstPlayedAt: new Date('2024-02-01T19:00:00.000Z'),
        lastPlayedAt: new Date('2024-04-01T19:00:00.000Z'),
        competitionEndedAt: new Date('2024-04-20T19:00:00.000Z'),
      },
    ]);

    expect(renderedWhere(defined(chains[0])).params).toEqual([21]);
    expect(chains[0]?.groupBy).toHaveBeenCalledWith(
      matchTeams.teamEraId,
      matches.competitionId,
      competitions.type,
    );
    expect(selectedFields(db, 0).competitionType).toBe(competitions.type);
    // The end is that of the competition's last match, whoever played it.
    expect(renderedWhere(defined(chains[1])).params).toEqual([50, 51]);
    expect(chains[1]?.groupBy).toHaveBeenCalledWith(matches.competitionId);
  });

  it('reads no consequences without querying when given nothing to filter by', async () => {
    const { db, chains } = mockDb();

    await expect(service.consequences(db, [])).resolves.toEqual([]);

    expect(chains).toHaveLength(0);
  });

  it('times no deaths without querying when given nothing to filter by', async () => {
    const { db, chains } = mockDb();

    await expect(service.deathTimes(db, [])).resolves.toEqual([]);

    expect(chains).toHaveLength(0);
  });

  it('reads no stat reductions without querying when given nothing to filter by', async () => {
    const { db, chains } = mockDb();

    await expect(service.statReductionEvents(db, [])).resolves.toEqual([]);

    expect(chains).toHaveLength(0);
  });

  it('reads no team competitions without querying when given nothing to filter by', async () => {
    const { db, chains } = mockDb();

    await expect(service.teamCompetitions(db, [])).resolves.toEqual([]);

    expect(chains).toHaveLength(0);
  });

  it('reads no appearances when no candidate died', async () => {
    const { db, chains } = mockDb([]);

    await expect(service.deathTimes(db, [1])).resolves.toEqual([]);

    expect(chains).toHaveLength(1);
  });
  describe('played matches only', () => {
    it('times deaths and later appearances from played matches only', async () => {
      const { db, chains } = mockDb(
        [{ playerId: 1, diedAt: at('2024-03-15T19:00:00Z') }],
        [],
      );

      await service.deathTimes(db, [1]);

      for (const chain of chains) {
        expect(
          containsCondition(firstCallArg(chain.where), isPlayed(matches)),
        ).toBe(true);
      }
    });

    it('reads stat reductions from played matches only', async () => {
      const { db, chains } = mockDb([]);

      await service.statReductionEvents(db, [2]);

      expect(
        containsCondition(
          firstCallArg(defined(chains[0]).where),
          isPlayed(matches),
        ),
      ).toBe(true);
    });

    it('reads team-era competitions and their ends from played matches only', async () => {
      const { db, chains } = mockDb(
        [
          {
            teamEraId: 21,
            competitionId: 50,
            competitionType: 'season' as const,
            firstPlayedAt: at('2024-02-01T19:00:00Z'),
            lastPlayedAt: at('2024-04-01T19:00:00Z'),
          },
        ],
        [{ competitionId: 50, endedAt: at('2024-04-01T19:00:00Z') }],
      );

      await service.teamCompetitions(db, [{ playerId: 1, teamEraId: 21 }]);

      expect(chains).toHaveLength(2);
      for (const chain of chains) {
        expect(
          containsCondition(firstCallArg(chain.where), isPlayed(matches)),
        ).toBe(true);
      }
    });

    it('reads no competition ends when the team eras played nothing', async () => {
      const { db, chains } = mockDb([]);

      await expect(
        service.teamCompetitions(db, [{ playerId: 1, teamEraId: 21 }]),
      ).resolves.toEqual([]);

      expect(chains).toHaveLength(1);
    });
  });

  it('gives each player the last match any event names him in, acting or receiving', async () => {
    const { db, chains } = mockDb([
      {
        actingPlayerId: 1,
        consequencePlayerId: 2,
        lastPlayedAt: at('2024-03-01T19:00:00Z'),
      },
      {
        actingPlayerId: 7,
        consequencePlayerId: 1,
        lastPlayedAt: at('2024-05-01T19:00:00Z'),
      },
      {
        actingPlayerId: 1,
        consequencePlayerId: null,
        lastPlayedAt: at('2024-04-01T19:00:00Z'),
      },
    ]);

    await expect(service.lastNamedTimes(db, [1, 2, 3])).resolves.toEqual([
      { playerId: 1, lastNamedAt: at('2024-05-01T19:00:00Z') },
      { playerId: 2, lastNamedAt: at('2024-03-01T19:00:00Z') },
    ]);

    expect(renderSql(selectedFields(db, 0).lastPlayedAt).sql).toBe(
      'max("game_data"."matches"."played_at")',
    );
    expect(renderedWhere(defined(chains[0])).params).toEqual([
      1, 2, 3, 1, 2, 3,
    ]);
    expect(
      containsCondition(
        firstCallArg(defined(chains[0]).where),
        isPlayed(matches),
      ),
    ).toBe(true);
  });

  it('reads no last appearances without querying when given nothing to filter by', async () => {
    const { db, chains } = mockDb();

    await expect(service.lastNamedTimes(db, [])).resolves.toEqual([]);

    expect(chains).toHaveLength(0);
  });
});
