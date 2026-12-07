import { Injectable } from '@nestjs/common';

const NUMERIC = /^\d+$/u;

/**
 * Orders TP roster or match ids: numeric (older) ids first, by their exact
 * integer value (equal values, such as `0042` and `42`, by text), then every
 * other id (newer UUIDs) in code-unit order. Never NaN, so it is a
 * consistent comparator for `Array.prototype.sort`. Numeric order puts an
 * older id before a newer one; UUIDs carry no time, so their order is only
 * stable, not chronological.
 */
@Injectable()
export class TpIdOrderService {
  compare(a: string, b: string): number {
    const aNumeric = NUMERIC.test(a);
    const bNumeric = NUMERIC.test(b);
    if (aNumeric && bNumeric) {
      return this.integers(BigInt(a), BigInt(b)) || this.codeUnits(a, b);
    }
    if (aNumeric !== bNumeric) {
      return aNumeric ? -1 : 1;
    }
    return this.codeUnits(a, b);
  }

  /** Exact integer order, however many digits the ids have. */
  private integers(a: bigint, b: bigint): number {
    if (a < b) {
      return -1;
    }
    return a > b ? 1 : 0;
  }

  /** Code-unit order, independent of the runtime's locale. */
  private codeUnits(a: string, b: string): number {
    if (a < b) {
      return -1;
    }
    return a > b ? 1 : 0;
  }
}
