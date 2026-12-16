import { describe, expect, it } from 'vitest';

import {
  BATCH_002,
  BATCH_021,
  listBatches,
  readBatch,
  readFile,
  readRawBatch,
} from './curated-data.test-helpers';
import type { ExternalRef } from './manual-data-file.schema';

/** A displayed coach name: a first name, then one or more last-name initials. */
const FIRST_NAME_AND_INITIALS = /^\p{Lu}\p{Ll}+(?: \p{Lu})+$/u;

const TP_COACH_ID = 'e4cc5c9f-5728-4ccd-6e75-08da16d8d912';

const bbl = (id: string): ExternalRef[] => [
  { system: 'tloeg.bbleague.se', id },
];

const key = (ref: ExternalRef) => `${ref.system}|${ref.id}`;

describe('curated batch 021 coach names', () => {
  const batch = () => readBatch(BATCH_021);

  it('holds only coaches and the systems they reference', () => {
    expect(Object.keys(readRawBatch(BATCH_021)).sort()).toEqual([
      'coaches',
      'externalSystems',
    ]);
  });

  it('declares each external system as batch 002 does', () => {
    const cleanup = readFile(BATCH_002, 'coaches.json5').externalSystems;
    const declared = batch().externalSystems;

    expect(declared.map((system) => system.name).sort()).toEqual([
      'NAF',
      'tloeg.bbleague.se',
      'tourplay.net',
    ]);
    for (const system of declared) {
      expect(cleanup).toContainEqual(system);
    }
  });

  it('renames the seven bare-first-name BBL coaches and the TP coach', () => {
    expect(batch().coaches).toEqual([
      { name: 'Emil P', externalIds: bbl('Emil') },
      { name: 'Erik O', externalIds: bbl('Erik') },
      { name: 'Fredrik A', externalIds: bbl('Fredrik') },
      { name: 'Hannes H', externalIds: bbl('Hannes') },
      { name: 'Per N', externalIds: bbl('Per') },
      { name: 'Staffan T', externalIds: bbl('Staffan') },
      { name: 'Tommy L', externalIds: bbl('Tommy') },
      {
        name: 'Felix B',
        externalIds: [
          { system: 'tourplay.net', id: TP_COACH_ID },
          { system: 'NAF', id: '30460' },
        ],
      },
    ]);
  });

  it('names every coach by a first name and last-name initials only', () => {
    for (const coach of batch().coaches) {
      expect(coach.name).toMatch(FIRST_NAME_AND_INITIALS);
    }
  });

  it('carries no Name-system id, which would spell out a full name', () => {
    for (const coach of batch().coaches) {
      expect(coach.externalIds.map((ref) => ref.system)).not.toContain('Name');
    }
  });

  it('claims only coach ids no earlier batch curates', () => {
    const earlierIds = new Set(
      listBatches()
        .filter((name) => name < BATCH_021)
        .flatMap((name) => readBatch(name).coaches)
        .flatMap((coach) => coach.externalIds.map(key)),
    );

    for (const coach of batch().coaches) {
      for (const ref of coach.externalIds) {
        expect(earlierIds.has(key(ref)), `${coach.name} ${key(ref)}`).toBe(
          false,
        );
      }
    }
  });
});
