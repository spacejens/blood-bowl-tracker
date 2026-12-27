import { PLAYER_STATUSES } from '@blood-bowl-tracker/domain-enums';
import { describe, expect, it } from 'vitest';

import {
  PLAYER_LASTING_INJURY_KEYS,
  PlayerLastingInjuriesSchema,
  PlayerSchema,
  SPP_CAREER_COUNT_KEYS,
  SyncLastingInjuryHistoryResultSchema,
  SyncLastingInjuryHistorySchema,
  SyncReportedSppAdjustmentsSchema,
  SyncScrapedSppAdjustmentsSchema,
  SyncSppAdjustmentsResultSchema,
  UnspentSppSnapshotSchema,
  UpsertPlayerSchema,
} from './player';

describe('player schemas', () => {
  const noLastingInjuries = {
    missNextGame: false,
    nigglingInjuryCount: 0,
    moveReductionCount: 0,
    strengthReductionCount: 0,
    agilityReductionCount: 0,
    passingReductionCount: 0,
    armourReductionCount: 0,
  };

  it('PlayerSchema parses a valid player', () => {
    const parsed = PlayerSchema.parse({
      id: 1,
      name: 'Griff Oberwald',
      teamEraId: 10,
      positionId: 20,
      move: 6,
      strength: 3,
      agility: 3,
      passing: 4,
      armour: 9,
      ...noLastingInjuries,
      unspentSpp: null,
      isJourneyman: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(parsed.name).toBe('Griff Oberwald');
    expect(parsed.createdAt).toBeInstanceOf(Date);
  });

  it('PlayerSchema requires unspentSpp, which may be null', () => {
    const valid = {
      id: 1,
      name: 'Griff Oberwald',
      teamEraId: 10,
      positionId: 20,
      move: 6,
      strength: 3,
      agility: 3,
      passing: 4,
      armour: 9,
      ...noLastingInjuries,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    expect(
      PlayerSchema.parse({ ...valid, unspentSpp: 7, isJourneyman: false })
        .unspentSpp,
    ).toBe(7);
    expect(() => PlayerSchema.parse({ ...valid, isJourneyman: false })).toThrow(
      /unspentSpp/v,
    );
  });

  it('PlayerSchema requires isJourneyman', () => {
    const valid = {
      id: 1,
      name: 'Griff Oberwald',
      teamEraId: 10,
      positionId: 20,
      move: 6,
      strength: 3,
      agility: 3,
      passing: 4,
      armour: 9,
      ...noLastingInjuries,
      unspentSpp: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    expect(
      PlayerSchema.parse({ ...valid, isJourneyman: true }).isJourneyman,
    ).toBe(true);
    expect(() => PlayerSchema.parse(valid)).toThrow(/isJourneyman/v);
  });

  it.each([true, false])(
    'UpsertPlayerSchema accepts isJourneyman %s',
    (value) => {
      const parsed = UpsertPlayerSchema.parse({
        isJourneyman: value,
        externalIds: [{ externalSystemId: 1, externalId: 'x' }],
      });
      expect(parsed.isJourneyman).toBe(value);
    },
  );

  it('UpsertPlayerSchema leaves isJourneyman undefined when omitted', () => {
    const parsed = UpsertPlayerSchema.parse({
      externalIds: [{ externalSystemId: 1, externalId: 'x' }],
    });
    expect(parsed.isJourneyman).toBeUndefined();
  });

  it('UpsertPlayerSchema rejects a non-boolean isJourneyman', () => {
    expect(() =>
      UpsertPlayerSchema.parse({
        isJourneyman: 'yes',
        externalIds: [{ externalSystemId: 1, externalId: 'x' }],
      }),
    ).toThrow();
  });

  it('UnspentSppSnapshotSchema takes whole numbers, a negative figure included', () => {
    expect(
      UnspentSppSnapshotSchema.parse({ unspentSpp: -2, snapshotSppTotal: 0 }),
    ).toEqual({ unspentSpp: -2, snapshotSppTotal: 0 });
    expect(() =>
      UnspentSppSnapshotSchema.parse({ unspentSpp: 1.5, snapshotSppTotal: 3 }),
    ).toThrow();
  });

  it('SyncScrapedSppAdjustmentsSchema carries an optional reported unspent figure', () => {
    expect(
      SyncScrapedSppAdjustmentsSchema.parse({
        players: [
          { playerId: 1, scrapedTotal: 31, reportedUnspentSpp: -7 },
          { playerId: 2, scrapedTotal: null },
        ],
      }).players,
    ).toEqual([
      { playerId: 1, scrapedTotal: 31, reportedUnspentSpp: -7 },
      { playerId: 2, scrapedTotal: null },
    ]);
  });

  it('SyncReportedSppAdjustmentsSchema carries an optional unspent snapshot', () => {
    const snapshot = { unspentSpp: 4, snapshotSppTotal: 12 };
    expect(
      SyncReportedSppAdjustmentsSchema.parse({
        players: [
          { playerId: 1, reportedSppTotal: 12, unspentSppSnapshot: snapshot },
        ],
      }).players[0]?.unspentSppSnapshot,
    ).toEqual(snapshot);
  });

  it('UpsertPlayerSchema accepts an empty name', () => {
    // Some BBL players legitimately have no name — unlike other entities,
    // players are not required to have a non-empty name.
    const parsed = UpsertPlayerSchema.parse({
      name: '',
      teamEraId: 10,
      positionId: 20,
      externalIds: [{ externalSystemId: 1, externalId: 'x' }],
    });
    expect(parsed.name).toBe('');
  });

  it('UpsertPlayerSchema rejects an empty externalIds array', () => {
    expect(() =>
      UpsertPlayerSchema.parse({
        name: 'Griff Oberwald',
        teamEraId: 10,
        positionId: 20,
        externalIds: [],
      }),
    ).toThrow();
  });

  it('UpsertPlayerSchema accepts an externalIds-only payload', () => {
    const parsed = UpsertPlayerSchema.parse({
      externalIds: [{ externalSystemId: 1, externalId: 'x' }],
    });
    expect(parsed.name).toBeUndefined();
    expect(parsed.teamEraId).toBeUndefined();
    expect(parsed.positionId).toBeUndefined();
  });

  it('UpsertPlayerSchema accepts an optional integer sppTotal', () => {
    const parsed = UpsertPlayerSchema.parse({
      sppTotal: 176,
      externalIds: [{ externalSystemId: 1, externalId: 'x' }],
    });
    expect(parsed.sppTotal).toBe(176);
  });

  it('UpsertPlayerSchema leaves sppTotal undefined when omitted', () => {
    // "undefined means no instruction about that column" — an omitted
    // sppTotal must never clobber a previously-set value.
    const parsed = UpsertPlayerSchema.parse({
      externalIds: [{ externalSystemId: 1, externalId: 'x' }],
    });
    expect(parsed.sppTotal).toBeUndefined();
  });

  it('UpsertPlayerSchema accepts a null sppTotal, which clears the stored total', () => {
    const parsed = UpsertPlayerSchema.parse({
      sppTotal: null,
      externalIds: [{ externalSystemId: 1, externalId: 'x' }],
    });
    expect(parsed.sppTotal).toBeNull();
  });

  it('UpsertPlayerSchema rejects a non-integer sppTotal', () => {
    expect(() =>
      UpsertPlayerSchema.parse({
        sppTotal: 1.5,
        externalIds: [{ externalSystemId: 1, externalId: 'x' }],
      }),
    ).toThrow();
  });

  it.each(PLAYER_STATUSES)('UpsertPlayerSchema accepts status %s', (status) => {
    const parsed = UpsertPlayerSchema.parse({
      status,
      externalIds: [{ externalSystemId: 1, externalId: 'x' }],
    });
    expect(parsed.status).toBe(status);
  });

  it('UpsertPlayerSchema leaves status undefined when omitted', () => {
    // An omitted status is "no instruction about that column" and must never
    // clobber a previously-stored status.
    const parsed = UpsertPlayerSchema.parse({
      externalIds: [{ externalSystemId: 1, externalId: 'x' }],
    });
    expect(parsed.status).toBeUndefined();
  });

  it('UpsertPlayerSchema accepts a null status, which clears the stored status', () => {
    const parsed = UpsertPlayerSchema.parse({
      status: null,
      externalIds: [{ externalSystemId: 1, externalId: 'x' }],
    });
    expect(parsed.status).toBeNull();
  });

  it('UpsertPlayerSchema rejects an unknown status', () => {
    expect(() =>
      UpsertPlayerSchema.parse({
        status: 'injured',
        externalIds: [{ externalSystemId: 1, externalId: 'x' }],
      }),
    ).toThrow();
  });

  const validExternalIds = [{ externalSystemId: 1, externalId: 'x' }];
  const allCharacteristics = {
    move: 6,
    strength: 3,
    agility: 3,
    passing: 4,
    armour: 9,
  };

  it('PlayerSchema requires the five characteristics', () => {
    const parsed = PlayerSchema.parse({
      id: 1,
      name: 'Griff Oberwald',
      teamEraId: 10,
      positionId: 20,
      move: 6,
      strength: 3,
      agility: 3,
      passing: 4,
      armour: 9,
      ...noLastingInjuries,
      unspentSpp: null,
      isJourneyman: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(parsed.move).toBe(6);
    expect(parsed.passing).toBe(4);
  });

  it('PlayerSchema accepts a null passing for a rules set without one', () => {
    const parsed = PlayerSchema.parse({
      id: 1,
      name: 'Griff Oberwald',
      teamEraId: 10,
      positionId: 20,
      move: 6,
      strength: 3,
      agility: 3,
      passing: null,
      armour: 8,
      ...noLastingInjuries,
      unspentSpp: null,
      isJourneyman: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    expect(parsed.passing).toBeNull();
  });

  it('PlayerSchema rejects a player missing a characteristic', () => {
    expect(() =>
      PlayerSchema.parse({
        id: 1,
        name: 'Griff Oberwald',
        teamEraId: 10,
        positionId: 20,
        move: 6,
        strength: 3,
        agility: 3,
        passing: 4,
        ...noLastingInjuries,
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
    ).toThrow();
  });

  it('PlayerSchema rejects a player missing a lasting-injury field', () => {
    expect(() =>
      PlayerSchema.parse({
        id: 1,
        name: 'Griff Oberwald',
        teamEraId: 10,
        positionId: 20,
        move: 6,
        strength: 3,
        agility: 3,
        passing: 4,
        armour: 9,
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
    ).toThrow();
  });

  it('UpsertPlayerSchema accepts all five characteristics with a rulesSetId', () => {
    const parsed = UpsertPlayerSchema.parse({
      ...allCharacteristics,
      rulesSetId: 4,
      externalIds: validExternalIds,
    });
    expect(parsed.move).toBe(6);
    expect(parsed.rulesSetId).toBe(4);
  });

  it('UpsertPlayerSchema accepts a null passing alongside the other four', () => {
    const parsed = UpsertPlayerSchema.parse({
      ...allCharacteristics,
      passing: null,
      rulesSetId: 5,
      externalIds: validExternalIds,
    });
    expect(parsed.passing).toBeNull();
  });

  it('UpsertPlayerSchema accepts a payload with no characteristics at all', () => {
    const parsed = UpsertPlayerSchema.parse({
      name: 'Griff Oberwald',
      externalIds: validExternalIds,
    });
    expect(parsed.move).toBeUndefined();
    expect(parsed.rulesSetId).toBeUndefined();
  });

  it('UpsertPlayerSchema rejects a partial set of characteristics', () => {
    expect(() =>
      UpsertPlayerSchema.parse({
        move: 6,
        strength: 3,
        rulesSetId: 4,
        externalIds: validExternalIds,
      }),
    ).toThrow();
  });

  it('UpsertPlayerSchema rejects a partial set of characteristics even without a rulesSetId', () => {
    expect(
      UpsertPlayerSchema.safeParse({
        move: 6,
        strength: 3,
        externalIds: validExternalIds,
      }).success,
    ).toBe(false);
  });

  it('UpsertPlayerSchema rejects a partial set of lasting injuries', () => {
    expect(
      UpsertPlayerSchema.safeParse({
        missNextGame: true,
        nigglingInjuryCount: 1,
        externalIds: validExternalIds,
      }).success,
    ).toBe(false);
  });

  it('PlayerLastingInjuriesSchema parses the full group and requires every field', () => {
    expect(PlayerLastingInjuriesSchema.parse(noLastingInjuries)).toEqual(
      noLastingInjuries,
    );
    expect(
      PlayerLastingInjuriesSchema.safeParse({
        ...noLastingInjuries,
        armourReductionCount: undefined,
      }).success,
    ).toBe(false);
  });

  it('UpsertPlayerSchema rejects characteristics without a rulesSetId', () => {
    expect(() =>
      UpsertPlayerSchema.parse({
        ...allCharacteristics,
        externalIds: validExternalIds,
      }),
    ).toThrow();
  });

  it('UpsertPlayerSchema rejects a rulesSetId without characteristics', () => {
    expect(() =>
      UpsertPlayerSchema.parse({
        name: 'Griff Oberwald',
        rulesSetId: 4,
        externalIds: validExternalIds,
      }),
    ).toThrow();
  });

  it('UpsertPlayerSchema drops a characteristic increase count', () => {
    // Increases are advancement rows, synced separately; an unknown key on
    // the upsert is stripped, not stored.
    const parsed = UpsertPlayerSchema.parse({
      name: 'Griff Oberwald',
      teamEraId: 10,
      positionId: 20,
      moveIncreaseCount: 2,
      externalIds: [{ externalSystemId: 1, externalId: '1' }],
    });
    expect(parsed).not.toHaveProperty('moveIncreaseCount');
  });

  it('UpsertPlayerSchema accepts lasting injuries on their own', () => {
    expect(
      UpsertPlayerSchema.safeParse({
        name: 'Griff Oberwald',
        teamEraId: 10,
        positionId: 20,
        ...noLastingInjuries,
        externalIds: [{ externalSystemId: 1, externalId: '1' }],
      }).success,
    ).toBe(true);
  });
});

describe('SyncScrapedSppAdjustmentsSchema', () => {
  it('accepts a scraped total and a null scraped total', () => {
    const parsed = SyncScrapedSppAdjustmentsSchema.parse({
      players: [
        { playerId: 1, scrapedTotal: 16 },
        { playerId: 2, scrapedTotal: null },
      ],
    });

    expect(parsed.players).toHaveLength(2);
    expect(parsed.players[1]?.scrapedTotal).toBeNull();
  });

  it('rejects a missing scrapedTotal — omitted and null are different answers', () => {
    expect(() =>
      SyncScrapedSppAdjustmentsSchema.parse({ players: [{ playerId: 1 }] }),
    ).toThrow();
  });

  it('rejects a non-integer scraped total', () => {
    expect(() =>
      SyncScrapedSppAdjustmentsSchema.parse({
        players: [{ playerId: 1, scrapedTotal: 1.5 }],
      }),
    ).toThrow();
  });
});

describe('SyncReportedSppAdjustmentsSchema', () => {
  it('accepts players with no career counts', () => {
    expect(
      SyncReportedSppAdjustmentsSchema.parse({
        players: [{ playerId: 1 }, { playerId: 2 }],
      }),
    ).toEqual({ players: [{ playerId: 1 }, { playerId: 2 }] });
  });

  it('accepts a player carrying career counts', () => {
    const counts = {
      touchdown: 12,
      completion: 4,
      interception: 2,
      mvp_award: 3,
      casualty: 5,
    };
    expect(
      SyncReportedSppAdjustmentsSchema.parse({
        players: [{ playerId: 1, careerCounts: counts }],
      }),
    ).toEqual({ players: [{ playerId: 1, careerCounts: counts }] });
  });

  it('accepts a reported total per player', () => {
    expect(
      SyncReportedSppAdjustmentsSchema.parse({
        players: [{ playerId: 1, reportedSppTotal: 20 }],
      }).players[0]?.reportedSppTotal,
    ).toBe(20);
  });

  it('rejects a fractional reported total', () => {
    expect(
      SyncReportedSppAdjustmentsSchema.safeParse({
        players: [{ playerId: 1, reportedSppTotal: 1.5 }],
      }).success,
    ).toBe(false);
  });

  it('rejects a non-integer player id', () => {
    expect(() =>
      SyncReportedSppAdjustmentsSchema.parse({ players: [{ playerId: 1.5 }] }),
    ).toThrow();
  });

  it('rejects a negative career count', () => {
    expect(() =>
      SyncReportedSppAdjustmentsSchema.parse({
        players: [
          {
            playerId: 1,
            careerCounts: {
              touchdown: -1,
              completion: 0,
              interception: 0,
              mvp_award: 0,
              casualty: 0,
            },
          },
        ],
      }),
    ).toThrow();
  });

  it('rejects career counts missing a group', () => {
    expect(() =>
      SyncReportedSppAdjustmentsSchema.parse({
        players: [
          {
            playerId: 1,
            careerCounts: {
              touchdown: 1,
              completion: 0,
              interception: 0,
              mvp_award: 0,
            },
          },
        ],
      }),
    ).toThrow();
  });
});

describe('SPP_CAREER_COUNT_KEYS', () => {
  it('lists every career-count group exactly once', () => {
    expect([...SPP_CAREER_COUNT_KEYS]).toEqual([
      'touchdown',
      'completion',
      'interception',
      'mvp_award',
      'casualty',
    ]);
  });
});

describe('PLAYER_LASTING_INJURY_KEYS', () => {
  it('lists every lasting-injury field exactly once', () => {
    expect([...PLAYER_LASTING_INJURY_KEYS]).toEqual([
      'missNextGame',
      'nigglingInjuryCount',
      'moveReductionCount',
      'strengthReductionCount',
      'agilityReductionCount',
      'passingReductionCount',
      'armourReductionCount',
    ]);
  });
});

describe('SyncLastingInjuryHistorySchema', () => {
  it('accepts a list of player ids, including an empty list', () => {
    expect(
      SyncLastingInjuryHistorySchema.parse({ playerIds: [1, 2, 3] }),
    ).toEqual({ playerIds: [1, 2, 3] });
    expect(SyncLastingInjuryHistorySchema.parse({ playerIds: [] })).toEqual({
      playerIds: [],
    });
  });

  it('rejects a missing playerIds', () => {
    expect(() => SyncLastingInjuryHistorySchema.parse({})).toThrow();
  });
});

describe('SyncLastingInjuryHistoryResultSchema', () => {
  it('accepts the backfilled player ids', () => {
    expect(
      SyncLastingInjuryHistoryResultSchema.parse({
        backfilledPlayerIds: [7],
      }),
    ).toEqual({ backfilledPlayerIds: [7] });
  });
});

describe('SyncSppAdjustmentsResultSchema', () => {
  it('accepts order problems', () => {
    const parsed = {
      updatedPlayerIds: [3],
      orderProblems: [
        {
          playerId: 3,
          name: 'Karcheres',
          problem:
            "this order cannot cost exactly the 14 SPP reported as spent under any rules set of the player's era",
        },
      ],
    };
    expect(SyncSppAdjustmentsResultSchema.parse(parsed)).toEqual(parsed);
  });

  it('rejects an order problem without its text', () => {
    expect(() =>
      SyncSppAdjustmentsResultSchema.parse({
        updatedPlayerIds: [3],
        orderProblems: [{ playerId: 3, name: 'Karcheres' }],
      }),
    ).toThrow();
  });

  it('accepts the updated player ids', () => {
    expect(
      SyncSppAdjustmentsResultSchema.parse({ updatedPlayerIds: [3] }),
    ).toEqual({ updatedPlayerIds: [3] });
  });

  it('accepts a nonzero-adjustment summary', () => {
    expect(
      SyncSppAdjustmentsResultSchema.parse({
        updatedPlayerIds: [3],
        nonzeroAdjustments: [
          {
            playerId: 3,
            name: 'Karcheres',
            adjustment: 6,
            hadCareerCounts: true,
          },
        ],
      }),
    ).toEqual({
      updatedPlayerIds: [3],
      nonzeroAdjustments: [
        {
          playerId: 3,
          name: 'Karcheres',
          adjustment: 6,
          hadCareerCounts: true,
        },
      ],
    });
  });

  it('rejects a nonzero-adjustment entry with hadCareerCounts omitted', () => {
    expect(() =>
      SyncSppAdjustmentsResultSchema.parse({
        updatedPlayerIds: [3],
        nonzeroAdjustments: [
          {
            playerId: 3,
            name: 'Karcheres',
            adjustment: 6,
          },
        ],
      }),
    ).toThrow();
  });

  it('rejects a nonzero-adjustment entry with a non-boolean hadCareerCounts', () => {
    expect(() =>
      SyncSppAdjustmentsResultSchema.parse({
        updatedPlayerIds: [3],
        nonzeroAdjustments: [
          {
            playerId: 3,
            name: 'Karcheres',
            adjustment: 6,
            hadCareerCounts: 'true',
          },
        ],
      }),
    ).toThrow();
  });
});
