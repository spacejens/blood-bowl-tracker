import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { PhaseFixturesParserService } from './phase-fixtures-parser.service';
import { TpIdShapeService } from './tp-id-shape.service';

/** One fixture as TP's phase response lists it (extra fields included). */
function fixture(overrides: Record<string, unknown> = {}) {
  return {
    matchId: 662796,
    state: 260566971,
    round: 2,
    order: 1,
    rest: false,
    scheduledDate: '2026-06-13T14:00:00+00:00',
    scoreResume: {
      totalScoreLocal: 1,
      totalScoreVisitor: 2,
      startInstant: '2026-06-13T14:23:37+00:00',
      winner: 'Visitor',
    },
    rosterLocal: { id: 163386, teamName: 'Ruddalen Rotters' },
    rosterVisitor: { id: 179769, teamName: 'Skärhamn City Stinkers' },
    ...overrides,
  };
}

describe('PhaseFixturesParserService', () => {
  let service: PhaseFixturesParserService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      // The id shaper is pure and dependency-free, so it is passed real.
      providers: [PhaseFixturesParserService, TpIdShapeService],
    }).compile();
    service = moduleRef.get(PhaseFixturesParserService);
  });

  it('extracts the current round, every round number, and each fixture', () => {
    expect(
      service.parse({
        rounds: [
          { roundNumber: 1, roundProgresion: { isCompleted: true } },
          { roundNumber: 2 },
        ],
        currentRound: 2,
        matches: [fixture()],
      }),
    ).toEqual({
      currentRound: 2,
      roundNumbers: [1, 2],
      roundsListed: true,
      matchesListed: true,
      fixtures: [
        {
          id: '662796',
          round: 2,
          homeTeamTpId: '163386',
          awayTeamTpId: '179769',
          playedDate: new Date('2026-06-13T14:23:37+00:00'),
          winner: 'away',
        },
      ],
    });
  });

  it('dates a played fixture by its start instant, else its scheduled date', () => {
    const { fixtures } = service.parse({
      matches: [
        fixture({ matchId: 1 }),
        fixture({ matchId: 2, scoreResume: { winner: 'Draw' } }),
      ],
    });
    expect(fixtures.map((f) => f.playedDate)).toEqual([
      new Date('2026-06-13T14:23:37+00:00'),
      new Date('2026-06-13T14:00:00+00:00'),
    ]);
    expect(fixtures.map((f) => f.scheduledDate)).toEqual([
      undefined,
      undefined,
    ]);
  });

  it('gives an unplayed fixture its scheduled date, when set, and no played date', () => {
    const { fixtures } = service.parse({
      matches: [
        fixture({ matchId: 1, scoreResume: null }),
        fixture({ matchId: 2, scoreResume: null, scheduledDate: undefined }),
        fixture({ matchId: 3, scoreResume: null, scheduledDate: null }),
      ],
    });
    expect(fixtures.map((f) => f.scheduledDate)).toEqual([
      new Date('2026-06-13T14:00:00+00:00'),
      undefined,
      undefined,
    ]);
    expect(fixtures.map((f) => f.playedDate)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("maps TP's Local and Draw winners, and no recorded winner to undefined", () => {
    const { fixtures } = service.parse({
      matches: [
        fixture({ matchId: 1, scoreResume: { winner: 'Local' } }),
        fixture({ matchId: 2, scoreResume: { winner: 'Draw' } }),
        fixture({ matchId: 3, scoreResume: {} }),
      ],
    });
    expect(fixtures.map((f) => f.winner)).toEqual(['home', 'draw', undefined]);
  });

  it('skips a fixture missing either roster (a bye is not a match)', () => {
    const { fixtures } = service.parse({
      matches: [
        fixture({ matchId: 1, rosterVisitor: null }),
        fixture({ matchId: 2 }),
      ],
    });
    expect(fixtures.map((f) => f.id)).toEqual(['2']);
  });

  it('reads a new-format fixture with UUID match and roster ids', () => {
    const { fixtures } = service.parse({
      matches: [
        fixture({
          matchId: '4a274aac-2222-4fe5-bac7-7d8671502bd0',
          rosterLocal: { id: 'b6566e1d-967d-43fe-8271-2ba288f0dba2' },
          rosterVisitor: { id: 'bdc37d92-e867-4968-b3aa-ced1ff984414' },
        }),
      ],
    });
    const first = defined(fixtures[0]);
    expect(first.id).toBe('4a274aac-2222-4fe5-bac7-7d8671502bd0');
    expect(first.homeTeamTpId).toBe('b6566e1d-967d-43fe-8271-2ba288f0dba2');
    expect(first.awayTeamTpId).toBe('bdc37d92-e867-4968-b3aa-ced1ff984414');
  });

  it('treats absent rounds, matches and current round as empty', () => {
    expect(service.parse({})).toEqual({
      currentRound: undefined,
      roundNumbers: [],
      roundsListed: false,
      matchesListed: false,
      fixtures: [],
    });
  });

  it('tells an empty rounds or matches list from a missing one', () => {
    expect(service.parse({ rounds: [], matches: [] })).toMatchObject({
      roundsListed: true,
      matchesListed: true,
    });
    expect(service.parse({ rounds: null, matches: null })).toMatchObject({
      roundsListed: false,
      matchesListed: false,
    });
  });

  it('throws naming the field on a shape mismatch', () => {
    expect(() =>
      service.parse({ matches: [fixture({ matchId: true })] }),
    ).toThrow(/matches\.0\.matchId/v);
  });

  it('throws on a date string that does not parse', () => {
    expect(() =>
      service.parse({
        matches: [
          fixture({
            scoreResume: { startInstant: 'not a date', winner: 'Draw' },
          }),
        ],
      }),
    ).toThrow(/not a date/v);
  });
});
