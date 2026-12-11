import { Injectable } from '@nestjs/common';

/**
 * Reads the id an autocomplete choice sent back for a bounty command's
 * player, team or bounty option. A value typed rather than picked is not a
 * positive integer and reads as no id, which the commands answer as not
 * found.
 */
@Injectable()
export class BountyOptionIdService {
  parse(value: string): number | undefined {
    const id = Number(value);
    return Number.isInteger(id) && id > 0 ? id : undefined;
  }
}
