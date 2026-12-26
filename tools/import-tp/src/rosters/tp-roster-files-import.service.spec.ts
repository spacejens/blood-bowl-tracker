import type { ApiClient } from '@blood-bowl-tracker/api-client';
import { API_CLIENT } from '@blood-bowl-tracker/api-client';
import type {
  TpMatchEmbeddedPlayer,
  TpRosterImportResult,
} from '@blood-bowl-tracker/api-contract';
import {
  ImportResultService,
  ImportRunnerService,
  RosterCopyPrecedenceService,
  TpPlayerFreshnessService,
} from '@blood-bowl-tracker/import';
import type { TpRoster } from '@blood-bowl-tracker/parse-tp';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { MockInstance } from 'vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import type { RosterEntry } from '../source/roster-collection.service';
import { TpRosterFilesImportService } from './tp-roster-files-import.service';

/** A minimal roster entry: a distinguishable id, era and competition. */
function entry(
  rosterId: string,
  era: string,
  competition = 'comp',
): RosterEntry {
  const roster: TpRoster = {
    id: rosterId,
    teamName: `Team ${rosterId}`,
    teamRaceCode: 'Orc',
    raceName: 'Orc',
    coachTpId: 'coach-1',
    coachName: 'Coach 1',
    positions: [],
    starPositions: [],
    players: [],
  };
  return { roster, era, competition, content: { raw: rosterId } };
}

/** A roster entry for one copy of a roster file, with its raw content. */
function copy(options: {
  era: string;
  competition: string;
  content: string;
  lastMatchFinishedAt?: number;
}): RosterEntry {
  const base = entry('1', options.era, options.competition);
  return {
    ...base,
    roster: {
      ...base.roster,
      ...(options.lastMatchFinishedAt !== undefined && {
        lastMatchFinishedAt: new Date(options.lastMatchFinishedAt),
      }),
    },
    content: options.content,
  };
}

