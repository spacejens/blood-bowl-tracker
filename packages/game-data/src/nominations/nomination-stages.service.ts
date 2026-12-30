import type { Db } from '@blood-bowl-tracker/db';
import {
  and,
  asc,
  competitionGroups,
  competitionNominations,
  competitions,
  DB,
  eq,
  getTableName,
  gt,
  inArray,
  isNotNull,
  isPlayed,
  isUniqueViolationOn,
  lte,
  matches,
  or,
  trophies,
  trophyAwards,
} from '@blood-bowl-tracker/db';
import type { MatchCategory } from '@blood-bowl-tracker/domain-enums';
import { Inject, Injectable } from '@nestjs/common';

import type { DecidableCompetition } from './deciding-matches.service';
import { DecidingMatchesService } from './deciding-matches.service';

/** Why a competition cannot be opened for nominations by hand. */
export type OpenNominationsRefusal =
  | 'not_found'
  | 'not_accepting'
  | 'already_opened'
  | 'no_played_match'
  | 'already_awarded';

/** What came of opening a competition by hand. */
export type OpenNominationsResult =
  | { outcome: 'opened'; competitionName: string }
  | { outcome: OpenNominationsRefusal };

/** When grace periods are started, and how long they last. */
export interface StartGracePeriodsOptions {
  now: Date;
  gracePeriodHours: number;
}

/** What decides whether a competition may open for nominations. */
interface OpeningState {
  name: string;
  refusal: OpenNominationsRefusal | undefined;
  /** Whether its deciding matches are already played. */
  decided: boolean;
}

const MS_PER_HOUR = 60 * 60 * 1000;

/**
 * Opens competitions for nominations and moves them on to the grace period
 * and to voting. Everything is decided from stored state, so a run after
 * downtime catches up. Each transition is conditional on the stage it moves
 * from, so repeated or concurrent runs are harmless.
 */
