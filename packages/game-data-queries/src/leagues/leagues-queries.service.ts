import type { Db } from '@blood-bowl-tracker/db';
import {
  asc,
  competitions,
  count,
  countDistinct,
  DB,
  eq,
  eras,
  ilike,
  inArray,
  leagues,
  min,
  sql,
} from '@blood-bowl-tracker/db';
import { Inject, Injectable } from '@nestjs/common';

import { countRows } from '../shared/count-all';
import { LikePatternService } from '../shared/like-pattern.service';

/** A league in short: how many eras and competitions, and when. */
export interface LeagueSummary {
  eraCount: number;
  /** Every competition of the league, started or not. */
  competitionCount: number;
  /** First era start (YYYY-MM-DD); null when the league has no eras. */
  startDate: string | null;
  /** Last era end (YYYY-MM-DD); null when the league has no eras or one has no end. */
  endDate: string | null;
}

/**
 * Read-only league lookups and counts for the Discord bot. League ingestion
 * is `LeaguesService` in packages/game-data.
 */
@Injectable()
export class LeaguesQueriesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly likePattern: LikePatternService,
  ) {}

  async findById(
    id: number,
  ): Promise<{ id: number; name: string } | undefined> {
    const rows = await this.db
      .select({ id: leagues.id, name: leagues.name })
      .from(leagues)
      .where(eq(leagues.id, id));
    return rows[0];
  }

  /**
   * The league with exactly this name, ignoring case. League names are not
   * unique in the schema, so the lowest id wins when several match, keeping
   * the answer stable between calls.
   */
  async findByName(
    name: string,
  ): Promise<{ id: number; name: string } | undefined> {
    const rows = await this.db
      .select({ id: leagues.id, name: leagues.name })
      .from(leagues)
      .where(ilike(leagues.name, this.likePattern.escape(name)))
      .orderBy(asc(leagues.id))
      .limit(1);
    return rows[0];
  }

  /**
   * Summaries for a batch of leagues, keyed by league id. The left joins keep
   * leagues without eras and eras without competitions. An era has one row per
   * competition, hence the distinct era count. An empty id list returns an
   * empty map without querying.
   */
  async getSummariesByIds(
    leagueIds: number[],
  ): Promise<Map<number, LeagueSummary>> {
    if (leagueIds.length === 0) {
      return new Map();
    }
    const rows = await this.db
      .select({
        id: leagues.id,
        eraCount: countDistinct(eras.id),
        competitionCount: count(competitions.id),
        startDate: min(eras.startDate),
        endDate: sql<
          string | null
        >`case when not bool_or(${eras.endDate} is null) then max(${eras.endDate}) end`,
      })
      .from(leagues)
      .leftJoin(eras, eq(eras.leagueId, leagues.id))
      .leftJoin(competitions, eq(competitions.eraId, eras.id))
      .where(inArray(leagues.id, leagueIds))
      .groupBy(leagues.id);
    return new Map(rows.map(({ id, ...summary }) => [id, summary]));
  }

  searchByNamePrefix(
    prefix: string,
    limit: number,
  ): Promise<{ id: number; name: string }[]> {
    return this.db
      .select({ id: leagues.id, name: leagues.name })
      .from(leagues)
      .where(ilike(leagues.name, `${this.likePattern.escape(prefix)}%`))
      .limit(limit);
  }

  countAll(): Promise<number> {
    return countRows(this.db, leagues);
  }
}
