import type { SppCareerCounts } from '@blood-bowl-tracker/api-contract';
import { TpPlayerFreshnessService } from '@blood-bowl-tracker/import';
import type { TpRoster, TpRosterPlayer } from '@blood-bowl-tracker/parse-tp';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type { RosterEntry } from '../source/roster-collection.service';
import { TpRosterPlayerFactsService } from './tp-roster-player-facts.service';

/** A minimal roster player, distinguishable by lineUp id. */
function player(overrides: Partial<TpRosterPlayer> = {}): TpRosterPlayer {
  return {
    id: 5001,
    name: 'Grim',
    number: 1,
    lineUpMasterId: 77,
    rosterId: '163386',
    fallbackPositionName: 'Lineman',
    isBigGuy: false,
    totalStarPlayerPoints: 12,
    ...overrides,
  };
}

/** A minimal roster file entry carrying the given players. */
function entry(players: TpRosterPlayer[], rosterId = '163386'): RosterEntry {
  const roster: TpRoster = {
    id: rosterId,
    teamName: `Team ${rosterId}`,
    teamRaceCode: 'Orc',
    raceName: 'Orc',
    coachTpId: 'coach-1',
    coachName: 'Coach 1',
    positions: [],
    starPositions: [],
    players,
  };
  return { roster, era: 'Fourth era', competition: 'comp', content: {} };
}

function careerCounts(
  overrides: Partial<SppCareerCounts> = {},
): SppCareerCounts {
  return {
    touchdown: 1,
    completion: 2,
    interception: 3,
    mvp_award: 4,
    casualty: 5,
    ...overrides,
  };
}

describe('TpRosterPlayerFactsService', () => {
  let service: TpRosterPlayerFactsService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpRosterPlayerFactsService, TpPlayerFreshnessService],
    }).compile();
    service = moduleRef.get(TpRosterPlayerFactsService);
  });

  it('records nothing for a player that was not imported', () => {
    const { careerSppCountsByPlayerId } = service.collect({
      rosters: [entry([player({ id: 5001, careerCounts: careerCounts() })])],
      playerIdsByLineUpId: new Map(),
    });

    expect(careerSppCountsByPlayerId.size).toBe(0);
  });

  it('returns career counts only', () => {
    const facts = service.collect({
      rosters: [],
      playerIdsByLineUpId: new Map(),
    });

    expect(Object.keys(facts)).toEqual(['careerSppCountsByPlayerId']);
  });

  it("returns the roster players' career counts keyed by DB player id", () => {
    const { careerSppCountsByPlayerId } = service.collect({
      rosters: [
        entry([
          player({
            id: 5001,
            careerCounts: careerCounts(),
          }),
        ]),
      ],
      playerIdsByLineUpId: new Map([[5001, 700]]),
    });

    expect(careerSppCountsByPlayerId.get(700)).toEqual({
      touchdown: 1,
      completion: 2,
      interception: 3,
      mvp_award: 4,
      casualty: 5,
    });
  });

  it('omits a player whose source entry carried no career counts', () => {
    const { careerSppCountsByPlayerId } = service.collect({
      rosters: [entry([player({ id: 5001 })])],
      playerIdsByLineUpId: new Map([[5001, 700]]),
    });

    expect(careerSppCountsByPlayerId.size).toBe(0);
  });

  it('keeps the highest count seen per group across roster files', () => {
    const { careerSppCountsByPlayerId } = service.collect({
      rosters: [
        entry([
          player({
            id: 5001,
            careerCounts: careerCounts({ touchdown: 5, completion: 1 }),
          }),
        ]),
        entry([
          player({
            id: 5001,
            careerCounts: careerCounts({ touchdown: 2, completion: 9 }),
          }),
        ]),
      ],
      playerIdsByLineUpId: new Map([[5001, 700]]),
    });

    expect(careerSppCountsByPlayerId.get(700)).toEqual({
      touchdown: 5,
      completion: 9,
      interception: 3,
      mvp_award: 4,
      casualty: 5,
    });
  });

  it("leaves the parsed roster's own counts untouched when keeping the highest", () => {
    const first = careerCounts({ touchdown: 5, completion: 1 });
    const second = careerCounts({ touchdown: 2, completion: 9 });

    service.collect({
      rosters: [
        entry([player({ id: 5001, careerCounts: first })]),
        entry([player({ id: 5001, careerCounts: second })]),
      ],
      playerIdsByLineUpId: new Map([[5001, 700]]),
    });

    expect(first).toEqual(careerCounts({ touchdown: 5, completion: 1 }));
    expect(second).toEqual(careerCounts({ touchdown: 2, completion: 9 }));
  });
});
