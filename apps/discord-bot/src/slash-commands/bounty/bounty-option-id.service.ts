import { Injectable } from '@nestjs/common';

/** The largest value of a 32-bit integer id column. */
const MAX_ID = 2_147_483_647;

/**
 * Reads the id an autocomplete choice sent back for a bounty command's
 * player, team or bounty option. Only a canonical positive integer that fits
 * a 32-bit database id counts: a value typed rather than picked (a name,
 * `1e3`, `0x10`, padded or leading-zero digits, or a number too large) reads
 * as no id, which the commands answer as not found.
 */
@Injectable()
export class BountyOptionIdService {
  parse(value: string): number | undefined {
    if (!/^[1-9]\d*$/v.test(value)) {
      return undefined;
    }
    const id = Number(value);
    return id <= MAX_ID ? id : undefined;
  }
}
