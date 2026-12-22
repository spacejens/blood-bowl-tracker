import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import type { TpMatchEvent } from './match-event-parser.service';
import { MatchEventParserService } from './match-event-parser.service';
import { MatchParserService } from './match-parser.service';
import { TpIdShapeService } from './tp-id-shape.service';
import { TpMatchNameService } from './tp-match-name.service';

const HOME_UUID = 'bdc37d92-e867-4968-b3aa-ced1ff984414';

/**
 * A minimal valid match body. `round`, `group.phase.roundName`,
 * `group.phase.type`, `group.phase.order`, `inscriptionLocal.roster.id` and
 * `inscriptionVisitor.roster.id` are all required, so every valid body
 * includes them; override to model each case. `type`/`order` default to
 * `160`/`1` -- the real "main phase" tuple seen across most fixture
 * competitions -- since most cases don't care about the phase tuple itself.
 */
function matchBody(overrides: Record<string, unknown> = {}) {
  return {
    matchId: 42,
    round: 3,
    group: { phase: { roundName: 'ROUND', type: 160, order: 1 } },
    createdInstant: '2021-04-01T09:00:00Z',
    inscriptionLocal: {
      roster: { id: 10, imageFile: '10-u22cgcly.2j3.png', lineUps: [] },
    },
    inscriptionVisitor: {
      roster: { id: 20, imageFile: '20-k3d9xq0b.7fa.png', lineUps: [] },
    },
    ...overrides,
  };
}

