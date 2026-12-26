import type { Db, SQL } from '@blood-bowl-tracker/db';
import {
  and,
  competitions,
  DB,
  eq,
  inArray,
  isNotNull,
  isNull,
  isPlayed,
  matches,
  matchEvents,
  matchExternalIds,
  or,
  playedAtOf,
  sql,
} from '@blood-bowl-tracker/db';
import { ExternalSystemLookupService } from '@blood-bowl-tracker/review-harness';
import { Inject, Injectable } from '@nestjs/common';

import { MatchExternalIdsAggregateService } from '../shared/match-external-ids-aggregate.service';
import type {
  MatchStratifier,
  StratumSampleRequest,
} from '../shared/match-stratifier';
import type { ReviewMatch, ReviewStratum } from '../shared/review.types';

/** The casualty-family severities stratum 2 looks for. */
const CASUALTY_CONSEQUENCE_TYPES = [
  'casualty',
  'badly_hurt',
  'serious_injury',
  'death',
] as const;

/**
 * Picks the matches whose imported match events are worth eyeballing: a few
 * per interesting case, per source. Strata are deliberately about the
 * *interpretation* decisions the importers make (foul attribution, casualty
 * severity, action/consequence correlation, unidentified participants,
 * avoided casualties), because those are what a human is reviewing.
 */
@Injectable()
export class MatchEventStratificationService implements MatchStratifier {
  private readonly strata: readonly ReviewStratum[] = [
    { id: 'foul', label: 'Contains a foul', sources: ['bbl', 'tp'] },
    {
      id: 'casualty',
      label: 'Contains a casualty or death',
      sources: ['bbl', 'tp'],
    },
    {
      id: 'paired',
      label: 'Action paired with a matched consequence',
      sources: ['bbl', 'tp'],
    },
    {
      id: 'unpaired',
      label: 'Action without a matched consequence',
      sources: ['bbl', 'tp'],
    },
    {
      // BBL-only: TP resolves every journeyman, star, and mercenary
      // participant to a real player row via lineUpId, so it has no
      // name-only/unidentified participant to describe in the first place.
      id: 'unidentified',
      label: 'Journeyman, star or mercenary participant',
      sources: ['bbl'],
    },
    {
      // BBL-only: TP's data has no apothecary/regeneration annotation.
      id: 'avoided',
      label: 'Consequence avoided (apothecary or regeneration)',
      sources: ['bbl'],
    },
  ];

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly externalSystems: ExternalSystemLookupService,
    private readonly externalIdsAggregate: MatchExternalIdsAggregateService,
  ) {}

  listStrata(): ReviewStratum[] {
    return [...this.strata];
  }

  async sampleStratum({
    source,
    stratumId,
    limit,
  }: StratumSampleRequest): Promise<ReviewMatch[]> {
    const condition = this.condition(stratumId);
    const externalSystemId = await this.externalSystems.getSystemId(source);
    // GROUP BY, not SELECT DISTINCT: one row per match (matching event rows
    // never differ across these columns), but unlike DISTINCT it doesn't
    // require ORDER BY expressions to appear in the select list, so `random()`
    // is allowed directly here.
    const rows = await this.db
      .select({
        matchId: matches.id,
        // Every external id for the match, not just `matchExternalIds.externalId`:
        // a merged BBL match has two external-id rows for the same match
        // under the same system, and grouping by the raw column would
        // surface it as two rows here — halving its effective sample and
        // dropping one of the merge's two source pages from the report.
        // The aggregate is not DISTINCT: this query joins matchEvents (many
        // rows per match) against matchExternalIds (one row per external
        // id), so each external id repeats once per event row -- but
        // Postgres rejects an `array_agg(DISTINCT x ORDER BY ...)` whose
        // ORDER BY has any expression other than `x`, such as `length(x)`.
        // Dedup happens in JS below instead, after the ordering is already
        // applied.
        externalIds: this.externalIdsAggregate.orderedIds(),
        matchName: matches.name,
        competitionName: competitions.name,
        playedAt: playedAtOf(matches),
        category: matches.category,
      })
      .from(matchEvents)
      .innerJoin(matches, eq(matches.id, matchEvents.matchId))
      .innerJoin(competitions, eq(competitions.id, matches.competitionId))
      .innerJoin(
        matchExternalIds,
        and(
          eq(matchExternalIds.matchId, matches.id),
          eq(matchExternalIds.externalSystemId, externalSystemId),
        ),
      )
      .where(and(isPlayed(matches), condition))
      .groupBy(
        matches.id,
        matches.name,
        competitions.name,
        matches.playedAt,
        matches.category,
      )
      // Random, not newest-first: every stratum querying "the same handful
      // of most recent matches" would otherwise collapse a large sample
      // into a handful of overlapping matches, defeating the point of
      // sampling several strata in the first place.
      .orderBy(sql`random()`)
      .limit(limit);

    // The aggregate puts the match's primary id first. The secondary id is the
    // first one that differs from it, which skips the per-event-row repeats.
    return rows.map(({ externalIds, ...row }) => {
      const [externalId] = externalIds;
      return {
        source,
        ...row,
        externalId,
        secondaryExternalId: externalIds.find((id) => id !== externalId),
      };
    });
  }

  /** The `WHERE` clause for one stratum, over a single match_events row. */
  private condition(stratumId: string): SQL {
    switch (stratumId) {
      case 'foul':
        return eq(matchEvents.actionType, 'foul');
      case 'casualty':
        return inArray(matchEvents.consequenceType, [
          ...CASUALTY_CONSEQUENCE_TYPES,
        ]);
      case 'paired':
        return and(
          isNotNull(matchEvents.actingPlayerId),
          isNotNull(matchEvents.consequencePlayerId),
        ) as SQL;
      case 'unpaired':
        return or(
          and(
            isNotNull(matchEvents.actingPlayerId),
            isNull(matchEvents.consequencePlayerId),
          ),
          and(
            isNull(matchEvents.actingPlayerId),
            isNotNull(matchEvents.consequencePlayerId),
          ),
        ) as SQL;
      case 'unidentified':
        return or(
          isNotNull(matchEvents.actingUnidentifiedKind),
          isNotNull(matchEvents.consequenceUnidentifiedKind),
        ) as SQL;
      case 'avoided':
        return isNotNull(matchEvents.consequenceAvoidedBy);
      default:
        throw new Error(
          `Unknown match-event stratum "${stratumId}". Known strata: ` +
            `${this.strata.map((stratum) => stratum.id).join(', ')}.`,
        );
    }
  }
}
