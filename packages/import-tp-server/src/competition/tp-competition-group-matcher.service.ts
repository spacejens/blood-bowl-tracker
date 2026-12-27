import { Injectable } from '@nestjs/common';

/**
 * The flags every curated `namePattern` is compiled with: case-insensitive,
 * and Unicode-aware so alternations such as `Säsong` behave. Not `v`, which
 * rejects the unescaped hyphen in `[\s-]` that curated and stored patterns
 * use. tools/import-manual validates curated patterns with these same flags.
 */
const NAME_PATTERN_FLAGS = 'iu';

/** A curated competition group that carries a name pattern. */
export interface NamePatternCandidate {
  id: number;
  name: string;
  namePattern: string;
}

/**
 * The outcome of matching a raw competition name: confident only when
 * exactly one group's pattern matched.
 */
export type CompetitionGroupMatch =
  | { kind: 'matched'; group: NamePatternCandidate }
  | { kind: 'unmatched' }
  | { kind: 'ambiguous'; groupNames: string[] };

/**
 * Matches a brand-new TP competition's raw source name against every curated
 * group's name pattern. Pure and dependency-free: the caller supplies the
 * candidates. Anchoring is each pattern's own job; the raw name is tested
 * as given.
 */
@Injectable()
export class TpCompetitionGroupMatcherService {
  match(
    rawName: string,
    candidates: readonly NamePatternCandidate[],
  ): CompetitionGroupMatch {
    const matched = candidates.filter((candidate) =>
      // eslint-disable-next-line require-unicode-regexp -- stored patterns are valid under u, not v
      new RegExp(candidate.namePattern, NAME_PATTERN_FLAGS).test(rawName),
    );
    const group = matched.at(0);
    if (group === undefined) {
      return { kind: 'unmatched' };
    }
    if (matched.length > 1) {
      return {
        kind: 'ambiguous',
        groupNames: matched.map((candidate) => candidate.name),
      };
    }
    return { kind: 'matched', group };
  }
}
