import { ConfigErrorMessageService } from '@blood-bowl-tracker/import';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { ImportBblConfigService } from '../config/import-bbl-config.service';
import { EraConfigService } from './era-config.service';

async function buildService(
  configuredLeagues: unknown,
): Promise<EraConfigService> {
  const config = mock<ImportBblConfigService>();
  config.get.mockImplementation((key: string) =>
    key === 'leagues' ? configuredLeagues : undefined,
  );
  const moduleRef = await Test.createTestingModule({
    providers: [
      EraConfigService,
      { provide: ImportBblConfigService, useValue: config },
      // Real, not mocked: a pure, dependency-free formatting service whose
      // exact output is what this spec's error assertions check.
      ConfigErrorMessageService,
    ],
  }).compile();
  return moduleRef.get(EraConfigService);
}

function makeService(eras: unknown): Promise<EraConfigService> {
  return buildService([{ name: 'tLoEG', eras }]);
}

function makeServiceForLeagues(leagues: unknown): Promise<EraConfigService> {
  return buildService(leagues);
}

const validEras = [
  {
    identity: { name: 'Living rulebook' },
    dates: { autoAssignByDate: true },
    players: {
      firstPlayerId: 1,
      lastPlayerId: 5000,
      autoAssignByPlayerId: true,
    },
  },
  {
    identity: { name: 'BB2020' },
    dates: { autoAssignByDate: true },
    players: { firstPlayerId: 5001, autoAssignByPlayerId: true },
  },
];

