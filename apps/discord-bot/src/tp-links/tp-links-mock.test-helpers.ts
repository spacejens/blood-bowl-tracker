import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { TpLinksService } from './tp-links.service';

/**
 * Test-only helper. Do not import from production code.
 *
 * A `TpLinksService` mock answering with canned links; by default none, so
 * specs about other parts of a message never see a "Show in TP" link.
 */
export function makeTpLinks(
  options: {
    teamEraLinks?: Map<number, string[]>;
    competitionLink?: string;
    matchLink?: string;
  } = {},
): MockProxy<TpLinksService> {
  const tpLinks = mock<TpLinksService>();
  tpLinks.teamEraLinks.mockResolvedValue(
    options.teamEraLinks ?? new Map<number, string[]>(),
  );
  tpLinks.competitionLink.mockResolvedValue(options.competitionLink);
  tpLinks.matchLink.mockResolvedValue(options.matchLink);
  return tpLinks;
}
