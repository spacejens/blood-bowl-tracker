import type { EntityComponentEntry } from '../../entity-components.service';

/**
 * One block of the coach deepdive description, as a section service builds
 * it: the block's lines, heading included, and the drill-down entries it
 * offers. Both are empty when the block has nothing to show, so the deepdive
 * omits it. A section service returns a plain string instead when one of its
 * database calls timed out; the deepdive replies with that string alone.
 */
export interface CoachDeepdiveSection {
  lines: string[];
  entries: EntityComponentEntry[];
}