describe('EraConfigService', () => {
  it('parses a valid eras array, leaving an omitted lastPlayerId undefined', async () => {
    const service = await makeService(validEras);
    const eras = service.getEras();
    expect(eras).toHaveLength(2);
    const first = defined(eras[0]);
    expect(first.identity).toEqual({ name: 'Living rulebook' });
    expect(first.dates).toEqual({ autoAssignByDate: true });
    expect(first.players).toEqual({
      firstPlayerId: 1,
      lastPlayerId: 5000,
      autoAssignByPlayerId: true,
    });
    const second = defined(eras[1]);
    expect(second.players.lastPlayerId).toBeUndefined();
    expect(second.players.firstPlayerId).toBe(5001);
  });

  it('loads a config still carrying rulesSets, startDate and endDate, leaving those keys out', async () => {
    const service = await makeService([
      {
        identity: { name: 'First era', rulesSets: ['CRP', 'CRP+', 'BB2016'] },
        dates: {
          startDate: '2011-09-09',
          endDate: '2021-09-01',
          autoAssignByDate: true,
        },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
      },
    ]);
    const era = defined(service.getEras()[0]);
    expect(era.identity).toEqual({ name: 'First era' });
    expect(era.dates).toEqual({ autoAssignByDate: true });
  });

  it("names an era's own position in its league for a shape error in a later league", async () => {
    const service = await makeServiceForLeagues([
      { name: 'tLoEG', eras: [validEras[0], validEras[1]] },
      {
        name: 'GBBL',
        eras: [{ ...validEras[0], identity: { name: '' } }],
      },
    ]);
    expect(() => service.getEras()).toThrow('leagues[1].eras[0].identity.name');
  });

  it('stamps each era with its location in the config file', async () => {
    const service = await makeServiceForLeagues([
      { name: 'tLoEG', eras: validEras },
      {
        name: 'GBBL',
        eras: [{ ...validEras[0], identity: { name: 'GBBL 1' } }],
      },
    ]);
    expect(service.getEras().map((era) => era.location)).toEqual([
      'leagues[0].eras[0]',
      'leagues[0].eras[1]',
      'leagues[1].eras[0]',
    ]);
  });

  it('throws when leagues is not set', async () => {
    const service = await makeServiceForLeagues(undefined);
    expect(() => service.getEras()).toThrow(
      'leagues is not set in import-bbl-config.json5. Set it to a ' +
        'non-empty array of leagues, each with a name and an eras ' +
        'array, e.g. [{ name: "tLoEG", eras: [ ... ] }].',
    );
  });

  it('throws when leagues is not a non-empty array', async () => {
    const service = await makeServiceForLeagues([]);
    expect(() => service.getEras()).toThrow(
      'leagues in import-bbl-config.json5 must be a non-empty array of leagues.',
    );
  });

  it('stamps each era with the name of the league it came from', async () => {
    const leagues = [
      {
        name: 'tLoEG',
        eras: [
          {
            identity: { name: 'First era' },
            dates: { autoAssignByDate: true },
            players: { firstPlayerId: 1, autoAssignByPlayerId: true },
          },
        ],
      },
      {
        name: 'GBBL',
        eras: [
          {
            identity: { name: 'GBBL 1' },
            dates: { autoAssignByDate: false },
            players: { autoAssignByPlayerId: false },
            competitions: { overrides: [{ bblId: '55', type: 'season' }] },
            teams: { teamCodeOverrides: ['fes2'] },
          },
        ],
      },
    ];
    const service = await makeServiceForLeagues(leagues);
    const eras = service.getEras();
    expect(eras).toHaveLength(2);
    expect(eras[0]?.identity.name).toBe('First era');
    expect(eras[0]?.leagueName).toBe('tLoEG');
    expect(eras[1]?.identity.name).toBe('GBBL 1');
    expect(eras[1]?.leagueName).toBe('GBBL');
  });

  it('throws when a league entry has an empty name', async () => {
    const leagues = [
      {
        name: '',
        eras: [
          {
            identity: { name: 'First era' },
            dates: { autoAssignByDate: true },
            players: { firstPlayerId: 1, autoAssignByPlayerId: true },
          },
        ],
      },
    ];
    const service = await makeServiceForLeagues(leagues);
    expect(() => service.getEras()).toThrow('leagues[0].name');
  });

  it('rejects the same era name used in more than one league', async () => {
    const leagues = [
      {
        name: 'tLoEG',
        eras: [
          {
            identity: { name: 'Shared' },
            dates: { autoAssignByDate: true },
            players: { firstPlayerId: 1, autoAssignByPlayerId: true },
          },
        ],
      },
      {
        name: 'GBBL',
        eras: [
          {
            identity: { name: 'Shared' },
            dates: { autoAssignByDate: false },
            players: { autoAssignByPlayerId: false },
            teams: { teamCodeOverrides: ['fes2'] },
          },
        ],
      },
    ];
    const service = await makeServiceForLeagues(leagues);
    expect(() => service.getEras()).toThrow(
      'leagues: era name "Shared" is used in more than one league ' +
        '(leagues "tLoEG" and "GBBL"). Era names must be unique across all leagues.',
    );
  });

  it('throws when an entry has an empty name', async () => {
    const eras = [
      {
        identity: { name: '' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('identity.name');
  });

  it('throws when autoAssignByDate is missing or not a boolean', async () => {
    const eras = [
      {
        identity: { name: 'BB2020' },
        dates: {},
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('dates.autoAssignByDate');
  });

  it('throws when autoAssignByPlayerId is missing or not a boolean', async () => {
    const eras = [
      {
        identity: { name: 'BB2020' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1 },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('players.autoAssignByPlayerId');
  });

  it('requires firstPlayerId when autoAssignByPlayerId is true', async () => {
    const eras = [
      {
        identity: { name: 'BB2020' },
        dates: { autoAssignByDate: true },
        players: { autoAssignByPlayerId: true },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('players.firstPlayerId');
  });

  it('allows firstPlayerId/lastPlayerId to be omitted when autoAssignByPlayerId is false', async () => {
    const eras = [
      {
        identity: { name: 'Stunty' },
        dates: { autoAssignByDate: false },
        players: { autoAssignByPlayerId: false },
        teams: { teamCodeOverrides: ['rad'] },
      },
    ];
    const service = await makeService(eras);
    const era = defined(service.getEras()[0]);
    expect(era.players.firstPlayerId).toBeUndefined();
    expect(era.players.lastPlayerId).toBeUndefined();
    expect(era.players.autoAssignByPlayerId).toBe(false);
  });

  it('validates firstPlayerId when present even though autoAssignByPlayerId is false', async () => {
    const eras = [
      {
        identity: { name: 'Stunty' },
        dates: { autoAssignByDate: false },
        players: { firstPlayerId: 0, autoAssignByPlayerId: false },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('players.firstPlayerId');
  });

  it('rejects a non-integer lastPlayerId', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: {
          firstPlayerId: 1,
          lastPlayerId: 1.5,
          autoAssignByPlayerId: true,
        },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('players.lastPlayerId');
  });

  it('rejects firstPlayerId greater than lastPlayerId', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: {
          firstPlayerId: 10,
          lastPlayerId: 5,
          autoAssignByPlayerId: true,
        },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('players.firstPlayerId');
  });

  it('rejects lastPlayerId set without firstPlayerId', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: false },
        players: { lastPlayerId: 5, autoAssignByPlayerId: false },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('players.lastPlayerId');
  });

  it('parses playerIdOverrides when present, leaving it undefined when absent', async () => {
    const eras = [
      {
        identity: { name: 'Living rulebook' },
        dates: { autoAssignByDate: true },
        players: {
          firstPlayerId: 1,
          lastPlayerId: 5000,
          autoAssignByPlayerId: true,
          playerIdOverrides: [4907, 4909],
        },
      },
      {
        identity: { name: 'BB2020' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 5001, autoAssignByPlayerId: true },
      },
    ];
    const service = await makeService(eras);
    const result = service.getEras();
    expect(result[0]?.players.playerIdOverrides).toEqual([4907, 4909]);
    expect(defined(result[1]).players.playerIdOverrides).toBeUndefined();
  });

  it('rejects playerIdOverrides containing a non-positive-integer', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: {
          firstPlayerId: 1,
          autoAssignByPlayerId: true,
          playerIdOverrides: [4907, 0],
        },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('players.playerIdOverrides');
  });

  it('rejects the same pid overridden into more than one era', async () => {
    const eras = [
      {
        identity: { name: 'Living rulebook' },
        dates: { autoAssignByDate: true },
        players: {
          firstPlayerId: 1,
          lastPlayerId: 5000,
          autoAssignByPlayerId: true,
          playerIdOverrides: [4907],
        },
      },
      {
        identity: { name: 'BB2020' },
        dates: { autoAssignByDate: true },
        players: {
          firstPlayerId: 5001,
          autoAssignByPlayerId: true,
          playerIdOverrides: [4907],
        },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow(/4907/v);
  });

  it('parses competitions.overrides when present, leaving the group undefined when absent', async () => {
    const eras = [
      {
        identity: { name: 'Living rulebook' },
        dates: { autoAssignByDate: true },
        players: {
          firstPlayerId: 1,
          lastPlayerId: 5000,
          autoAssignByPlayerId: true,
        },
        competitions: {
          overrides: [
            {
              bblId: '74',
              type: 'season',
              startDate: '2023-07-01',
              endDate: '2023-12-31',
            },
            { bblId: '30', type: 'cup' },
            { bblId: '33', type: 'cup', startDate: '2016-11-19' },
          ],
        },
      },
      {
        identity: { name: 'BB2020' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 5001, autoAssignByPlayerId: true },
      },
    ];
    const service = await makeService(eras);
    const result = service.getEras();
    expect(result[0]?.competitions?.overrides).toEqual([
      {
        bblId: '74',
        type: 'season',
        startDate: '2023-07-01',
        endDate: '2023-12-31',
      },
      { bblId: '30', type: 'cup' },
      { bblId: '33', type: 'cup', startDate: '2016-11-19' },
    ]);
    expect(defined(result[1]).competitions).toBeUndefined();
  });

  it('rejects competitions.overrides that is not an array', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        competitions: { overrides: { bblId: '74', type: 'season' } },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('competitions.overrides');
  });

  it('rejects an override entry that is not an object', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        competitions: { overrides: ['74'] },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('competitions.overrides[0]');
  });

  it('rejects an override with a missing or empty bblId', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        competitions: { overrides: [{ bblId: '', type: 'season' }] },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('competitions.overrides[0].bblId');
  });

  it('rejects an override with an invalid type', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        competitions: { overrides: [{ bblId: '74', type: 'exhibition' }] },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('competitions.overrides[0].type');
  });

  it('rejects an override startDate that is not a real ISO date', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        competitions: {
          overrides: [{ bblId: '74', type: 'season', startDate: '2023-02-30' }],
        },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow(
      'competitions.overrides[0].startDate',
    );
  });

  it('rejects an override endDate that is not an ISO date', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        competitions: {
          overrides: [
            {
              bblId: '74',
              type: 'season',
              startDate: '2023-07-01',
              endDate: 'December 2023',
            },
          ],
        },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow(
      'competitions.overrides[0].endDate',
    );
  });

  it('rejects an override endDate given without a startDate', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        competitions: {
          overrides: [{ bblId: '74', type: 'season', endDate: '2023-12-31' }],
        },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow(
      'competitions.overrides[0].endDate requires startDate',
    );
  });

  it('rejects an override endDate before startDate', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        competitions: {
          overrides: [
            {
              bblId: '74',
              type: 'season',
              startDate: '2023-12-31',
              endDate: '2023-07-01',
            },
          ],
        },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow(
      'competitions.overrides[0].endDate must not be before startDate',
    );
  });

  it("rejects the same competition id appearing twice within one era's overrides", async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        competitions: {
          overrides: [
            { bblId: '30', type: 'cup' },
            { bblId: '30', type: 'season' },
          ],
        },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow(
      'leagues[0].eras[0].competitions.overrides: competition id 30 appears more than once.',
    );
  });

  it('rejects the same competition id across overrides in different eras', async () => {
    const eras = [
      {
        identity: { name: 'Living rulebook' },
        dates: { autoAssignByDate: true },
        players: {
          firstPlayerId: 1,
          lastPlayerId: 5000,
          autoAssignByPlayerId: true,
        },
        competitions: { overrides: [{ bblId: '30', type: 'season' }] },
      },
      {
        identity: { name: 'BB2020' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 5001, autoAssignByPlayerId: true },
        competitions: { overrides: [{ bblId: '30', type: 'cup' }] },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow(/30/v);
  });

  it('parses teamCodeOverrides when present, leaving the group undefined when absent', async () => {
    const eras = [
      {
        identity: { name: 'Living rulebook' },
        dates: { autoAssignByDate: true },
        players: {
          firstPlayerId: 1,
          lastPlayerId: 5000,
          autoAssignByPlayerId: true,
        },
        teams: { teamCodeOverrides: ['rad', 'sl-'] },
      },
      {
        identity: { name: 'BB2020' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 5001, autoAssignByPlayerId: true },
      },
    ];
    const service = await makeService(eras);
    const result = service.getEras();
    expect(result[0]?.teams?.teamCodeOverrides).toEqual(['rad', 'sl-']);
    expect(defined(result[1]).teams).toBeUndefined();
  });

  it('rejects the same team code overridden into more than one era', async () => {
    const eras = [
      {
        identity: { name: 'Living rulebook' },
        dates: { autoAssignByDate: true },
        players: {
          firstPlayerId: 1,
          lastPlayerId: 5000,
          autoAssignByPlayerId: true,
        },
        teams: { teamCodeOverrides: ['rad'] },
      },
      {
        identity: { name: 'BB2020' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 5001, autoAssignByPlayerId: true },
        teams: { teamCodeOverrides: ['rad'] },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow(/rad/v);
  });

  it('parses matches.merges when present, leaving the group undefined when absent', async () => {
    const eras = [
      {
        identity: { name: 'Living rulebook' },
        dates: { autoAssignByDate: true },
        players: {
          firstPlayerId: 1,
          lastPlayerId: 5000,
          autoAssignByPlayerId: true,
        },
        matches: { merges: [['1061', '1062']] },
      },
      {
        identity: { name: 'BB2020' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 5001, autoAssignByPlayerId: true },
      },
    ];
    const service = await makeService(eras);
    const result = service.getEras();
    expect(result[0]?.matches?.merges).toEqual([['1061', '1062']]);
    expect(defined(result[1]).matches).toBeUndefined();
  });

  it('rejects a matches group whose merges is not an array', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        matches: { merges: 'nope' },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('matches.merges');
  });

  it('parses matches.categoryOverrides alongside merges', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        matches: {
          merges: [['1', '2']],
          categoryOverrides: [{ matchId: '1', category: 'cup_final' }],
        },
      },
    ];
    const service = await makeService(eras);
    expect(service.getEras()[0]?.matches?.categoryOverrides).toEqual([
      { matchId: '1', category: 'cup_final' },
    ]);
  });

  it('allows a matches group with only categoryOverrides', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        matches: {
          categoryOverrides: [{ matchId: '1', category: 'cup_final' }],
        },
      },
    ];
    const service = await makeService(eras);
    const result = service.getEras();
    const era = defined(result[0]);
    expect(era.matches?.merges).toBeUndefined();
    expect(era.matches?.categoryOverrides).toEqual([
      { matchId: '1', category: 'cup_final' },
    ]);
  });

  it('rejects a non-array categoryOverrides', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        matches: { categoryOverrides: 'nope' },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow(
      /matches\.categoryOverrides must be an array/v,
    );
  });

  it('parses matches.resultOverrides alongside merges', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        matches: {
          merges: [['1', '2']],
          resultOverrides: [{ matchId: '1', winnerTeamCode: 'sew' }],
        },
      },
    ];
    const service = await makeService(eras);
    expect(service.getEras()[0]?.matches?.resultOverrides).toEqual([
      { matchId: '1', winnerTeamCode: 'sew' },
    ]);
  });

  it('allows a matches group with only resultOverrides', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        matches: {
          resultOverrides: [{ matchId: '1', winnerTeamCode: 'draw' }],
        },
      },
    ];
    const service = await makeService(eras);
    const result = service.getEras();
    const era = defined(result[0]);
    expect(era.matches?.merges).toBeUndefined();
    expect(era.matches?.resultOverrides).toEqual([
      { matchId: '1', winnerTeamCode: 'draw' },
    ]);
  });

  it('rejects a non-array resultOverrides', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        matches: { resultOverrides: 'nope' },
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow(
      /matches\.resultOverrides must be an array/v,
    );
  });

  it('parses positions overrides when present, leaving it undefined when absent', async () => {
    const eras = [
      {
        identity: { name: 'Living rulebook' },
        dates: { autoAssignByDate: true },
        players: {
          firstPlayerId: 1,
          lastPlayerId: 5000,
          autoAssignByPlayerId: true,
        },
        positions: [{ positionId: '12', raceId: '3', available: false }],
      },
      {
        identity: { name: 'BB2020' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 5001, autoAssignByPlayerId: true },
      },
    ];
    const service = await makeService(eras);
    const result = service.getEras();
    expect(result[0]?.positions).toEqual([
      { positionId: '12', raceId: '3', available: false },
    ]);
    expect(defined(result[1]).positions).toBeUndefined();
  });

  it('rejects a non-array positions', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        positions: 'nope',
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('positions');
  });

  it('rejects a positions entry with a non-string positionId', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        positions: [{ positionId: 12, raceId: '3', available: false }],
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('positions[0].positionId');
  });

  it('rejects a positions entry with a non-string raceId', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        positions: [{ positionId: '12', raceId: 3, available: false }],
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('positions[0].raceId');
  });

  it('rejects a positions entry with a non-boolean available', async () => {
    const eras = [
      {
        identity: { name: 'LRB' },
        dates: { autoAssignByDate: true },
        players: { firstPlayerId: 1, autoAssignByPlayerId: true },
        positions: [{ positionId: '12', raceId: '3', available: 'no' }],
      },
    ];
    const service = await makeService(eras);
    expect(() => service.getEras()).toThrow('positions[0].available');
  });
});
