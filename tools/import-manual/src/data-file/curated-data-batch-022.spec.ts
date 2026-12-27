import { defined } from '@blood-bowl-tracker/test-support';
import { describe, expect, it } from 'vitest';

import {
  BATCH_022,
  listBatches,
  readBatch,
  readRawBatch,
} from './curated-data.test-helpers';
import type { ExternalRef, ManualDataFile } from './manual-data-file.schema';

/** Team eras the Participants pages gave a verified UUID for. */
const COVERED_TEAM_ERAS = 61;

/** The one team era with two TP rosters in its era, and so two UUIDs. */
const TWO_UUID_TEAM = 'Drakenhof Biteclub';

const TP_ERAS = ['Second Dungeon Bowl era', 'Third era', 'Fourth era'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/v;

const key = (ref: ExternalRef) => `${ref.system}|${ref.id}`;

/** The external ids of the team era an entry's one era resolves to. */
const eraIds = (entry: Pick<ManualDataFile['teams'][number], 'eras'>) =>
  entry.eras.flatMap((era) => era.externalIds ?? []);

describe('curated batch 022 TP team-era UUIDs', () => {
  const teams = () => readBatch(BATCH_022).teams;

  it('holds only teams and the systems they reference', () => {
    expect(Object.keys(readRawBatch(BATCH_022)).sort()).toEqual([
      'externalSystems',
      'teams',
    ]);
  });

  it('declares each external system as an earlier batch does', () => {
    const earlier = listBatches()
      .filter((name) => name < BATCH_022)
      .flatMap((name) => readBatch(name).externalSystems);
    const declared = readBatch(BATCH_022).externalSystems;

    expect(declared.map((system) => system.name).sort()).toEqual([
      'Name',
      'tourplay.net',
    ]);
    for (const system of declared) {
      expect(earlier).toContainEqual(system);
    }
  });

  it('has one entry per covered team era', () => {
    expect(teams()).toHaveLength(COVERED_TEAM_ERAS);
  });

  it('spells out only name, one era with its ids and the matching ids', () => {
    for (const entry of defined(readRawBatch(BATCH_022).teams)) {
      expect(Object.keys(entry).sort()).toEqual([
        'eras',
        'externalIds',
        'name',
      ]);
    }
  });

  it('names exactly one TP era per entry', () => {
    for (const entry of teams()) {
      expect(entry.eras).toHaveLength(1);
      const era = defined(entry.eras[0]);
      expect(era.system).toBe('Name');
      expect(TP_ERAS).toContain(era.id);
    }
  });

  it('matches each team only by numeric tourplay.net roster ids', () => {
    for (const entry of teams()) {
      expect(entry.externalIds.length).toBeGreaterThan(0);
      for (const ref of entry.externalIds) {
        expect(ref.system, entry.name).toBe('tourplay.net');
        expect(ref.id, entry.name).toMatch(/^\d+$/v);
      }
    }
  });

  it('gives each entry hyphenated lower-case UUIDs as its team-era ids', () => {
    for (const entry of teams()) {
      expect(eraIds(entry).length, entry.name).toBeGreaterThan(0);
      for (const ref of eraIds(entry)) {
        expect(ref.system, entry.name).toBe('tourplay.net');
        expect(ref.id, entry.name).toMatch(UUID);
      }
    }
  });

  it('gives more than one UUID only to the one team era with two TP rosters', () => {
    const withSeveral = teams()
      .filter((entry) => eraIds(entry).length > 1)
      .map((entry) => entry.name);

    expect(withSeveral).toEqual([TWO_UUID_TEAM]);
  });

  it('uses each numeric id and each UUID once', () => {
    const numericIds = teams().flatMap((entry) => entry.externalIds.map(key));
    const uuids = teams().flatMap((entry) => eraIds(entry).map(key));

    expect(new Set(numericIds).size).toBe(numericIds.length);
    expect(new Set(uuids).size).toBe(uuids.length);
  });

  it('keeps the name the last earlier batch curates for the same team', () => {
    const curated = new Map<string, string>();
    for (const name of listBatches().filter((batch) => batch < BATCH_022)) {
      for (const team of readBatch(name).teams) {
        for (const ref of team.externalIds) {
          curated.set(key(ref), team.name);
        }
      }
    }

    for (const entry of teams()) {
      for (const ref of entry.externalIds) {
        const name = curated.get(key(ref));
        if (name !== undefined) {
          expect(entry.name, key(ref)).toBe(name);
        }
      }
    }
  });
});
