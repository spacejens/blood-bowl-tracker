import {
  DB,
  gte,
  isPlayed,
  matches,
  matchEvents,
} from '@blood-bowl-tracker/db';
import type { QueryOutcome } from '@blood-bowl-tracker/db/test-helpers';
import {
  containsCondition,
  extractAllFilterValues,
  firstCallArg,
  mockDb,
} from '@blood-bowl-tracker/db/test-helpers';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import type {
  MatchFeatEvent,
  PlayerMatchFeats,
} from './match-feat-rules.service';
import { MatchFeatRulesService } from './match-feat-rules.service';
import { MatchFeatsService } from './match-feats.service';

const PLAYED_AT = new Date('2026-12-08T18:00:00Z');
const match = {
  competitionId: 32,
  playedAt: PLAYED_AT,
  winningMatchTeamId: 10,
};

const kill: MatchFeatEvent = {
  actionType: 'death',
  actingPlayerId: 7,
  actingMatchTeamId: 10,
  consequenceType: 'death',
  consequencePlayerId: 8,
  consequenceMatchTeamId: 20,
  sppValue: 2,
};
const unnamed: MatchFeatEvent = {
  ...kill,
  actingPlayerId: null,
  consequencePlayerId: null,
};

async function makeService(...rowsPerQuery: QueryOutcome[]) {
  const mocked = mockDb(...rowsPerQuery);
  const rules = mock<MatchFeatRulesService>();
  const moduleRef = await Test.createTestingModule({
    providers: [
      MatchFeatsService,
      { provide: DB, useValue: mocked.db },
      { provide: MatchFeatRulesService, useValue: rules },
    ],
  }).compile();
  return { ...mocked, rules, service: moduleRef.get(MatchFeatsService) };
}

describe('MatchFeatsService', () => {
  it('finds nothing for a match that is not played', async () => {
    const { service, chains, rules } = await makeService([]);

    await expect(service.findByMatch(44)).resolves.toBeUndefined();

    expect(chains).toHaveLength(1);
    const where = firstCallArg(defined(chains[0]).where);
    expect(extractAllFilterValues(where)).toEqual([44]);
    expect(containsCondition(where, isPlayed(matches))).toBe(true);
    expect(rules.evaluate).not.toHaveBeenCalled();
  });

  it('looks up no players when no event names one', async () => {
    const { service, chains } = await makeService([match], [unnamed]);

    await expect(service.findByMatch(44)).resolves.toEqual({
      competitionId: 32,
      players: [],
    });

    expect(chains).toHaveLength(2);
    expect(
      extractAllFilterValues(firstCallArg(defined(chains[1]).where)),
    ).toEqual([44]);
  });

  it('returns what the rules make of the match', async () => {
    const events = [kill, kill, unnamed];
    const { service, chains, rules } = await makeService(
      [match],
      events,
      [
        { id: 7, name: 'Griff', isStarPlayer: false, sppTotal: 20 },
        { id: 8, name: 'Varag', isStarPlayer: false, sppTotal: 40 },
        { id: 9, name: 'Morg', isStarPlayer: true, sppTotal: null },
      ],
      [
        { playerId: 8, spp: 9 },
        { playerId: 9, spp: 3 },
      ],
    );
    const players: PlayerMatchFeats[] = [
      { playerId: 7, feats: [{ kind: 'kills', count: 2 }] },
    ];
    rules.evaluate.mockReturnValue(players);

    await expect(service.findByMatch(44)).resolves.toEqual({
      competitionId: 32,
      players,
    });

    expect(rules.evaluate).toHaveBeenCalledExactlyOnceWith({
      events,
      winningMatchTeamId: 10,
      players: [
        { id: 7, name: 'Griff', isStarPlayer: false, careerSppBefore: 20 },
        { id: 8, name: 'Varag', isStarPlayer: false, careerSppBefore: 31 },
        {
          id: 9,
          name: 'Morg',
          isStarPlayer: true,
          careerSppBefore: undefined,
        },
      ],
    });
    expect(
      extractAllFilterValues(firstCallArg(defined(chains[2]).where)),
    ).toEqual([7, 8]);
  });

  it('sums the SPP earned in played matches from this one onwards', async () => {
    const { service, chains, rules } = await makeService([match], [kill]);
    rules.evaluate.mockReturnValue([]);

    await service.findByMatch(44);

    const where = firstCallArg(defined(chains[3]).where);
    expect(containsCondition(where, isPlayed(matches))).toBe(true);
    expect(containsCondition(where, gte(matches.playedAt, PLAYED_AT))).toBe(
      true,
    );
    expect(extractAllFilterValues(where)).toEqual([7, 8, PLAYED_AT]);
    expect(firstCallArg(defined(chains[3]).groupBy)).toBe(
      matchEvents.actingPlayerId,
    );
  });
});
