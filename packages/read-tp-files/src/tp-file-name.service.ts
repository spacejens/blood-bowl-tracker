import { Injectable } from '@nestjs/common';

export type TpFileKind =
  | { kind: 'match'; matchId: string }
  | { kind: 'rosters'; rosterId: string }
  | { kind: 'tournament'; slug: string; subpage: string | undefined }
  | { kind: 'awards'; slug: string }
  | { kind: 'inscriptions'; slug: string }
  | { kind: 'rosters-masters'; ruleSetId: string }
  | { kind: 'other' };

/**
 * A TP roster or match id in a file name: a positive integer or a lower-case
 * UUID.
 */
const ENTITY_ID =
  '[1-9]\\d*|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const MATCH = new RegExp(`^match_(${ENTITY_ID})\\.json$`, 'v');
const ROSTERS = new RegExp(`^rosters_(${ENTITY_ID})\\.json$`, 'v');
const ROSTERS_MASTERS = /^rosters_masters\?ruleSet=(\d+)\.json$/v;
/** TP slugs use hyphens, never underscores, so the first `_` after the slug starts a subpage. */
const TOURNAMENT = /^tournament_([^_]+)(?:_(.+))?\.json$/v;
const AWARDS = /^awards_([^_]+)_awards\.json$/v;
/**
 * `inscriptions_<slug>_inscriptions.json`, or the per-category, paged
 * `inscriptions_<slug>_category_<id>_inscriptions?<query>.json`.
 */
const INSCRIPTIONS =
  /^inscriptions_([^_]+)(?:_category_\d+)?_inscriptions(?:\?[^\/]*)?\.json$/v;

/**
 * What kind of TP file a download-tp filename is, with the ids or slug its
 * name carries. Mechanical: it reads names only, never contents.
 */
@Injectable()
export class TpFileNameService {
  classify(filename: string): TpFileKind {
    const matchId = MATCH.exec(filename)?.[1];
    if (matchId !== undefined) {
      return { kind: 'match', matchId };
    }
    const rosterId = ROSTERS.exec(filename)?.[1];
    if (rosterId !== undefined) {
      return { kind: 'rosters', rosterId };
    }
    const ruleSetId = ROSTERS_MASTERS.exec(filename)?.[1];
    if (ruleSetId !== undefined) {
      return { kind: 'rosters-masters', ruleSetId };
    }
    const [, tournamentSlug, subpage] = TOURNAMENT.exec(filename) ?? [];
    if (tournamentSlug !== undefined) {
      return { kind: 'tournament', slug: tournamentSlug, subpage };
    }
    const awardsSlug = AWARDS.exec(filename)?.[1];
    if (awardsSlug !== undefined) {
      return { kind: 'awards', slug: awardsSlug };
    }
    const inscriptionsSlug = INSCRIPTIONS.exec(filename)?.[1];
    if (inscriptionsSlug !== undefined) {
      return { kind: 'inscriptions', slug: inscriptionsSlug };
    }
    return { kind: 'other' };
  }
}