/** A minimal match-embedded player, distinguishable by id/rosterId. */
function rosterPlayer(
  overrides: Partial<TpMatchEmbeddedPlayer> = {},
): TpMatchEmbeddedPlayer {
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

/** A canned `tpRosters.import` result, overridable per case. */
function outcome(
  overrides: Partial<TpRosterImportResult> = {},
): TpRosterImportResult {
  return {
    team: { success: true, imported: 1, errors: [] },
    players: { success: true, imported: 0, errors: [] },
    teamEras: [],
    importedPlayers: [],
    ...overrides,
  };
}

describe('TpRosterFilesImportService', () => {
  let service: TpRosterFilesImportService;
  let client: DeepMockProxy<ApiClient>;
  let importRunner: MockProxy<ImportRunnerService>;
  let resultSpy: MockInstance<ImportResultService['result']>;
  let ids: TpIdShapeService;
  let precedence: RosterCopyPrecedenceService;

  beforeEach(async () => {
    client = mockDeep<ApiClient>();
    importRunner = mock<ImportRunnerService>();

    const moduleRef = await Test.createTestingModule({
      providers: [
        TpRosterFilesImportService,
        { provide: API_CLIENT, useValue: client },
        { provide: ImportRunnerService, useValue: importRunner },
        // Pure and constructor-free (CLAUDE.md carve-out): its `error`, `warning`
        // and `result` run for real.
        ImportResultService,
        // Pure and dependency-free, so the precedence cases assert the whole path.
        RosterCopyPrecedenceService,
        // Pure and dependency-free (CLAUDE.md carve-out).
        TpIdShapeService,
        TpPlayerFreshnessService,
      ],
    }).compile();
    service = moduleRef.get(TpRosterFilesImportService);
    ids = moduleRef.get(TpIdShapeService);
    precedence = moduleRef.get(RosterCopyPrecedenceService);
    resultSpy = vi.spyOn(moduleRef.get(ImportResultService), 'result');
  });

  it('sends each roster file raw, with its era, system name and match-embedded players', async () => {
    const departed = rosterPlayer({ id: 5009, rosterId: '1' });
    importRunner.recordUpsertResult.mockResolvedValue(outcome());

    await service.importRosterFiles({
      rosters: [entry('1', 'Fourth era', 'league-a')],
      matchEmbeddedPlayersByRosterId: new Map([['1', [departed]]]),
      legacyIdsByUuid: new Map(),
    });

    const options = defined(importRunner.recordUpsertResult.mock.calls[0]?.[0]);
    client.tpRosters.import.mockResolvedValue(outcome());
    await options.upsert();
    expect(client.tpRosters.import).toHaveBeenCalledWith({
      roster: { raw: '1' },
      era: 'Fourth era',
      deferSppTotal: true,
      matchEmbeddedPlayers: [
        {
          id: 5009,
          name: departed.name,
          number: departed.number,
          lineUpMasterId: departed.lineUpMasterId,
          rosterId: '1',
          fallbackPositionName: departed.fallbackPositionName,
          isBigGuy: departed.isBigGuy,
          totalStarPlayerPoints: departed.totalStarPlayerPoints,
        },
      ],
    });
    expect(options.item).toEqual({ rosterId: '1', era: 'Fourth era' });
    expect(options.buildErrorMessage(new Error('boom'))).toBe(
      'Failed to import roster 1 (era "Fourth era"): boom',
    );
  });

  it('sends a UUID roster the match-embedded players stored under its UUID', async () => {
    const uuid = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
    const departed = rosterPlayer({ id: 5010, rosterId: uuid });
    importRunner.recordUpsertResult.mockResolvedValue(outcome());

    await service.importRosterFiles({
      rosters: [entry(uuid, 'Fourth era', 'ogretoberfest-14')],
      matchEmbeddedPlayersByRosterId: new Map([[uuid, [departed]]]),
      legacyIdsByUuid: new Map(),
    });

    const options = defined(importRunner.recordUpsertResult.mock.calls[0]?.[0]);
    client.tpRosters.import.mockResolvedValue(outcome());
    await options.upsert();
    expect(client.tpRosters.import).toHaveBeenCalledWith(
      expect.objectContaining({
        matchEmbeddedPlayers: [expect.objectContaining({ id: 5010 })],
      }),
    );
    expect(options.item).toEqual({ rosterId: uuid, era: 'Fourth era' });
  });

  it('sends a UUID roster the match-embedded players filed under its old numeric id', async () => {
    const uuid = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
    const departed = rosterPlayer({ id: 5011, rosterId: '220540' });
    importRunner.recordUpsertResult.mockResolvedValue(outcome());

    // This copy names no old id itself; the run's alias map does.
    await service.importRosterFiles({
      rosters: [entry(uuid, 'Fourth era', 'ogretoberfest-14')],
      matchEmbeddedPlayersByRosterId: new Map([['220540', [departed]]]),
      legacyIdsByUuid: new Map([[uuid, '220540']]),
    });

    const options = defined(importRunner.recordUpsertResult.mock.calls[0]?.[0]);
    client.tpRosters.import.mockResolvedValue(outcome());
    await options.upsert();
    expect(client.tpRosters.import).toHaveBeenCalledWith(
      expect.objectContaining({
        matchEmbeddedPlayers: [expect.objectContaining({ id: 5011 })],
      }),
    );
    expect(options.item).toEqual({ rosterId: uuid, era: 'Fourth era' });
  });

  it("sends the alias map's old id when a UUID copy naming none wins its team's bucket", async () => {
    const uuid = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
    const numeric = entry('220540', 'Fourth era', 'old-format');
    const plain = entry(uuid, 'Fourth era', 'new-format');
    plain.roster = { ...plain.roster, lastMatchFinishedAt: new Date(300) };
    importRunner.recordUpsertResult.mockResolvedValue(outcome());
    client.tpRosters.import.mockResolvedValue(outcome());

    await service.importRosterFiles({
      rosters: [numeric, plain],
      matchEmbeddedPlayersByRosterId: new Map(),
      legacyIdsByUuid: new Map([[uuid, '220540']]),
    });

    expect(importRunner.recordUpsertResult).toHaveBeenCalledTimes(1);
    const options = defined(importRunner.recordUpsertResult.mock.calls[0]?.[0]);
    await options.upsert();
    expect(client.tpRosters.import).toHaveBeenCalledWith(
      expect.objectContaining({ roster: { raw: uuid }, legacyTpId: '220540' }),
    );
    // The bucket's numeric id is already sent as the old id.
    expect(
      defined(client.tpRosters.import.mock.calls[0]?.[0]),
    ).not.toHaveProperty('aliasTpIds');
  });

  it("sends the bucket's UUIDs as alias ids when a numeric copy wins it", async () => {
    const uuid = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
    const otherUuid = 'f0000000-0000-4000-8000-000000000000';
    const numeric = entry('220540', 'Fourth era', 'old-format');
    numeric.roster = { ...numeric.roster, lastMatchFinishedAt: new Date(300) };
    const plain = entry(uuid, 'Fourth era', 'new-format');
    const other = entry(otherUuid, 'Fourth era', 'other-format');
    importRunner.recordUpsertResult.mockResolvedValue(outcome());
    client.tpRosters.import.mockResolvedValue(outcome());

    await service.importRosterFiles({
      rosters: [plain, numeric, other, entry(uuid, 'Fourth era', 'again')],
      matchEmbeddedPlayersByRosterId: new Map(),
      legacyIdsByUuid: new Map([
        [uuid, '220540'],
        [otherUuid, '220540'],
      ]),
    });

    expect(importRunner.recordUpsertResult).toHaveBeenCalledTimes(1);
    const options = defined(importRunner.recordUpsertResult.mock.calls[0]?.[0]);
    await options.upsert();
    const sent = defined(client.tpRosters.import.mock.calls[0]?.[0]);
    expect(sent).toEqual(
      expect.objectContaining({
        roster: { raw: '220540' },
        aliasTpIds: [uuid, otherUuid],
        eraAliasTpIds: [uuid, otherUuid],
      }),
    );
    expect(sent).not.toHaveProperty('legacyTpId');
  });

  it("sends a run-wide UUID from another era as a team alias only, not as the era's", async () => {
    const uuid = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
    const otherEraUuid = 'f0000000-0000-4000-8000-000000000000';
    importRunner.recordUpsertResult.mockResolvedValue(outcome());
    client.tpRosters.import.mockResolvedValue(outcome());

    await service.importRosterFiles({
      rosters: [
        entry(uuid, 'Fourth era', 'new-format'),
        entry(otherEraUuid, 'Third era', 'other-format'),
      ],
      matchEmbeddedPlayersByRosterId: new Map(),
      legacyIdsByUuid: new Map([
        [uuid, '220540'],
        [otherEraUuid, '220540'],
      ]),
    });

    for (const [options] of importRunner.recordUpsertResult.mock.calls) {
      await options.upsert();
    }
    const sent = client.tpRosters.import.mock.calls.find(
      ([input]) => input.era === 'Fourth era',
    )?.[0];
    expect(sent).toEqual(
      expect.objectContaining({ aliasTpIds: [otherEraUuid] }),
    );
    expect(sent).not.toHaveProperty('eraAliasTpIds');
  });

  it('sends a numeric roster the UUIDs the alias map ties to it, though no roster file carries them', async () => {
    const uuid = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
    importRunner.recordUpsertResult.mockResolvedValue(outcome());
    client.tpRosters.import.mockResolvedValue(outcome());

    await service.importRosterFiles({
      rosters: [entry('220540', 'Fourth era', 'old-format')],
      matchEmbeddedPlayersByRosterId: new Map(),
      // Learned from a match side only.
      legacyIdsByUuid: new Map([
        [uuid, '220540'],
        ['f0000000-0000-4000-8000-000000000000', '999999'],
      ]),
    });

    const options = defined(importRunner.recordUpsertResult.mock.calls[0]?.[0]);
    await options.upsert();
    const sent = defined(client.tpRosters.import.mock.calls[0]?.[0]);
    expect(sent).not.toHaveProperty('legacyTpId');
    expect(sent).toEqual(expect.objectContaining({ aliasTpIds: [uuid] }));
    expect(sent).not.toHaveProperty('eraAliasTpIds');
  });

  it("sends a UUID roster the alias map's other UUIDs with the same old id", async () => {
    const uuid = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
    const otherUuid = 'f0000000-0000-4000-8000-000000000000';
    importRunner.recordUpsertResult.mockResolvedValue(outcome());
    client.tpRosters.import.mockResolvedValue(outcome());

    await service.importRosterFiles({
      rosters: [entry(uuid, 'Fourth era', 'new-format')],
      matchEmbeddedPlayersByRosterId: new Map(),
      legacyIdsByUuid: new Map([
        [uuid, '220540'],
        [otherUuid, '220540'],
      ]),
    });

    const options = defined(importRunner.recordUpsertResult.mock.calls[0]?.[0]);
    await options.upsert();
    expect(client.tpRosters.import).toHaveBeenCalledWith(
      expect.objectContaining({
        legacyTpId: '220540',
        aliasTpIds: [otherUuid],
      }),
    );
  });

  it('sends no legacyTpId or alias ids for a roster the alias map names nowhere', async () => {
    importRunner.recordUpsertResult.mockResolvedValue(outcome());
    client.tpRosters.import.mockResolvedValue(outcome());

    await service.importRosterFiles({
      rosters: [entry('220540', 'Fourth era', 'old-format')],
      matchEmbeddedPlayersByRosterId: new Map(),
      legacyIdsByUuid: new Map([
        ['bdc37d92-e867-4968-b3aa-ced1ff984414', '999999'],
      ]),
    });

    const options = defined(importRunner.recordUpsertResult.mock.calls[0]?.[0]);
    await options.upsert();
    const sent = defined(client.tpRosters.import.mock.calls[0]?.[0]);
    expect(sent).not.toHaveProperty('legacyTpId');
    expect(sent).not.toHaveProperty('aliasTpIds');
  });

  it('keeps the highest reported total per player across outcomes', async () => {
    const listing = (reportedSppTotal: number) =>
      outcome({
        importedPlayers: [
          { lineUpId: 5001, playerId: 9, created: false, reportedSppTotal },
        ],
      });
    importRunner.recordUpsertResult
      .mockResolvedValueOnce(listing(10))
      .mockResolvedValueOnce(listing(7));

    const result = await service.importRosterFiles({
      rosters: [entry('1', 'Fourth era'), entry('1', 'Third era')],
      matchEmbeddedPlayersByRosterId: new Map(),
      legacyIdsByUuid: new Map(),
    });

    expect(result.reportedSppTotalsByPlayerId).toEqual(new Map([[9, 10]]));
  });

  describe('choosing one copy per era and roster', () => {
    const tiedCopy = (
      competition: string,
      // A case passes `finishedAt: undefined` for copies with no finish time.
      options: {
        statesModifiers?: boolean;
        finishedAt?: number | undefined;
      } = {},
    ): RosterEntry => {
      const base = copy({
        era: 'Fourth era',
        competition,
        content: competition,
        ...(options.finishedAt !== undefined && {
          lastMatchFinishedAt: options.finishedAt,
        }),
      });
      const none = { MA: 0, ST: 0, AG: 0, PA: 0, AV: 0 };
      const player: TpRoster['players'][number] = {
        ...rosterPlayer(),
        ...(options.statesModifiers && {
          characteristicModifiers: { increases: none, reductions: none },
        }),
      };
      return { ...base, roster: { ...base.roster, players: [player] } };
    };

    const sentCompetitions = async (rosters: RosterEntry[]) => {
      importRunner.recordUpsertResult.mockResolvedValue(outcome());
      client.tpRosters.import.mockResolvedValue(outcome());
      await service.importRosterFiles({
        rosters,
        matchEmbeddedPlayersByRosterId: new Map(),
        // As main.ts builds it (through TpTeamKeysService), from the copies.
        legacyIdsByUuid: ids.legacyIdsByUuid(rosters.map((e) => e.roster)),
      });
      const sent: unknown[] = [];
      for (const [options] of importRunner.recordUpsertResult.mock.calls) {
        await options.upsert();
      }
      for (const [input] of client.tpRosters.import.mock.calls) {
        sent.push(input.roster);
      }
      return sent;
    };

    it.each([100, undefined])(
      'prefers the copy stating modifiers on a tie (finished at %s)',
      async (finishedAt) => {
        const sent = await sentCompetitions([
          tiedCopy('without', { finishedAt }),
          tiedCopy('with', { finishedAt, statesModifiers: true }),
          tiedCopy('also-with', { finishedAt, statesModifiers: true }),
        ]);

        expect(sent).toEqual(['with']);
      },
    );

    it('keeps a newer copy without modifiers over an older one stating them', async () => {
      const sent = await sentCompetitions([
        tiedCopy('older-with', { finishedAt: 100, statesModifiers: true }),
        tiedCopy('newer-without', { finishedAt: 200 }),
      ]);

      expect(sent).toEqual(['newer-without']);
    });

    it('keeps the copy whose newest match finished last', async () => {
      const sent = await sentCompetitions([
        copy({
          era: 'Fourth era',
          competition: 'older',
          content: 'older',
          lastMatchFinishedAt: 100,
        }),
        copy({
          era: 'Fourth era',
          competition: 'newer',
          content: 'newer',
          lastMatchFinishedAt: 300,
        }),
        copy({
          era: 'Fourth era',
          competition: 'middle',
          content: 'middle',
          lastMatchFinishedAt: 200,
        }),
      ]);

      expect(sent).toEqual(['newer']);
    });

    it('keeps the first copy on a tie', async () => {
      const sent = await sentCompetitions([
        copy({
          era: 'Fourth era',
          competition: 'a',
          content: 'first',
          lastMatchFinishedAt: 100,
        }),
        copy({
          era: 'Fourth era',
          competition: 'b',
          content: 'second',
          lastMatchFinishedAt: 100,
        }),
      ]);

      expect(sent).toEqual(['first']);
    });

    it('keeps the first copy when none has a finish instant', async () => {
      const sent = await sentCompetitions([
        copy({ era: 'Fourth era', competition: 'a', content: 'first' }),
        copy({ era: 'Fourth era', competition: 'b', content: 'second' }),
      ]);

      expect(sent).toEqual(['first']);
    });

    it('prefers a copy with a finish instant over one without', async () => {
      const sent = await sentCompetitions([
        copy({ era: 'Fourth era', competition: 'a', content: 'undated' }),
        copy({
          era: 'Fourth era',
          competition: 'b',
          content: 'dated',
          lastMatchFinishedAt: 5,
        }),
      ]);

      expect(sent).toEqual(['dated']);
    });

    it('treats copies under a numeric id and under the UUID naming it as one team', async () => {
      const uuidCopy = (lastMatchFinishedAt: number): RosterEntry => {
        const base = copy({
          era: 'Fourth era',
          competition: 'new-format',
          content: 'uuid',
          lastMatchFinishedAt,
        });
        return {
          ...base,
          roster: {
            ...base.roster,
            id: 'bdc37d92-e867-4968-b3aa-ced1ff984414',
            legacyId: '1',
          },
        };
      };
      const numericCopy = (lastMatchFinishedAt: number) =>
        copy({
          era: 'Fourth era',
          competition: 'old-format',
          content: 'numeric',
          lastMatchFinishedAt,
        });

      expect(await sentCompetitions([numericCopy(300), uuidCopy(100)])).toEqual(
        ['numeric'],
      );
      importRunner.recordUpsertResult.mockReset();
      client.tpRosters.import.mockReset();
      expect(await sentCompetitions([numericCopy(100), uuidCopy(300)])).toEqual(
        ['uuid'],
      );
    });

    it.each([
      ['the copy naming the old id first', true],
      ['the copy naming no old id first', false],
    ])(
      'treats copies of one UUID roster as one team even when only some name its old id, %s',
      async (_label, namingFirst) => {
        const uuidCopy = (options: {
          content: string;
          lastMatchFinishedAt: number;
          legacyId?: string;
        }): RosterEntry => {
          const base = copy({
            era: 'Fourth era',
            competition: options.content,
            content: options.content,
            lastMatchFinishedAt: options.lastMatchFinishedAt,
          });
          return {
            ...base,
            roster: {
              ...base.roster,
              id: 'bdc37d92-e867-4968-b3aa-ced1ff984414',
              ...(options.legacyId === undefined
                ? {}
                : { legacyId: options.legacyId }),
            },
          };
        };
        const naming = uuidCopy({
          content: 'naming',
          lastMatchFinishedAt: 100,
          legacyId: '220540',
        });
        const plain = uuidCopy({ content: 'plain', lastMatchFinishedAt: 300 });

        expect(
          await sentCompetitions(
            namingFirst ? [naming, plain] : [plain, naming],
          ),
        ).toEqual(['plain']);
      },
    );

    it('chooses per era and roster independently', async () => {
      const sent = await sentCompetitions([
        copy({
          era: 'Fourth era',
          competition: 'a',
          content: 'fourth-old',
          lastMatchFinishedAt: 1,
        }),
        copy({
          era: 'Third era',
          competition: 'b',
          content: 'third',
          lastMatchFinishedAt: 1,
        }),
        copy({
          era: 'Fourth era',
          competition: 'c',
          content: 'fourth-new',
          lastMatchFinishedAt: 2,
        }),
      ]);

      expect(sent).toEqual(['fourth-new', 'third']);
    });
  });

  it('keeps the unspent snapshot reported beside the highest total', async () => {
    const listing = (snapshotSppTotal: number, unspentSpp: number) =>
      outcome({
        importedPlayers: [
          {
            lineUpId: 5001,
            playerId: 9,
            created: false,
            reportedSppTotal: snapshotSppTotal,
            unspentSppSnapshot: { unspentSpp, snapshotSppTotal },
          },
        ],
      });
    importRunner.recordUpsertResult
      .mockResolvedValueOnce(listing(10, 4))
      .mockResolvedValueOnce(listing(7, 1));

    const result = await service.importRosterFiles({
      rosters: [entry('1', 'Fourth era'), entry('1', 'Third era')],
      matchEmbeddedPlayersByRosterId: new Map(),
      legacyIdsByUuid: new Map(),
    });

    expect(result.unspentSppSnapshotsByPlayerId).toEqual(
      new Map([[9, { unspentSpp: 4, snapshotSppTotal: 10 }]]),
    );
  });

  describe('merging unspent snapshots across entries', () => {
    const listing = (snapshot?: {
      unspentSpp: number;
      snapshotSppTotal: number;
    }) =>
      outcome({
        importedPlayers: [
          {
            lineUpId: 5001,
            playerId: 9,
            created: false,
            reportedSppTotal: snapshot?.snapshotSppTotal ?? 7,
            ...(snapshot === undefined ? {} : { unspentSppSnapshot: snapshot }),
          },
        ],
      });

    const importTwo = async (
      first: ReturnType<typeof listing>,
      second: ReturnType<typeof listing>,
    ) => {
      importRunner.recordUpsertResult
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(second);
      return service.importRosterFiles({
        rosters: [entry('1', 'Fourth era'), entry('1', 'Third era')],
        matchEmbeddedPlayersByRosterId: new Map(),
        legacyIdsByUuid: new Map(),
      });
    };

    it('replaces a lower-total snapshot with a later, higher-total one', async () => {
      const result = await importTwo(
        listing({ unspentSpp: 1, snapshotSppTotal: 7 }),
        listing({ unspentSpp: 4, snapshotSppTotal: 10 }),
      );

      expect(result.unspentSppSnapshotsByPlayerId).toEqual(
        new Map([[9, { unspentSpp: 4, snapshotSppTotal: 10 }]]),
      );
    });

    it('prefers the lower unspent figure at equal totals, in either order', async () => {
      const stale = { unspentSpp: 6, snapshotSppTotal: 20 };
      const fresh = { unspentSpp: 0, snapshotSppTotal: 20 };

      for (const [first, second] of [
        [stale, fresh],
        [fresh, stale],
      ]) {
        const result = await importTwo(listing(first), listing(second));

        expect(result.unspentSppSnapshotsByPlayerId).toEqual(
          new Map([[9, fresh]]),
        );
      }
    });

    it('lets the later entry win when totals and unspent figures are equal', async () => {
      const later = { unspentSpp: 3, snapshotSppTotal: 10 };
      const result = await importTwo(
        listing({ unspentSpp: 3, snapshotSppTotal: 10 }),
        listing(later),
      );

      expect(result.unspentSppSnapshotsByPlayerId.get(9)).toBe(later);
    });

    it('keeps the higher total even with a higher unspent figure, in either order', async () => {
      const low = { unspentSpp: 0, snapshotSppTotal: 10 };
      const high = { unspentSpp: 8, snapshotSppTotal: 14 };

      for (const [first, second] of [
        [low, high],
        [high, low],
      ]) {
        const result = await importTwo(listing(first), listing(second));

        expect(result.unspentSppSnapshotsByPlayerId).toEqual(
          new Map([[9, high]]),
        );
      }
    });

    it('keeps a known snapshot when a later entry has none', async () => {
      const result = await importTwo(
        listing({ unspentSpp: 4, snapshotSppTotal: 10 }),
        listing(),
      );

      expect(result.unspentSppSnapshotsByPlayerId).toEqual(
        new Map([[9, { unspentSpp: 4, snapshotSppTotal: 10 }]]),
      );
    });

    it('takes a snapshot from a later entry when the first had none', async () => {
      const result = await importTwo(
        listing(),
        listing({ unspentSpp: 4, snapshotSppTotal: 10 }),
      );

      expect(result.unspentSppSnapshotsByPlayerId).toEqual(
        new Map([[9, { unspentSpp: 4, snapshotSppTotal: 10 }]]),
      );
    });
  });

  it('sends a roster found in several competitions of one era once', async () => {
    importRunner.recordUpsertResult.mockResolvedValue(outcome());

    await service.importRosterFiles({
      rosters: [entry('1', 'Fourth era', 'a'), entry('1', 'Fourth era', 'b')],
      matchEmbeddedPlayersByRosterId: new Map(),
      legacyIdsByUuid: new Map(),
    });

    expect(importRunner.recordUpsertResult).toHaveBeenCalledTimes(1);
  });

  it('throws when no copy of a roster is chosen', async () => {
    vi.spyOn(precedence, 'newest').mockReturnValue([]);

    await expect(
      service.importRosterFiles({
        rosters: [entry('1', 'Fourth era', 'league-a')],
        matchEmbeddedPlayersByRosterId: new Map(),
        legacyIdsByUuid: new Map(),
      }),
    ).rejects.toThrow('No roster copy was chosen among those read as 1.');
  });

  it('sends the same roster once per era', async () => {
    importRunner.recordUpsertResult.mockResolvedValue(outcome());

    await service.importRosterFiles({
      rosters: [entry('1', 'Fourth era'), entry('1', 'Third era')],
      matchEmbeddedPlayersByRosterId: new Map(),
      legacyIdsByUuid: new Map(),
    });

    expect(importRunner.recordUpsertResult).toHaveBeenCalledTimes(2);
  });

  it("maps every imported player's lineUpId to its DB id and collects inserted ids", async () => {
    importRunner.recordUpsertResult.mockResolvedValue(
      outcome({
        importedPlayers: [
          {
            lineUpId: 5001,
            playerId: 700,
            created: true,
            reportedSppTotal: 12,
          },
          {
            lineUpId: 5002,
            playerId: 701,
            created: false,
            reportedSppTotal: 3,
          },
        ],
      }),
    );

    const result = await service.importRosterFiles({
      rosters: [entry('1', 'Fourth era')],
      matchEmbeddedPlayersByRosterId: new Map(),
      legacyIdsByUuid: new Map(),
    });

    expect([...result.playerIdsByLineUpId]).toEqual([
      [5001, 700],
      [5002, 701],
    ]);
    expect(result.insertedPlayerIds).toEqual([700]);
  });

  it('sums imported counts and gathers errors into separate team and player results', async () => {
    const teamError = { item: { canned: 'team' }, message: 'team boom' };
    const playerError = { item: { canned: 'player' }, message: 'player boom' };
    importRunner.recordUpsertResult.mockResolvedValue(
      outcome({
        team: { success: false, imported: 2, errors: [teamError] },
        players: { success: false, imported: 3, errors: [playerError] },
      }),
    );
    const result = await service.importRosterFiles({
      rosters: [entry('1', 'Fourth era')],
      matchEmbeddedPlayersByRosterId: new Map(),
      legacyIdsByUuid: new Map(),
    });

    expect(resultSpy).toHaveBeenNthCalledWith(1, {
      imported: 2,
      errors: [teamError],
    });
    expect(resultSpy).toHaveBeenNthCalledWith(2, {
      imported: 3,
      errors: [playerError],
    });
    expect(result.teamResult).toEqual({
      success: false,
      imported: 2,
      errors: [teamError],
    });
    expect(result.playerResult).toEqual({
      success: false,
      imported: 3,
      errors: [playerError],
    });
  });

  it('deduplicates identical team and player errors across calls', async () => {
    const teamError = {
      item: { era: 'Fourth era', rulesSets: [] },
      message: 'Era "Fourth era" declares 0 rules sets; skipped.',
    };
    const playerError = {
      item: { position: 'Ogre' },
      message: 'No curated characteristics for "Ogre"; skipped.',
    };
    importRunner.recordUpsertResult.mockResolvedValue(
      outcome({
        team: { success: false, imported: 1, errors: [teamError] },
        players: { success: false, imported: 0, errors: [playerError] },
      }),
    );

    await service.importRosterFiles({
      rosters: [entry('1', 'Fourth era'), entry('2', 'Fourth era')],
      matchEmbeddedPlayersByRosterId: new Map(),
      legacyIdsByUuid: new Map(),
    });

    expect(resultSpy).toHaveBeenNthCalledWith(1, {
      imported: 2,
      errors: [teamError],
    });
    expect(resultSpy).toHaveBeenNthCalledWith(2, {
      imported: 0,
      errors: [playerError],
    });
  });

  it('keeps distinct team and player errors across calls', async () => {
    // Same message, different item: proves the dedup key is [item, message]
    // together, not message alone -- a message-only key would wrongly
    // collapse these two into one.
    const teamErrorA = { item: { rosterId: 1 }, message: 'boom' };
    const teamErrorB = { item: { rosterId: 2 }, message: 'boom' };
    const playerErrorA = { item: { playerId: 1 }, message: 'boom' };
    const playerErrorB = { item: { playerId: 2 }, message: 'boom' };
    importRunner.recordUpsertResult
      .mockResolvedValueOnce(
        outcome({
          team: { success: false, imported: 0, errors: [teamErrorA] },
          players: { success: false, imported: 0, errors: [playerErrorA] },
        }),
      )
      .mockResolvedValueOnce(
        outcome({
          team: { success: false, imported: 0, errors: [teamErrorB] },
          players: { success: false, imported: 0, errors: [playerErrorB] },
        }),
      );

    await service.importRosterFiles({
      rosters: [entry('1', 'Fourth era'), entry('2', 'Fourth era')],
      matchEmbeddedPlayersByRosterId: new Map(),
      legacyIdsByUuid: new Map(),
    });

    expect(resultSpy).toHaveBeenNthCalledWith(1, {
      imported: 0,
      errors: [teamErrorA, teamErrorB],
    });
    expect(resultSpy).toHaveBeenNthCalledWith(2, {
      imported: 0,
      errors: [playerErrorA, playerErrorB],
    });
  });

  it('records a failed call on the team result and carries on', async () => {
    importRunner.recordUpsertResult
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(
        outcome({ team: { success: true, imported: 1, errors: [] } }),
      );

    const result = await service.importRosterFiles({
      rosters: [entry('1', 'Fourth era'), entry('2', 'Fourth era')],
      matchEmbeddedPlayersByRosterId: new Map(),
      legacyIdsByUuid: new Map(),
    });

    expect(resultSpy).toHaveBeenNthCalledWith(1, {
      imported: 1,
      errors: [],
    });
    expect(result).toBeDefined();
  });
});
