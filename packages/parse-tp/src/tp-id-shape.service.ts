import { Injectable } from '@nestjs/common';

const NUMERIC = /^[1-9]\d*$/u;
const HYPHENLESS_UUID =
  /^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/u;
/** A team image's file name starts with its old numeric roster id. */
const IMAGE_FILE_LEGACY_ID = /^([1-9]\d*)[-_]/u;

/**
 * The one string spelling of a TP roster or match id, and what an id's
 * shape says. Older TP data uses positive integers, newer data UUIDs; one
 * download may mix both, so the shape is read per id, never per file set.
 * Pure and dependency-free.
 */
@Injectable()
export class TpIdShapeService {
  /**
   * A number becomes its decimal string; a string is lower-cased, and 32
   * bare hex digits (how match events give a UUID) are hyphenated 8-4-4-4-12.
   */
  normalize(raw: number | string): string {
    if (typeof raw === 'number') {
      return String(raw);
    }
    const lower = raw.toLowerCase();
    const parts = HYPHENLESS_UUID.exec(lower);
    return parts ? parts.slice(1).join('-') : lower;
  }

  /** Whether an id is an old-format positive integer id. */
  isLegacyNumeric(id: string): boolean {
    return NUMERIC.test(id);
  }

  /**
   * The one id a team is known by across both formats, so copies of it read
   * under its numeric id and under its UUID group together: a numeric id
   * itself, else the team's old numeric id, else its UUID.
   */
  teamKey({ id, legacyId }: { id: string; legacyId?: string }): string {
    return this.isLegacyNumeric(id) ? id : (legacyId ?? id);
  }

  /**
   * The team's old numeric roster id, read from its image's file name
   * (`220540_x3_....avif`, `167599-....png`); undefined when the name does
   * not start with one.
   */
  legacyIdFromImageFile(
    imageFile: string | null | undefined,
  ): string | undefined {
    return imageFile ? IMAGE_FILE_LEGACY_ID.exec(imageFile)?.[1] : undefined;
  }
}
