import { Injectable } from '@nestjs/common';

import type {
  ReductionCounts,
  StatReductionEventRow,
  TeamCompetitionRow,
} from './fill-plan.types';

/** All rows belong to one player. */
export interface LastingInjuryInput {
  /** The player's stat-reduction match events. */
  reductions: readonly StatReductionEventRow[];
  /**
   * Every competition his team era played in, with the era's first and last
   * match in it and the competition's last match across all teams.
   */
  competitions: readonly TeamCompetitionRow[];
  /** Per rules set of his era, whether lasting injuries never heal under it. */
  rulesSetsNeverHeal: readonly boolean[];
  /** When he left the team, by dying or being fired; undefined when that is not known. */
  leftAt: Date | undefined;
}

/** What deciding whether he left before he could heal reads. */
interface Departure {
  leftAt: Date | undefined;
  reducedAt: readonly number[];
  /** When the first season of his era to end after his injury ended. */
  seasonEnd: number;
  /** The competitions his team era played on in after that. */
  onward: readonly TeamCompetitionRow[];
}

/**
 * Decides whether a player's recorded stat reductions certainly still
 * apply. Under a rules set where they may heal, tLoEG lets them heal only
 * after a season, never after a cup, for a player who carries on into the
 * team's next competition; healing is optional, so once he may have had
 * that chance they are uncertain. They are certain when:
 *
 * - every rules set of his era is stored as one under which they never
 *   heal (`rules_sets.lasting_injuries_never_heal`); an era with no rules
 *   set counts as possibly healing, and so does an uncurated rules set,
 *   which reads false;
 * - or no season of his team era ended at or after the earliest of them;
 * - or his team era played no other competition after the first such season
 *   ended, which counts one that overlapped the season and ran past it;
 * - or he left before he could carry on: no later than that season ended,
 *   or before the first match of every competition played on in. One that
 *   overlapped the season had already started, so then only the former will
 *   do.
 *
 * A season ends with its last match across all teams, so a team knocked out
 * early has its season end later than its own last match in it.
 *
 * A time that cannot be read makes the proofs that read it fail.
 *
 * Pure decision logic, with no I/O and no dependencies.
 */
@Injectable()
export class LastingInjuryProofService {
  /** The reductions per characteristic, or undefined when one may have healed. */
  prove(input: LastingInjuryInput): ReductionCounts | undefined {
    const { reductions } = input;
    if (reductions.length === 0) {
      return undefined;
    }
    if (this.neverHeals(input.rulesSetsNeverHeal) || this.noHealPassed(input)) {
      return this.count(reductions);
    }
    return undefined;
  }

  private neverHeals(flags: readonly boolean[]): boolean {
    return flags.length > 0 && flags.every((flag) => flag);
  }

  private noHealPassed(input: LastingInjuryInput): boolean {
    const { competitions, reductions, leftAt } = input;
    const covered = new Set(competitions.map((row) => row.competitionId));
    if (reductions.some((row) => !covered.has(row.competitionId))) {
      return false;
    }
    const reducedAt = reductions.map((row) => row.playedAt.getTime());
    const seasonEnds = competitions
      .filter((row) => row.competitionType === 'season')
      .map((row) => row.competitionEndedAt.getTime());
    if ([...reducedAt, ...seasonEnds].some((time) => Number.isNaN(time))) {
      return false;
    }
    const earliest = Math.min(...reducedAt);
    const endedSince = seasonEnds.filter((time) => time >= earliest);
    if (endedSince.length === 0) {
      return true;
    }
    if (competitions.some((row) => Number.isNaN(row.lastPlayedAt.getTime()))) {
      return false;
    }
    const seasonEnd = Math.min(...endedSince);
    const onward = competitions.filter(
      (row) => row.lastPlayedAt.getTime() > seasonEnd,
    );
    return (
      onward.length === 0 ||
      this.leftInTime({ leftAt, reducedAt, seasonEnd, onward })
    );
  }

  /** A comparison with an unreadable time is false, so such a time proves nothing. */
  private leftInTime(departure: Departure): boolean {
    const { reducedAt, seasonEnd, onward } = departure;
    if (departure.leftAt === undefined) {
      return false;
    }
    const leftAt = departure.leftAt.getTime();
    if (!reducedAt.every((time) => time <= leftAt)) {
      return false;
    }
    return (
      leftAt <= seasonEnd ||
      onward.every((row) => leftAt < row.firstPlayedAt.getTime())
    );
  }

  private count(reductions: readonly StatReductionEventRow[]): ReductionCounts {
    const counts: ReductionCounts = { ma: 0, st: 0, ag: 0, pa: 0, av: 0 };
    for (const row of reductions) {
      counts[row.characteristic] += 1;
    }
    return counts;
  }
}
