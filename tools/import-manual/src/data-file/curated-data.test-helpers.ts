import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import JSON5 from 'json5';

import type { ManualDataFile } from './manual-data-file.schema';
import { ManualDataFileSchema } from './manual-data-file.schema';

const DATA_ROOT = join(__dirname, '../../data');

/** Batch 001: the curated data the first import starts from, applied before the BBL and TP importers. */
export const BATCH_001 = 'batches/001-initial-seed';
/** Batch 002: the curated data applied once the BBL and TP importers have run. */
export const BATCH_002 = 'batches/002-initial-cleanup';

/** Batch 003: every curated name restated once, for a long-lived database. */
export const BATCH_003 = 'batches/003-reset-curated-names';

/** Batch 004: the SPP cost of each advancement for every rules set, and positions' skill categories TP does not supply. */
export const BATCH_004 = 'batches/004-advancement-costs';

/** Batch 005: the advancement order of TP players, read from the TP notification feed. */
export const BATCH_005 = 'batches/005-tp-advancement-orders';

/** Batch 006: the BB2016 starting skills of Skaven: Gutter Runner, from the physical rulebook. */
export const BATCH_006 = 'batches/006-bb2016-gutter-runner-skills';

/** Batch 007: the data of incomplete TP players too low on SPP to have advanced, generated from production. */
export const BATCH_007 = 'batches/007-tp-low-spp-player-fills';

/** Batch 008: the data of incomplete TP players proven from the TP feed or their lasting injuries, generated from production. */
export const BATCH_008 = 'batches/008-tp-feed-player-fills';

/** Batch 009: the data of incomplete TP players proven from the TP feed with lasting injuries, and the lasting reductions of players filled before fills recorded them, generated from production. */
export const BATCH_009 = 'batches/009-tp-feed-injured-player-fills';

/** Batch 010: the data of incomplete TP journeymen who cannot have advanced, generated from production. */
export const BATCH_010 = 'batches/010-tp-journeyman-fills';

/** Batch 011: the data of incomplete TP players the TP feed's reports were told apart for, generated from production. */
export const BATCH_011 = 'batches/011-tp-feed-disambiguated-fills';

/** Batch 012: which curated trophies grant a skill, and the data of incomplete TP players that makes provable, generated from a restored production backup. */
export const BATCH_012 = 'batches/012-trophy-skill-grants';

/** Batch 013: the data of incomplete TP players whose lasting injuries are proven to last, generated from production. */
export const BATCH_013 = 'batches/013-tp-lasting-injury-fills';

/** Batch 014: the data of incomplete TP players whose roster snapshots prove their advancements, generated from production. */
export const BATCH_014 = 'batches/014-tp-roster-snapshot-fills';

/** Batch 015: whether lasting injuries never heal under each rules set. */
export const BATCH_015 = 'batches/015-rules-set-lasting-injuries';

/** Batch 016: the data of incomplete TP players whose partial TP feed or roster snapshots the other complete, generated from production. */
export const BATCH_016 = 'batches/016-tp-feed-snapshot-fills';

/** Batch 017: the BB2025 Squig skills TP names only by numeric id, with their tourplay.net ids and categories. */
export const BATCH_017 = 'batches/017-bb2025-squig-skills';

/** Batch 018: the TP id (243) of Very Long Legs, which TP lists on the BB2025 Slann Catcher without a name. */
export const BATCH_018 = 'batches/018-bb2025-very-long-legs-tp-id';

/** Batch 019: the curated sort order of every trophy, restating each trophy batches 001 and 012 curate. */
export const BATCH_019 = 'batches/019-trophy-sort-order';

/** Batch 020: the data of incomplete TP players proven once their teams' competitions had ended, generated from a restored production backup. */
export const BATCH_020 = 'batches/020-tp-ended-competition-fills';

/** Every batch directory, as `batches/<name>`, in name order. */
export function listBatches(): string[] {
  return readdirSync(join(DATA_ROOT, 'batches'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `batches/${entry.name}`)
    .sort();
}

/** The `.json5` files of one batch directory, in filename order. */
function jsonFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json5'))
    .sort();
}

