import { describe, expect, it } from 'vitest';

import {
  ImportTpRosterSchema,
  TpImportedPlayerSchema,
  TpRosterImportResultSchema,
} from './tp-roster';

const embedded = {
  id: 5001,
  name: 'Grim',
  number: 1,
  lineUpMasterId: 77,
  rosterId: '163386',
  fallbackPositionName: 'Lineman',
  isBigGuy: false,
  totalStarPlayerPoints: 12,
};

describe('ImportTpRosterSchema', () => {
  const base = { roster: {}, era: 'Season 1', externalSystemName: 'TP' };

  it('keeps a canonical numeric legacyTpId and leaves it absent by default', () => {
    expect(
      ImportTpRosterSchema.parse({ ...base, legacyTpId: '220540' }).legacyTpId,
    ).toBe('220540');
    expect(ImportTpRosterSchema.parse(base).legacyTpId).toBeUndefined();
  });

  it.each([
    ['a UUID', '0f8e4a52-6d3b-4c1e-9a7f-2b5c8d9e1f30'],
    ['a leading zero', '0220540'],
    ['an empty string', ''],
  ])('rejects a legacyTpId that is %s', (_label, legacyTpId) => {
    expect(
      ImportTpRosterSchema.safeParse({ ...base, legacyTpId }).success,
    ).toBe(false);
  });

  it('keeps the eraAliasTpIds and leaves them absent by default', () => {
    const eraAliasTpIds = ['0f8e4a52-6d3b-4c1e-9a7f-2b5c8d9e1f30'];
    expect(
      ImportTpRosterSchema.parse({ ...base, eraAliasTpIds }).eraAliasTpIds,
    ).toEqual(eraAliasTpIds);
    expect(ImportTpRosterSchema.parse(base).eraAliasTpIds).toBeUndefined();
  });

  it('rejects an empty eraAliasTpIds entry', () => {
    expect(
      ImportTpRosterSchema.safeParse({ ...base, eraAliasTpIds: [''] }).success,
    ).toBe(false);
  });

  it('keeps the aliasTpIds and leaves them absent by default', () => {
    const aliasTpIds = ['220540', '0f8e4a52-6d3b-4c1e-9a7f-2b5c8d9e1f30'];
    expect(
      ImportTpRosterSchema.parse({ ...base, aliasTpIds }).aliasTpIds,
    ).toEqual(aliasTpIds);
    expect(ImportTpRosterSchema.parse(base).aliasTpIds).toBeUndefined();
  });

  it('rejects an empty alias TP id', () => {
    expect(
      ImportTpRosterSchema.safeParse({ ...base, aliasTpIds: [''] }).success,
    ).toBe(false);
  });

  it('keeps the defer flag and reports each player total', () => {
    expect(
      ImportTpRosterSchema.parse({
        roster: {},
        era: 'Season 1',
        externalSystemName: 'TP',
        deferSppTotal: true,
      }).deferSppTotal,
    ).toBe(true);
    expect(
      TpImportedPlayerSchema.parse({
        lineUpId: 1,
        playerId: 2,
        created: true,
        reportedSppTotal: 14,
      }).reportedSppTotal,
    ).toBe(14);
  });

  it('accepts raw roster JSON and defaults matchEmbeddedPlayers to none', () => {
    const parsed = ImportTpRosterSchema.parse({
      roster: { id: '163386', anything: ['raw'] },
      era: 'Fourth era',
      externalSystemName: 'TP',
    });
    expect(parsed.matchEmbeddedPlayers).toEqual([]);
    expect(parsed.roster).toEqual({ id: '163386', anything: ['raw'] });
  });

  it("passes the roster's gained skill row ids through untouched", () => {
    const roster = {
      id: 163386,
      lineUps: [
        {
          id: 5001,
          skills: [
            { id: 1358380, skillMasterId: 103, isRandom: true },
            { id: 815435, skillMasterId: 126, isRandom: false },
          ],
        },
      ],
    };
    const parsed = ImportTpRosterSchema.parse({
      roster,
      era: 'Fourth era',
      externalSystemName: 'TP',
    });
    expect(parsed.roster).toStrictEqual(roster);
  });

  it('keeps only the fields a match-embedded player carries', () => {
    const parsed = ImportTpRosterSchema.parse({
      roster: {},
      era: 'Fourth era',
      externalSystemName: 'TP',
      matchEmbeddedPlayers: [{ ...embedded, skills: 'dropped' }],
    });
    expect(parsed.matchEmbeddedPlayers).toEqual([embedded]);
  });

  it("keeps a match-embedded player's snapshot skill ids", () => {
    const parsed = ImportTpRosterSchema.parse({
      roster: {},
      era: 'Third era',
      externalSystemName: 'TP',
      matchEmbeddedPlayers: [{ ...embedded, skillMasterIds: [103, 151, 156] }],
    });
    expect(parsed.matchEmbeddedPlayers[0].skillMasterIds).toEqual([
      103, 151, 156,
    ]);
  });

  it("keeps a match-embedded player's state and isActive", () => {
    const parsed = ImportTpRosterSchema.parse({
      roster: {},
      era: 'Fourth era',
      externalSystemName: 'TP',
      matchEmbeddedPlayers: [{ ...embedded, state: 8209, isActive: false }],
    });
    expect(parsed.matchEmbeddedPlayers).toEqual([
      { ...embedded, state: 8209, isActive: false },
    ]);
  });

  it("keeps a match-embedded player's unspent starPlayerPoints", () => {
    const parsed = ImportTpRosterSchema.parse({
      roster: {},
      era: 'Fourth era',
      externalSystemName: 'TP',
      matchEmbeddedPlayers: [{ ...embedded, starPlayerPoints: 4 }],
    });
    expect(parsed.matchEmbeddedPlayers[0].starPlayerPoints).toBe(4);
  });

  it('accepts a match-embedded player without starPlayerPoints', () => {
    const parsed = ImportTpRosterSchema.parse({
      roster: {},
      era: 'Fourth era',
      externalSystemName: 'TP',
      matchEmbeddedPlayers: [embedded],
    });
    expect(parsed.matchEmbeddedPlayers[0].starPlayerPoints).toBeUndefined();
  });

  it('accepts a match-embedded player without state or isActive', () => {
    const parsed = ImportTpRosterSchema.parse({
      roster: {},
      era: 'Fourth era',
      externalSystemName: 'TP',
      matchEmbeddedPlayers: [embedded],
    });
    expect(parsed.matchEmbeddedPlayers[0].state).toBeUndefined();
    expect(parsed.matchEmbeddedPlayers[0].isActive).toBeUndefined();
  });

  it.each([-1, 1.5])('rejects a match-embedded state of %s', (state) => {
    expect(
      ImportTpRosterSchema.safeParse({
        roster: {},
        era: 'Fourth era',
        externalSystemName: 'TP',
        matchEmbeddedPlayers: [{ ...embedded, state }],
      }).success,
    ).toBe(false);
  });

  it('rejects an empty era or external system name', () => {
    expect(
      ImportTpRosterSchema.safeParse({
        roster: {},
        era: '',
        externalSystemName: 'TP',
      }).success,
    ).toBe(false);
    expect(
      ImportTpRosterSchema.safeParse({
        roster: {},
        era: 'Fourth era',
        externalSystemName: '',
      }).success,
    ).toBe(false);
  });
});

