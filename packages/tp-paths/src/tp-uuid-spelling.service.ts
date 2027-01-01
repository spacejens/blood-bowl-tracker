import { Injectable } from '@nestjs/common';

const HYPHENLESS_UUID =
  /^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/v;

/**
 * TP writes the UUID in some page URLs without hyphens. This gives such an
 * id the hyphenated spelling it is stored and requested under. Pure and
 * dependency-free.
 */
@Injectable()
export class TpUuidSpellingService {
  /**
   * 32 bare lower-case hex digits hyphenated 8-4-4-4-12; any other id as
   * given.
   */
  hyphenate(id: string): string {
    const groups = HYPHENLESS_UUID.exec(id);
    return groups ? groups.slice(1).join('-') : id;
  }
}