describe('MatchParserService', () => {
  let service: MatchParserService;
  let matchEventParser: MockProxy<MatchEventParserService>;

  beforeEach(async () => {
    matchEventParser = mock<MatchEventParserService>();
    // MatchEventParserService.parse is a genuine mock here, returning a
    // canned empty array by default. `MatchParserService` only needs to know
    // that whatever `matchEventParser.parse` returns ends up, unmodified, in
    // `result.matchEvents` -- the decode logic itself is
    // MatchEventParserService's (and, in turn, MatchEventDecodersService's)
    // own concern, covered by their dedicated specs.
    matchEventParser.parse.mockReturnValue([]);

    const moduleRef = await Test.createTestingModule({
      providers: [
        MatchParserService,
        { provide: MatchEventParserService, useValue: matchEventParser },
        // Pure and dependency-free, so passed real.
        TpIdShapeService,
        TpMatchNameService,
      ],
    }).compile();
    service = moduleRef.get(MatchParserService);
  });

  it('maps matchId to id, prefers scoreResume.startInstant, builds name, and parses home/away roster ids', () => {
    const result = service.parse(
      matchBody({
        matchId: 566088,
        scheduledDate: '2021-05-15T18:00:00Z',
        scoreResume: { startInstant: '2021-05-15T18:00:03Z', winner: 'Local' },
        // Unrelated fields that must be ignored, not rejected:
        state: 3,
        matchEvents: [],
      }),
    );
    expect(result).toEqual({
      id: '566088',
      playedDate: new Date('2021-05-15T18:00:03Z'),
      name: 'Round 3',
      homeTeamTpId: '10',
      awayTeamTpId: '20',
      matchEvents: [],
      homeRosterPlayers: [],
      awayRosterPlayers: [],
      phaseType: 160,
      phaseOrder: 1,
      round: 3,
      winner: 'home',
    });
  });

  it('exposes the phase type and order', () => {
    const parsed = service.parse(
      matchBody({
        group: { phase: { roundName: 'DAY', type: 110, order: 3 } },
      }),
    );
    expect(parsed.phaseType).toBe(110);
    expect(parsed.phaseOrder).toBe(3);
  });

  it('exposes round (the phase-relative round number, distinct from phase.order)', () => {
    const result = service.parse(matchBody({ round: 2 }));
    expect(result.round).toBe(2);
  });

  it('maps scoreResume.winner "Local" to winner "home"', () => {
    const result = service.parse(
      matchBody({ scoreResume: { winner: 'Local' } }),
    );
    expect(result.winner).toBe('home');
  });

  it('maps scoreResume.winner "Visitor" to winner "away"', () => {
    const result = service.parse(
      matchBody({ scoreResume: { winner: 'Visitor' } }),
    );
    expect(result.winner).toBe('away');
  });

  it('maps scoreResume.winner "Draw" to winner "draw"', () => {
    const result = service.parse(
      matchBody({ scoreResume: { winner: 'Draw' } }),
    );
    expect(result.winner).toBe('draw');
  });

  it('omits winner when scoreResume is absent', () => {
    const result = service.parse(matchBody());
    expect(result).not.toHaveProperty('winner');
  });

  it('omits winner when scoreResume.winner is absent', () => {
    const result = service.parse(
      matchBody({ scoreResume: { startInstant: '2021-04-01T09:00:00Z' } }),
    );
    expect(result).not.toHaveProperty('winner');
  });

  it('maps inscriptionLocal.roster.lineUps / inscriptionVisitor.roster.lineUps to homeRosterPlayers/awayRosterPlayers', () => {
    const result = service.parse(
      matchBody({
        inscriptionLocal: {
          roster: {
            id: 10,
            lineUps: [
              {
                id: 2412443,
                name: 'The Agitated Deviation',
                number: 1,
                lineUpMasterId: 952,
                rosterId: 10,
                position: 'Dwarf Lineman',
                isBigGuy: false,
                totalStarPlayerPoints: 23,
              },
            ],
          },
        },
        inscriptionVisitor: {
          roster: {
            id: 20,
            lineUps: [
              {
                id: 2412500,
                name: 'A Departed Player',
                number: 7,
                lineUpMasterId: 953,
                rosterId: 20,
                position: 'Dwarf Runner',
                isBigGuy: false,
                totalStarPlayerPoints: 35,
              },
            ],
          },
        },
      }),
    );
    expect(result.homeRosterPlayers).toEqual([
      {
        id: 2412443,
        name: 'The Agitated Deviation',
        number: 1,
        lineUpMasterId: 952,
        rosterId: '10',
        fallbackPositionName: 'Dwarf Lineman',
        isBigGuy: false,
        totalStarPlayerPoints: 23,
        skillMasterIds: [],
      },
    ]);
    expect(result.awayRosterPlayers).toEqual([
      {
        id: 2412500,
        name: 'A Departed Player',
        number: 7,
        lineUpMasterId: 953,
        rosterId: '20',
        fallbackPositionName: 'Dwarf Runner',
        isBigGuy: false,
        totalStarPlayerPoints: 35,
        skillMasterIds: [],
      },
    ]);
  });

  it('carries the unspent starPlayerPoints of a match-embedded entry', () => {
    const result = service.parse(
      matchBody({
        inscriptionLocal: {
          roster: {
            id: 10,
            lineUps: [
              {
                id: 1,
                name: 'With unspent',
                number: 1,
                lineUpMasterId: 952,
                rosterId: 10,
                position: 'Dwarf Lineman',
                totalStarPlayerPoints: 23,
                starPlayerPoints: 4,
              },
              {
                id: 2,
                name: 'Without unspent',
                number: 2,
                lineUpMasterId: 952,
                rosterId: 10,
                position: 'Dwarf Lineman',
                totalStarPlayerPoints: 5,
              },
            ],
          },
        },
      }),
    );
    expect(result.homeRosterPlayers.map((p) => p.starPlayerPoints)).toEqual([
      4,
      undefined,
    ]);
  });

  it('leaves careerCounts undefined on match-embedded roster players', () => {
    // Match-embedded lineUps[] entries carry totalStarPlayerPoints but none of
    // the per-action-type career counters (verified against real TP data), so
    // they never contribute an ongoing-competition estimate. matchBody()'s
    // default lineUps are empty, so this overrides both sides with one player
    // each rather than asserting on an always-undefined missing array index.
    const match = service.parse(
      matchBody({
        inscriptionLocal: {
          roster: {
            id: 10,
            lineUps: [
              {
                id: 2412443,
                name: 'The Agitated Deviation',
                number: 1,
                lineUpMasterId: 952,
                rosterId: 10,
                position: 'Dwarf Lineman',
                isBigGuy: false,
                totalStarPlayerPoints: 23,
              },
            ],
          },
        },
        inscriptionVisitor: {
          roster: {
            id: 20,
            lineUps: [
              {
                id: 2412500,
                name: 'A Departed Player',
                number: 7,
                lineUpMasterId: 953,
                rosterId: 20,
                position: 'Dwarf Runner',
                isBigGuy: false,
                totalStarPlayerPoints: 35,
              },
            ],
          },
        },
      }),
    );
    expect(match.homeRosterPlayers[0]).not.toHaveProperty('careerCounts');
    expect(match.awayRosterPlayers[0]).not.toHaveProperty('careerCounts');
  });

  it('maps a match-embedded mercenary Big Guy entry (isBigGuy true, inline position name)', () => {
    const result = service.parse(
      matchBody({
        inscriptionVisitor: {
          roster: {
            id: 20,
            lineUps: [
              {
                id: 1399322,
                name: 'Giant',
                number: 20,
                lineUpMasterId: 440,
                rosterId: 20,
                position: 'Giant Mercenary',
                isBigGuy: true,
                totalStarPlayerPoints: 10,
              },
            ],
          },
        },
      }),
    );
    expect(result.awayRosterPlayers).toEqual([
      {
        id: 1399322,
        name: 'Giant',
        number: 20,
        lineUpMasterId: 440,
        rosterId: '20',
        fallbackPositionName: 'Giant Mercenary',
        isBigGuy: true,
        totalStarPlayerPoints: 10,
        skillMasterIds: [],
      },
    ]);
  });

  it("keeps a match-embedded entry's state and isActive", () => {
    const result = service.parse(
      matchBody({
        inscriptionLocal: {
          roster: {
            id: 10,
            lineUps: [
              {
                id: 2412500,
                name: 'A Departed Player',
                number: 7,
                lineUpMasterId: 953,
                position: 'Dwarf Runner',
                isBigGuy: false,
                totalStarPlayerPoints: 35,
                state: 8209,
                isActive: false,
              },
            ],
          },
        },
      }),
    );

    expect(result.homeRosterPlayers[0]).toMatchObject({
      id: 2412500,
      state: 8209,
      isActive: false,
    });
  });

  it("keeps the skillMasterIds of a match-embedded entry's bare skill list", () => {
    // Line-up 1008237 as a Sasong 26 match snapshot embeds it.
    const result = service.parse(
      matchBody({
        inscriptionLocal: {
          roster: {
            id: 10,
            lineUps: [
              {
                lineUpMasterId: 321,
                id: 1008237,
                isActive: false,
                name: 'Journeyman',
                number: 19,
                position: 'Rotter Lineman',
                starPlayerPoints: 1,
                totalStarPlayerPoints: 4,
                state: 16,
                skills: [
                  { skillMasterId: 103 },
                  { skillMasterId: 151 },
                  { skillMasterId: 156 },
                ],
              },
            ],
          },
        },
      }),
    );

    expect(result.homeRosterPlayers[0].skillMasterIds).toEqual([103, 151, 156]);
  });

  it('leaves state and isActive undefined on a snapshot entry carrying neither', () => {
    const result = service.parse(
      matchBody({
        inscriptionLocal: {
          roster: {
            id: 10,
            lineUps: [
              {
                id: 2412443,
                name: 'The Agitated Deviation',
                number: 1,
                lineUpMasterId: 952,
                position: 'Dwarf Lineman',
                isBigGuy: false,
                totalStarPlayerPoints: 23,
              },
            ],
          },
        },
      }),
    );

    expect(result.homeRosterPlayers[0].state).toBeUndefined();
    expect(result.homeRosterPlayers[0].isActive).toBeUndefined();
  });

  it('returns empty homeRosterPlayers/awayRosterPlayers when lineUps is an empty array', () => {
    const result = service.parse(matchBody());
    expect(result.homeRosterPlayers).toEqual([]);
    expect(result.awayRosterPlayers).toEqual([]);
  });

  it("defaults a match-embedded lineUp entry's rosterId to its side's roster id when the field is absent (real TP match files omit it, unlike the standalone roster file)", () => {
    const result = service.parse(
      matchBody({
        inscriptionLocal: {
          roster: {
            id: 47062,
            lineUps: [
              {
                id: 727141,
                name: 'Bangnewick',
                number: 1,
                lineUpMasterId: 325,
                position: 'Blitzer',
                totalStarPlayerPoints: 15,
                // rosterId intentionally omitted -- matches real TP data.
              },
            ],
          },
        },
      }),
    );
    expect(result.homeRosterPlayers).toEqual([
      {
        id: 727141,
        name: 'Bangnewick',
        number: 1,
        lineUpMasterId: 325,
        rosterId: '47062',
        fallbackPositionName: 'Blitzer',
        isBigGuy: false,
        totalStarPlayerPoints: 15,
        skillMasterIds: [],
      },
    ]);
  });

  it('reads a new-format match: UUID ids, legacy team ids from image files', () => {
    const body = matchBody({
      matchId: '400a295c-6de6-4f14-bea8-422dfd85cf4e',
      inscriptionLocal: {
        roster: {
          id: HOME_UUID,
          imageFile: '220540_x3_2ytqr45g0a33.avif',
          lineUps: [],
        },
      },
      inscriptionVisitor: {
        roster: {
          id: '11106fa7-2679-4ed5-9846-8f8c0902c86e',
          imageFile: '220524_x3_sdcftrly0sym.avif',
          lineUps: [],
        },
      },
    });

    const match = service.parse(body);

    expect(match.id).toBe('400a295c-6de6-4f14-bea8-422dfd85cf4e');
    expect(match.homeTeamTpId).toBe(HOME_UUID);
    expect(match.awayTeamTpId).toBe('11106fa7-2679-4ed5-9846-8f8c0902c86e');
    expect(match.homeTeamLegacyTpId).toBe('220540');
    expect(match.awayTeamLegacyTpId).toBe('220524');
  });

  it('gives an old-format match no legacy team ids', () => {
    const match = service.parse(matchBody());

    expect(match.homeTeamLegacyTpId).toBeUndefined();
    expect(match.awayTeamLegacyTpId).toBeUndefined();
  });

  it("defaults an embedded player's roster id to its UUID roster", () => {
    const result = service.parse(
      matchBody({
        inscriptionLocal: {
          roster: {
            id: HOME_UUID,
            lineUps: [
              {
                id: 727141,
                name: 'Bangnewick',
                number: 1,
                lineUpMasterId: 325,
                position: 'Blitzer',
                totalStarPlayerPoints: 15,
              },
            ],
          },
        },
      }),
    );

    expect(result.homeRosterPlayers[0].rosterId).toBe(HOME_UUID);
  });

  it("normalises an embedded player's own roster id", () => {
    const result = service.parse(
      matchBody({
        inscriptionLocal: {
          roster: {
            id: 10,
            lineUps: [
              {
                id: 727141,
                name: 'Bangnewick',
                number: 1,
                lineUpMasterId: 325,
                rosterId: 'BDC37D92-E867-4968-B3AA-CED1FF984414',
                position: 'Blitzer',
                totalStarPlayerPoints: 15,
              },
            ],
          },
        },
      }),
    );

    expect(result.homeRosterPlayers[0].rosterId).toBe(HOME_UUID);
  });

  it('passes the raw matchEvents array to MatchEventParserService.parse and returns its output unmodified as matchEvents', () => {
    const rawMatchEvents = [
      {
        id: 7150327,
        matchEventType: 4,
        instant: '2026-01-17T18:50:14Z',
        lineUpId: 2442075,
        rosterId: 164868,
        extraData: { scoreLocal: 1, scoreVisitor: 1 },
      },
    ];
    const decodedEvents: TpMatchEvent[] = [
      {
        type: 'touchdown',
        tpEventId: 7150327,
        instant: '2026-01-17T18:50:14Z',
        lineUpId: 2442075,
        rosterId: '164868',
      },
    ];
    matchEventParser.parse.mockReturnValue(decodedEvents);

    const result = service.parse(matchBody({ matchEvents: rawMatchEvents }));

    expect(matchEventParser.parse).toHaveBeenCalledWith(rawMatchEvents);
    expect(result.matchEvents).toBe(decodedEvents);
  });

  it('passes an empty array to MatchEventParserService.parse when matchEvents is absent', () => {
    service.parse(matchBody());
    expect(matchEventParser.parse).toHaveBeenCalledWith([]);
  });

  it('parses distinct home and away roster ids from inscriptionLocal/inscriptionVisitor', () => {
    const result = service.parse(
      matchBody({
        inscriptionLocal: { roster: { id: 777, lineUps: [] } },
        inscriptionVisitor: { roster: { id: 888, lineUps: [] } },
      }),
    );
    expect(result.homeTeamTpId).toBe('777');
    expect(result.awayTeamTpId).toBe('888');
  });

  it('title-cases an all-caps roundName ("ROUND" + 3 -> "Round 3")', () => {
    expect(service.parse(matchBody()).name).toBe('Round 3');
  });

  it('title-cases a "DAY" roundName ("DAY" + 2 -> "Day 2")', () => {
    const result = service.parse(
      matchBody({
        round: 2,
        group: { phase: { roundName: 'DAY', type: 160, order: 1 } },
      }),
    );
    expect(result.name).toBe('Day 2');
  });

  describe('a played match (one with a recorded winner)', () => {
    it.each([
      [
        'its start instant first',
        {
          scheduledDate: '2021-05-15T18:00:00Z',
          scoreResume: { startInstant: '2021-05-15T18:00:03Z', winner: 'Draw' },
        },
        '2021-05-15T18:00:03Z',
      ],
      [
        'its scheduled date without a start instant',
        {
          scheduledDate: '2021-05-15T18:00:00Z',
          scoreResume: { startInstant: null, winner: 'Draw' },
        },
        '2021-05-15T18:00:00Z',
      ],
      [
        'its creation time as a last resort',
        { scheduledDate: null, scoreResume: { winner: 'Draw' } },
        '2021-04-01T09:00:00Z',
      ],
    ])('is dated by %s, and has no scheduled date', (_case, body, expected) => {
      const result = service.parse(matchBody(body));
      expect(result.playedDate).toEqual(new Date(expected));
      expect(result).not.toHaveProperty('scheduledDate');
    });
  });

  describe('an unplayed match (one with no recorded winner)', () => {
    it('has its scheduled date and no played date', () => {
      const result = service.parse(
        matchBody({ state: 0, scheduledDate: '2027-01-05T19:00:00Z' }),
      );
      expect(result.scheduledDate).toEqual(new Date('2027-01-05T19:00:00Z'));
      expect(result).not.toHaveProperty('playedDate');
    });

    it('has neither date when no time is set, never its creation time', () => {
      const result = service.parse(matchBody({ state: 0 }));
      expect(result).not.toHaveProperty('scheduledDate');
      expect(result).not.toHaveProperty('playedDate');
    });

    it('is not played merely because it has a start instant', () => {
      const result = service.parse(
        matchBody({ scoreResume: { startInstant: '2021-05-15T18:00:03Z' } }),
      );
      expect(result).not.toHaveProperty('playedDate');
    });

    it('throws when its scheduled date is not a valid date string', () => {
      expect(() =>
        service.parse(matchBody({ scheduledDate: 'not-a-date' })),
      ).toThrow(/not-a-date/);
    });
  });

  it('throws naming the field when matchId is missing', () => {
    expect(() =>
      service.parse({
        round: 3,
        group: { phase: { roundName: 'ROUND' } },
        createdInstant: '2021-04-01T09:00:00Z',
        inscriptionLocal: { roster: { id: 10, lineUps: [] } },
        inscriptionVisitor: { roster: { id: 20, lineUps: [] } },
      }),
    ).toThrow(/matchId/);
  });

  it('throws naming the field when matchId is neither a number nor a string', () => {
    expect(() => service.parse(matchBody({ matchId: true }))).toThrow(
      /matchId/,
    );
  });

  it('throws naming the field when round is missing', () => {
    expect(() =>
      service.parse({
        matchId: 1,
        group: { phase: { roundName: 'ROUND' } },
        createdInstant: '2021-04-01T09:00:00Z',
        inscriptionLocal: { roster: { id: 10, lineUps: [] } },
        inscriptionVisitor: { roster: { id: 20, lineUps: [] } },
      }),
    ).toThrow(/round/);
  });

  it('throws naming the field when group.phase.roundName is missing', () => {
    expect(() =>
      service.parse({
        matchId: 1,
        round: 3,
        group: { phase: {} },
        createdInstant: '2021-04-01T09:00:00Z',
        inscriptionLocal: { roster: { id: 10, lineUps: [] } },
        inscriptionVisitor: { roster: { id: 20, lineUps: [] } },
      }),
    ).toThrow(/roundName/);
  });

  it('throws naming the field when createdInstant is missing', () => {
    // createdInstant is the last-resort date source, so it must always exist.
    expect(() =>
      service.parse({
        matchId: 1,
        round: 3,
        group: { phase: { roundName: 'ROUND' } },
        scheduledDate: '2021-05-15T18:00:00Z',
        inscriptionLocal: { roster: { id: 10, lineUps: [] } },
        inscriptionVisitor: { roster: { id: 20, lineUps: [] } },
      }),
    ).toThrow(/createdInstant/);
  });

  it('throws naming the field when inscriptionLocal.roster.id is missing', () => {
    expect(() =>
      service.parse(matchBody({ inscriptionLocal: { roster: {} } })),
    ).toThrow(/inscriptionLocal/);
  });

  it('throws naming the field when inscriptionVisitor.roster.id is missing', () => {
    expect(() =>
      service.parse(matchBody({ inscriptionVisitor: { roster: {} } })),
    ).toThrow(/inscriptionVisitor/);
  });

  it('throws naming the field when inscriptionLocal.roster.id is neither a number nor a string', () => {
    expect(() =>
      service.parse(
        matchBody({ inscriptionLocal: { roster: { id: true, lineUps: [] } } }),
      ),
    ).toThrow(/inscriptionLocal/);
  });

  it('throws naming the field when a side roster id is a UUID as 32 bare hex digits', () => {
    expect(() =>
      service.parse(
        matchBody({
          inscriptionLocal: {
            roster: { id: HOME_UUID.replaceAll('-', ''), lineUps: [] },
          },
        }),
      ),
    ).toThrow(/inscriptionLocal/);
  });

  it('throws when the resolved date is not a valid date string', () => {
    expect(() =>
      service.parse(
        matchBody({
          createdInstant: 'not-a-date',
          scoreResume: { winner: 'Draw' },
        }),
      ),
    ).toThrow(/date/);
  });

  it('ignores characteristic modifiers on a roster snapshot, even unreadable ones', () => {
    const result = service.parse(
      matchBody({
        inscriptionLocal: {
          roster: {
            id: 10,
            lineUps: [
              {
                id: 501,
                name: 'Grim',
                number: 1,
                lineUpMasterId: 77,
                position: 'Lineman',
                totalStarPlayerPoints: 6,
                attributeModifiers: [{ attribute: 'XX', value: 7 }],
              },
            ],
          },
        },
      }),
    );

    expect(result.homeRosterPlayers).toHaveLength(1);
    expect(result.homeRosterPlayers[0]).not.toHaveProperty(
      'characteristicModifiers',
    );
  });

  it('throws when the body is not an object', () => {
    expect(() => service.parse(null)).toThrow();
    expect(() => service.parse('not json')).toThrow();
  });
});
