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
  const teamEraLinks = options.teamEraLinks ?? new Map<number, string[]>();
  tpLinks.teamEraLinks.mockResolvedValue(teamEraLinks);
  tpLinks.lookUpTeamEraLinks.mockResolvedValue({
    links: teamEraLinks,
    failed: false,
  });
  tpLinks.competitionLink.mockResolvedValue(options.competitionLink);
  tpLinks.matchLink.mockResolvedValue(options.matchLink);
  tpLinks.lookUpMatchLinks.mockResolvedValue({
    links: new Map(),
    failed: false,
  });
  return tpLinks;
}
