import { Injectable } from '@nestjs/common';

import { TP_ENTITY_ID, TP_UUID } from './tp-entity-id';
import type { TpBaseUrls, TpRequest } from './tp-request';
import { TpUuidSpellingService } from './tp-uuid-spelling.service';

/** A roster page path: `roster/<TP roster id>`, nothing else. */
const ROSTER_FRONTEND_PATH = new RegExp(`^roster\\/(${TP_ENTITY_ID})$`, 'v');

/** A roster id TP's frontend opens a roster page by: a UUID, nothing else. */
const UUID_ROSTER_ID = new RegExp(`^(?:${TP_UUID})$`, 'v');

/**
 * TP's request for one team roster, exactly as TP's own frontend sends it
 * from a roster page: a `TpRequest` holding the API path, the full API URL
 * and the full roster page URL (sent as the fetch's referer), plus the
 * reverse matcher for roster page paths. The one place these paths live:
 * tools/download-tp's bulk download and packages/import-tp-server's live fetch
 * both build roster requests from it.
 */
@Injectable()
export class TpRosterPathsService {
  constructor(private readonly uuidSpelling: TpUuidSpellingService) {}

  private apiPath(rosterId: number | string): string {
    return `rosters/${rosterId}`;
  }

  frontendPath(rosterId: number | string): string {
    return `roster/${rosterId}`;
  }

  /**
   * The full URL of a roster's page under `frontendBaseUrl`, only for a UUID
   * roster id: TP's frontend does not open a roster page by a numeric id
   * (a UUID roster's legacy numeric id included), so any other id has no
   * page to link.
   */
  pageUrl(frontendBaseUrl: string, rosterId: string): string | undefined {
    return UUID_ROSTER_ID.test(rosterId)
      ? frontendBaseUrl + this.frontendPath(rosterId)
      : undefined;
  }

  /** A roster's API request, sent from its roster page. */
  request(baseUrls: TpBaseUrls, rosterId: number | string): TpRequest {
    const path = this.apiPath(rosterId);
    return {
      path,
      url: baseUrls.getBackendBaseUrl() + path,
      referer: baseUrls.getFrontendBaseUrl() + this.frontendPath(rosterId),
    };
  }

  /**
   * The reverse of `frontendPath`: the roster id a roster page path shows, or
   * undefined when the path is not a roster page (including an id that is
   * neither a positive integer nor a lower-case UUID). A UUID written without
   * hyphens is returned hyphenated. Never throws.
   */
  matchFrontendPath(path: string): string | undefined {
    const rosterId = ROSTER_FRONTEND_PATH.exec(path)?.[1];
    return rosterId === undefined
      ? undefined
      : this.uuidSpelling.hyphenate(rosterId);
  }
}
