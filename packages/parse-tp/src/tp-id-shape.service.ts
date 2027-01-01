import { Injectable } from '@nestjs/common';

const NUMERIC = /^[1-9]\d*$/v;
const HYPHENLESS_UUID =
  /^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/v;
/** A team image's file name starts with its old numeric roster id. */
const IMAGE_FILE_LEGACY_ID = /^([1-9]\d*)[\-_]/v;
/** A file name that starts with a UUID, whose first group may be all digits. */
const UUID_PREFIX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/iv;

/** A team as one roster copy or match side names it. */
export interface TpTeamIds {
  id: string;
  /** The team's old numeric id, as this copy's image file name gives it. */
  legacyId?: string;
}

/**
 * The one string spelling of a TP roster or match id, and what an id's
 * shape says. Older TP data uses positive integers, newer data UUIDs; one
 * download may mix both, so the shape is read per id, never per file set.
 * Pure and dependency-free.
 */
@Injectable()
export class TpIdShapeService {
  /**
   * A number becomes its decimal string; a string is lower-cased, so a
   * numeric string keeps its spelling, however long.
   */
  normalize(raw: number | string): string {
    return typeof raw === 'number' ? String(raw) : raw.toLowerCase();
  }

  /**
   * A match event's roster id (`rosterId`, `turnRosterId`): as `normalize`,
   * and 32 bare hex digits, how match events give a UUID, are hyphenated
   * 8-4-4-4-12. Events give an old numeric id as a number, never a string,
   * so a string of 32 digits is a UUID here. Also fits the id in a roster
   * page link, which TP writes with or without hyphens.
   */
  normalizeEventRosterId(raw: number | string): string {
    const id = this.normalize(raw);
    const parts = HYPHENLESS_UUID.exec(id);
    return parts ? parts.slice(1).join('-') : id;
  }

  /** Whether an id is an old-format positive integer id. */
  isLegacyNumeric(id: string): boolean {
    return NUMERIC.test(id);
  }

  /**
   * Each UUID's old numeric id, from every roster copy and match side given
   * that names one, so all copies of a team agree on its key even when only
   * some of them name the old id. When copies claim different old ids for
   * one UUID, the numerically lowest wins, whatever the order given; the
   * others stay keys of their own numeric-id teams.
   */
  legacyIdsByUuid(teams: Iterable<TpTeamIds>): Map<string, string> {
    const byUuid = new Map<string, string>();
    for (const { id, legacyId } of teams) {
      if (legacyId === undefined || this.isLegacyNumeric(id)) {
        continue;
      }
      const known = byUuid.get(id);
      if (known === undefined || Number(legacyId) < Number(known)) {
        byUuid.set(id, legacyId);
      }
    }
    return byUuid;
  }

  /**
   * The one id a team is known by across both formats, so copies of it read
   * under its numeric id and under its UUID group together: a numeric id
   * itself, else the UUID's old numeric id from `legacyIdsByUuid` (built from
   * every copy and match side at hand), else the UUID.
   */
  teamKey(id: string, legacyIdsByUuid: ReadonlyMap<string, string>): string {
    return this.isLegacyNumeric(id) ? id : (legacyIdsByUuid.get(id) ?? id);
  }

  /**
   * The team's old numeric roster id, read from its image's file name
   * (`220540_x3_....avif`, `167599-....png`); undefined when the name does
   * not start with one, or starts with a UUID instead.
   */
  legacyIdFromImageFile(
    imageFile: string | null | undefined,
  ): string | undefined {
    if (!imageFile || UUID_PREFIX.test(imageFile)) {
      return undefined;
    }
    return IMAGE_FILE_LEGACY_ID.exec(imageFile)?.[1];
  }
}
