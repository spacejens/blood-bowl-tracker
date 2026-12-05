import { Injectable } from '@nestjs/common';

const NUMERIC = /^\d+$/u;

/**
 * Orders TP roster or match ids: numeric (older) ids first, numerically,
 * then every other id (newer UUIDs) in code-unit order. Never NaN, so it is
 * a consistent comparator for `Array.prototype.sort`. Numeric order puts an
 * older id before a newer one; UUIDs carry no time, so their order is only
 * stable, not chronological.
 */
@Injectable()
export class TpIdOrderService {
  compare(a: string, b: string): number {
    const aNumeric = NUMERIC.test(a);
    const bNumeric = NUMERIC.test(b);
    if (aNumeric && bNumeric) {
      return Number(a) - Number(b) || this.codeUnits(a, b);
    }
    if (aNumeric !== bNumeric) {
      return aNumeric ? -1 : 1;
    }
    return this.codeUnits(a, b);
  }

  /** Code-unit order, independent of the runtime's locale. */
  private codeUnits(a: string, b: string): number {
    if (a < b) {
      return -1;
    }
    return a > b ? 1 : 0;
  }
}