describe('TpRosterImportResultSchema', () => {
  it('accepts a full outcome', () => {
    const empty = { success: true, imported: 0, errors: [] };
    expect(
      TpRosterImportResultSchema.safeParse({
        team: { ...empty, imported: 1 },
        players: empty,
        teamEras: [{ id: 31, eraId: 40 }],
        importedPlayers: [
          {
            lineUpId: 5001,
            playerId: 700,
            created: true,
            reportedSppTotal: 12,
          },
        ],
      }).success,
    ).toBe(true);
  });

  it('keeps every part of the outcome and requires each of them', () => {
    const empty = { success: true, imported: 0, errors: [] };
    const full = {
      team: { ...empty, imported: 1 },
      players: empty,
      teamEras: [{ id: 31, eraId: 40 }],
      importedPlayers: [
        { lineUpId: 5001, playerId: 700, created: true, reportedSppTotal: 12 },
      ],
    };
    expect(TpRosterImportResultSchema.parse(full)).toEqual(full);
    for (const key of Object.keys(full)) {
      const partial: Record<string, unknown> = { ...full };
      delete partial[key];
      expect(TpRosterImportResultSchema.safeParse(partial).success).toBe(false);
    }
  });

  it('drops a mercenaryPositionUsages field, which is not part of the result', () => {
    const empty = { success: true, imported: 0, errors: [] };
    const parsed = TpRosterImportResultSchema.parse({
      team: empty,
      players: empty,
      teamEras: [],
      importedPlayers: [],
      mercenaryPositionUsages: [],
    });
    expect(parsed).not.toHaveProperty('mercenaryPositionUsages');
  });

  it('TpImportedPlayerSchema carries an optional unspent snapshot', () => {
    const base = {
      lineUpId: 5001,
      playerId: 700,
      created: true,
      reportedSppTotal: 20,
    };
    expect(TpImportedPlayerSchema.parse(base)).toEqual(base);
    expect(
      TpImportedPlayerSchema.parse({
        ...base,
        unspentSppSnapshot: { unspentSpp: 4, snapshotSppTotal: 12 },
      }).unspentSppSnapshot,
    ).toEqual({ unspentSpp: 4, snapshotSppTotal: 12 });
  });
});
