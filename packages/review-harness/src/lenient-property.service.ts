import { Injectable } from '@nestjs/common';

/**
 * Reads one field of an unvalidated raw value, leniently: `undefined` when the
 * value is not an object or lacks the key, never a throw.
 *
 * The review tools read raw source files this way on purpose instead of
 * validating them against a schema. Each caller checks the type of every
 * field it reads, so one malformed field degrades only what shows that field
 * and the rest of the panel still renders. A raw panel that throws, or that
 * drops a whole entry because one field is off, would hide the very data a
 * reviewer is there to compare.
 *
 * Purely mechanical: it knows no source's field names or meaning, so sharing
 * it cannot make a review tool agree with the importer it checks.
 */
@Injectable()
export class LenientPropertyService {
  property(value: unknown, key: string): unknown {
    return typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)[key]
      : undefined;
  }
}