/**
 * Parses and validates every curated JSON5 file in one batch directory,
 * pooling the sections exactly as ManualDataReader does at runtime. These
 * tests guard the real curated data -- nothing else in the suite reads it --
 * so a typo in a group name or an invalid entry shape fails here rather than
 * halfway through a live import run.
 */
export function readBatch(batch: string): ManualDataFile {
  const dir = join(DATA_ROOT, batch);
  const pooled = ManualDataFileSchema.parse({});
  for (const name of jsonFiles(dir)) {
    const parsed = ManualDataFileSchema.parse(
      JSON5.parse(readFileSync(join(dir, name), 'utf8')),
    );
    for (const key of Object.keys(pooled) as (keyof ManualDataFile)[]) {
      (pooled[key] as unknown[]).push(...(parsed[key] as unknown[]));
    }
  }
  return pooled;
}

/**
 * Parses and validates a single curated JSON5 file in isolation, without
 * pooling it against its sibling files in the same batch directory. Use this
 * instead of `readBatch` when a test must assert something about exactly one
 * file's own declarations -- `readBatch` pools `externalSystems` (and every
 * other section) across every file in the directory, so an assertion against
 * `readBatch(...).externalSystems` can pass even when the file under test
 * declares nothing at all, as long as some sibling file does.
 */
export function readFile(batch: string, name: string): ManualDataFile {
  return ManualDataFileSchema.parse(
    JSON5.parse(readFileSync(join(DATA_ROOT, batch, name), 'utf8')),
  );
}

/**
 * One batch's files exactly as JSON5 parses them -- no validation, no schema
 * defaults -- pooled by section in filename order. For asserting what a file
 * actually spells out, which `readBatch`'s defaulted result cannot show.
 */
export function readRawBatch(
  batch: string,
): Record<string, Record<string, unknown>[]> {
  const dir = join(DATA_ROOT, batch);
  const pooled: Record<string, Record<string, unknown>[]> = {};
  for (const name of jsonFiles(dir)) {
    const parsed = JSON5.parse<Record<string, Record<string, unknown>[]>>(
      readFileSync(join(dir, name), 'utf8'),
    );
    for (const [section, entries] of Object.entries(parsed)) {
      (pooled[section] ??= []).push(...entries);
    }
  }
  return pooled;
}

/**
 * Every external-system name one raw batch spells out: each
 * `externalSystems` entry's `name`, and the `system` of every
 * `{ system, id }` pair at any depth (external ids and cross-references
 * alike).
 */
export function externalSystemNamesIn(
  raw: Partial<Record<string, Record<string, unknown>[]>>,
): Set<string> {
  const names = new Set<string>();
  for (const entry of raw.externalSystems ?? []) {
    if (typeof entry.name === 'string') {
      names.add(entry.name);
    }
  }
  collectSystems(raw, names);
  return names;
}

function collectSystems(value: unknown, names: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectSystems(item, names);
    }
    return;
  }
  if (value === null || typeof value !== 'object') {
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (key === 'system' && typeof child === 'string') {
      names.add(child);
    } else {
      collectSystems(child, names);
    }
  }
}

/** Batch 021: coaches renamed to a first name plus last-name initial, where a source importer created them under a bare first name or a full name. */
export const BATCH_021 = 'batches/021-curate-coach-names';

/** Batch 022: the UUID TP roster id of each older TP team era that had only a numeric one, read from TP's competition Participants pages. */
export const BATCH_022 = 'batches/022-tp-team-era-uuids';

/**
 * Batch 023: the end dates of the First, Second and Third eras moved to the
 * day before the next era starts, so no day belongs to two eras.
 */
export const BATCH_023 = 'batches/023-era-end-dates';

/**
 * Batch 024: the end date of Minor Season 25 moved to the last day of its own
 * era, the Second era.
 */
export const BATCH_024 = 'batches/024-minor-season-25-end-date';

/** Batch 025: Season MVP marked as a trophy that accepts nominations. */
export const BATCH_025 = 'batches/025-season-mvp-nominations';

/** Batch 026: the six Major Season trophies whose leaders the bot nominates. */
export const BATCH_026 = 'batches/026-season-leader-nominations';

/** Batch 027: the data of incomplete TP players proven once injuries heal only after a season, generated from a restored production backup. */
export const BATCH_027 = 'batches/027-tp-season-healing-fills';
