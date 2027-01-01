import { Injectable } from '@nestjs/common';

import { TP_ENTITY_ID, TP_UUID } from './tp-entity-id';
import type { TpBaseUrls, TpRequest } from './tp-request';
import { TP_TOURNAMENT_SLUG } from './tp-tournament-slug';
import { TpUuidSpellingService } from './tp-uuid-spelling.service';

/** A match page path: `<slug>/match/<TP match id>`, nothing else. */
const MATCH_FRONTEND_PATH = new RegExp(
  `^([^\\/]+)\\/match\\/(${TP_ENTITY_ID})$`,
  'v',
);

/** A match id in TP's newer shape: a UUID, nothing else. */
const UUID_MATCH_ID = new RegExp(`^(?:${TP_UUID})$`, 'v');

/**
 * TP's request for one match, exactly as TP's own frontend sends it from a
 * match page: a `TpRequest` holding the API path, the full API URL and the
 * full match page URL under its tournament (sent as the fetch's referer),
 * plus the reverse matcher for match page paths. Shared by
 * tools/download-tp's bulk download and packages/import-tp-server's live match
 * import.
 */
@Injectable()
export class TpMatchPathsService {
  constructor(private readonly uuidSpelling: TpUuidSpellingService) {}

  private apiPath(matchId: number | string): string {
    return `match/${matchId}`;
  }

  frontendPath(slug: string, matchId: number | string): string {
    return `${slug}/match/${matchId}`;
  }

  /**
   * The full URL of a match's page under `frontendBaseUrl`, only for a UUID
   * match id under a tournament slug. Whether TP opens a match page by a
   * numeric id is not known, so such a match gets no URL, and neither does
   * one whose tournament is given by anything but its slug.
   */
  pageUrl(
    frontendBaseUrl: string,
    slug: string,
    matchId: string,
  ): string | undefined {
    return TP_TOURNAMENT_SLUG.test(slug) && UUID_MATCH_ID.test(matchId)
      ? frontendBaseUrl + this.frontendPath(slug, matchId)
      : undefined;
  }

  /** A match's API request, sent from its page under its tournament. */
  request(
    baseUrls: TpBaseUrls,
    slug: string,
    matchId: number | string,
  ): TpRequest {
    const path = this.apiPath(matchId);
    return {
      path,
      url: baseUrls.getBackendBaseUrl() + path,
      referer: baseUrls.getFrontendBaseUrl() + this.frontendPath(slug, matchId),
    };
  }

  /**
   * The reverse of `frontendPath`: the tournament slug and match id a match
   * page path shows, or undefined when the path is not a match page
   * (including an id that is neither a positive integer nor a lower-case
   * UUID). A UUID written without hyphens is returned hyphenated. Never
   * throws.
   */
  matchFrontendPath(
    path: string,
  ): { tournamentSlug: string; matchId: string } | undefined {
    const [, tournamentSlug, matchId] = MATCH_FRONTEND_PATH.exec(path) ?? [];
    return tournamentSlug === undefined || matchId === undefined
      ? undefined
      : { tournamentSlug, matchId: this.uuidSpelling.hyphenate(matchId) };
  }
}
