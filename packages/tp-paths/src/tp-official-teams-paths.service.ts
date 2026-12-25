import { Injectable } from '@nestjs/common';

import type { TpBaseUrls, TpRequest } from './tp-request';

/**
 * TP's numeric `ruleSet` query value per rules set, by the rules set's
 * canonical name. TP's teams page selects a rules set with a tab whose label
 * is marketing copy ("Blood Bowl Official BB2025 · BB7"), and the only
 * request a tab makes is `rosters/masters?ruleSet=<id>`, so the id is what
 * identifies a rules set to TP. TP publishes both the official BB2025 list
 * and the unofficial "Secret Bowl" one under the same id, in one response;
 * each roster's `teamRosterType` tells them apart. A rules set TP has no id
 * for cannot be fetched, and adding one is a deliberate change here.
 */
const TP_RULES_SET_IDS: readonly { name: string; ruleSetId: number }[] = [
  { name: 'BB2020', ruleSetId: 20 },
  { name: 'DB2021', ruleSetId: 21 },
  { name: 'BB2025', ruleSetId: 25 },
];

/**
 * TP's requests for its official team list, exactly as TP's own teams page
 * sends them: one `TpRequest` per rules set, holding the API path, the full
 * API URL and the full teams page URL (sent as the fetch's referer), plus
 * the reverse matcher for the teams page path. The one place these paths and
 * the rules-set id map live: tools/download-tp's bulk download and
 * packages/import-tp-server's live fetch both build official-teams requests
 * from it.
 */
@Injectable()
export class TpOfficialTeamsPathsService {
  private apiPath(ruleSetId: number): string {
    return `rosters/masters?ruleSet=${ruleSetId}`;
  }

  frontendPath(): string {
    return 'teams';
  }

  /** One rules set's official team list request, sent from the teams page. */
  request(baseUrls: TpBaseUrls, ruleSetId: number): TpRequest {
    const path = this.apiPath(ruleSetId);
    return {
      path,
      url: baseUrls.getBackendBaseUrl() + path,
      referer: baseUrls.getFrontendBaseUrl() + this.frontendPath(),
    };
  }

  /** The reverse of `frontendPath`: whether a page path is the teams page. */
  matchFrontendPath(path: string): boolean {
    return path === this.frontendPath();
  }

  /** TP's `ruleSet` id for a rules set name, matched case-insensitively. */
  ruleSetIdFor(rulesSet: string): number | undefined {
    const wanted = rulesSet.toLowerCase();
    return TP_RULES_SET_IDS.find((entry) => entry.name.toLowerCase() === wanted)
      ?.ruleSetId;
  }

  /** Every rules set TP has an id for, by canonical name, oldest first. */
  knownRulesSets(): string[] {
    return TP_RULES_SET_IDS.map((entry) => entry.name);
  }
}