@Injectable()
export class NominationStagesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly decidingMatches: DecidingMatchesService,
  ) {}

  /**
   * Opens a competition a live import touched, if it is due; returns whether
   * it did. A competition whose deciding matches are already played stays
   * closed, so re-importing an old season opens nothing.
   */
  async openAfterImport(competitionId: number): Promise<boolean> {
    const state = await this.openingState(competitionId);
    if (state.refusal !== undefined || state.decided) {
      return false;
    }
    return this.insertOpen(competitionId);
  }

  /**
   * Opens a competition an admin chose, or says why not. Unlike
   * {@link openAfterImport} it accepts one whose deciding matches are played;
   * the next {@link startGracePeriods} then starts its grace period.
   */
  async openByHand(competitionId: number): Promise<OpenNominationsResult> {
    const state = await this.openingState(competitionId);
    if (state.refusal !== undefined) {
      return { outcome: state.refusal };
    }
    return (await this.insertOpen(competitionId))
      ? { outcome: 'opened', competitionName: state.name }
      : { outcome: 'already_opened' };
  }

  /**
   * Starts the grace period of every open competition whose deciding matches
   * are played. Returns the competitions it moved on.
   */
  async startGracePeriods({
    now,
    gracePeriodHours,
  }: StartGracePeriodsOptions): Promise<number[]> {
    const open = await this.db
      .select({
        id: competitions.id,
        type: competitions.type,
        playoffPlaces: competitions.playoffPlaces,
      })
      .from(competitionNominations)
      .innerJoin(
        competitions,
        eq(competitions.id, competitionNominations.competitionId),
      )
      .where(eq(competitionNominations.stage, 'open'));
    const graceEndsAt = new Date(
      now.getTime() + gracePeriodHours * MS_PER_HOUR,
    );
    const started: number[] = [];
    for (const { id, ...competition } of open) {
      if (!(await this.isDecided(id, competition))) {
        continue;
      }
      const moved = await this.db
        .update(competitionNominations)
        .set({ stage: 'grace', graceEndsAt })
        .where(
          and(
            eq(competitionNominations.competitionId, id),
            eq(competitionNominations.stage, 'open'),
          ),
        )
        .returning({ competitionId: competitionNominations.competitionId });
      started.push(...moved.map((row) => row.competitionId));
    }
    return started;
  }

  /**
   * Starts voting for every competition whose grace period is over and whose
   * statistical leaders the bot has dealt with, so they are on the ballot
   * before it closes. Returns the competitions it moved on.
   */
  async startVoting(now: Date): Promise<number[]> {
    const moved = await this.db
      .update(competitionNominations)
      .set({ stage: 'voting' })
      .where(
        and(
          eq(competitionNominations.stage, 'grace'),
          lte(competitionNominations.graceEndsAt, now),
          isNotNull(competitionNominations.leadersNominatedAt),
        ),
      )
      .returning({ competitionId: competitionNominations.competitionId });
    return moved.map((row) => row.competitionId);
  }

  /**
   * When the next grace period ends; undefined with none. One that is over but
   * waits for its leaders to be nominated is left out: its deadline is not
   * what it waits for.
   */
  async nextGraceEnd(now: Date): Promise<Date | undefined> {
    const earliest = (
      await this.db
        .select({ graceEndsAt: competitionNominations.graceEndsAt })
        .from(competitionNominations)
        .where(
          and(
            eq(competitionNominations.stage, 'grace'),
            or(
              gt(competitionNominations.graceEndsAt, now),
              isNotNull(competitionNominations.leadersNominatedAt),
            ),
          ),
        )
        .orderBy(asc(competitionNominations.graceEndsAt))
        .limit(1)
    ).at(0);
    return earliest?.graceEndsAt ?? undefined;
  }

  /** Whether every match that settles the competition has been played. */
  async isDecided(
    competitionId: number,
    competition: DecidableCompetition,
  ): Promise<boolean> {
    return this.decidingMatches.allPlayed(
      competition,
      await this.playedCategories(competitionId),
    );
  }

  private async openingState(competitionId: number): Promise<OpeningState> {
    const competition = (
      await this.db
        .select({
          name: competitions.name,
          type: competitions.type,
          playoffPlaces: competitions.playoffPlaces,
          competitionGroupId: competitions.competitionGroupId,
          leagueId: competitionGroups.leagueId,
          stage: competitionNominations.stage,
        })
        .from(competitions)
        .innerJoin(
          competitionGroups,
          eq(competitionGroups.id, competitions.competitionGroupId),
        )
        .leftJoin(
          competitionNominations,
          eq(competitionNominations.competitionId, competitions.id),
        )
        .where(eq(competitions.id, competitionId))
    ).at(0);
    if (competition === undefined) {
      return { name: '', refusal: 'not_found', decided: false };
    }
    const accepting = await this.db
      .select({ id: trophies.id })
      .from(trophies)
      .where(
        and(
          eq(trophies.acceptsNominations, true),
          or(
            eq(trophies.competitionGroupId, competition.competitionGroupId),
            eq(trophies.leagueId, competition.leagueId),
          ),
        ),
      );
    const awarded =
      accepting.length > 0 &&
      (await this.isAwarded(
        competitionId,
        accepting.map((trophy) => trophy.id),
      ));
    const played = await this.playedCategories(competitionId);
    return {
      name: competition.name,
      refusal: this.refusalFor({
        accepting: accepting.length > 0,
        opened: competition.stage !== null,
        played: played.size > 0,
        awarded,
      }),
      decided: this.decidingMatches.allPlayed(competition, played),
    };
  }

  private refusalFor(facts: {
    accepting: boolean;
    opened: boolean;
    played: boolean;
    awarded: boolean;
  }): OpenNominationsRefusal | undefined {
    if (!facts.accepting) return 'not_accepting';
    if (facts.opened) return 'already_opened';
    if (!facts.played) return 'no_played_match';
    if (facts.awarded) return 'already_awarded';
    return undefined;
  }

  private async isAwarded(
    competitionId: number,
    trophyIds: number[],
  ): Promise<boolean> {
    const awards = await this.db
      .select({ id: trophyAwards.id })
      .from(trophyAwards)
      .where(
        and(
          eq(trophyAwards.competitionId, competitionId),
          inArray(trophyAwards.trophyId, trophyIds),
        ),
      )
      .limit(1);
    return awards.length > 0;
  }

  /** The category of every played match of the competition. */
  private async playedCategories(
    competitionId: number,
  ): Promise<Set<MatchCategory>> {
    const played = await this.db
      .selectDistinct({ category: matches.category })
      .from(matches)
      .where(and(eq(matches.competitionId, competitionId), isPlayed(matches)));
    return new Set(played.map((match) => match.category));
  }

  /** Stores the `open` stage; false when a concurrent call stored one first. */
  private async insertOpen(competitionId: number): Promise<boolean> {
    try {
      await this.db
        .insert(competitionNominations)
        .values({ competitionId, stage: 'open' });
      return true;
    } catch (error) {
      if (isUniqueViolationOn(error, getTableName(competitionNominations))) {
        return false;
      }
      throw error;
    }
  }
}
