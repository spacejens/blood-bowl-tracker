import type { BblMatchEvents } from '../matches/match-events-page-parser';

/**
 * Test-only helper. Do not import from production code.
 *
 * A parsed match-events page for match `89` between `hme` and `awy`, with no
 * occurrences unless overridden.
 */
export function makeEvents(
  overrides: Partial<BblMatchEvents> = {},
): BblMatchEvents {
  return {
    bblId: '89',
    homeTeamId: 'hme',
    awayTeamId: 'awy',
    actions: [],
    consequences: [],
    ...overrides,
  };
}
