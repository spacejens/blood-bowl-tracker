import type { TpBracketMatch } from '@blood-bowl-tracker/api-contract';
import type {
  CompetitionType,
  MatchCategory,
} from '@blood-bowl-tracker/domain-enums';
import type { TpPlayoffStage } from '@blood-bowl-tracker/import-shared';
import { TpPlayoffShapeService } from '@blood-bowl-tracker/import-shared';
import { Injectable } from '@nestjs/common';

export interface ClassifyTpMatchOptions {
  match: Pick<TpBracketMatch, 'id' | 'phaseOrder'>;
  /** The owning competition's type -- cups never get a season_* category. */
  competitionType: CompetitionType;
  /**
   * Every match in the same TP competition as `match` (including `match`
   * itself). A single match's own `(phaseOrder, round)` tuple cannot tell a
   * final apart from a bronze match sharing the same tuple -- only bracket
   * tracing across the rest of the competition's matches can.
   */
  competitionMatches: TpBracketMatch[];
  /** How many teams go on to the playoffs; undefined when TP does not say. */
  playoffPlaces: number | undefined;
  /**
   * Whether part of the bracket that could come before other playoff matches
   * is missing or could not be read, so that their stages cannot be
   * told.
   */
  stagesUncertain: boolean | undefined;
}

/** One `(phaseOrder, round)` position, and the matches sharing it. */
interface Stage {
  phaseOrder: number;
  round: number;
  matches: TpBracketMatch[];
}

/** A stage, and which stage of the playoff's shape it is. */
interface PlacedStage extends Stage {
  kind: TpPlayoffStage;
}

/**
 * Classifies a TP match's category from its `(phaseOrder, round)` position
 * within its competition's bracket — TP names no stage in text (`roundName` is
 * only ever DAY/MATCHDAY/ROUND).
 *
 * Which stages a season's playoff has follows from its number of playoff
 * places, never from how many matches exist: a match is drawn up only once the
 * matches feeding it have winners, so a playoff under way shows only its first
 * stages, and its first stage looks the same whichever stage that is.
 *
 * Stages are identified by the ascending *position* of the distinct
 * `(phaseOrder, round)` pairs, never by their literal values: which numeric
 * phase hosts which stage flips from season to season, and one observed season
 * even groups its qualifier and semifinal under a single `phaseOrder`. The
 * ascending position, unlike the numbers, always tracks `playedDate` order. A
 * missing stage would shift every later one, so a bracket that may lack an
 * earlier part (`stagesUncertain`) throws for each of its playoff matches.
 *
 * A final and a bronze match share an identical `(phaseOrder, round)` tuple —
 * TP exposes no per-match signal separating them. They are told apart by which
 * teams won the preceding semifinals: the final has a confirmed winner in it,
 * the bronze match has none. That holds with one semifinal tied, and with only
 * one of the two matches drawn up so far; both teams of that lone match must
 * have played in the semifinals, but not in the same one, and when both
 * semifinals have a winner, it must have both of them or neither. Two tied
 * semifinals leave nothing to anchor on and throw, as does any bracket that is
 * inconsistent or does not fit its number of places — guessing would silently
 * mislabel a final.
 *
 * Every error message reads as a clause about the match, for the caller to
 * put after the match's id.
 */
@Injectable()
export class TpMatchCategoryService {
  constructor(private readonly shapes: TpPlayoffShapeService) {}

  classify({
    match,
    competitionType,
    competitionMatches,
    playoffPlaces,
    stagesUncertain,
  }: ClassifyTpMatchOptions): MatchCategory {
    if (match.phaseOrder === 1) {
      return 'normal';
    }
    if (competitionType === 'cup') {
      throw this.stageUnknown(
        `phase order ${match.phaseOrder} is not the main phase (order 1), ` +
          'and no cup is known to have a later phase',
      );
    }
    if (stagesUncertain) {
      throw this.stageUnknown(
        "part of its competition's bracket is missing or could not be " +
          'read, so an earlier playoff stage may be missing',
      );
    }
    const shape = this.playoffShape(playoffPlaces);
    const stages = this.buildStages(
      competitionMatches.filter((m) => m.phaseOrder !== 1),
    );
    const placed = stages.flatMap((stage, index): PlacedStage[] => {
      const kind = shape.at(index);
      return kind === undefined ? [] : [{ ...stage, kind }];
    });
    if (placed.length < stages.length) {
      throw this.stageUnknown(
        `its competition has ${stages.length} playoff stages, but one with ` +
          `${playoffPlaces} playoff places has at most ${shape.length}`,
      );
    }
    for (const stage of placed) {
      const most = this.shapes.matchesInStage(stage.kind);
      if (stage.matches.length > most) {
        throw this.stageUnknown(
          `phase order ${stage.phaseOrder} round ${stage.round} has ` +
            `${stage.matches.length} matches, but that stage has at most ${most}`,
        );
      }
    }
    const stage = placed.find(({ matches }) =>
      matches.some((m) => m.id === match.id),
    );
    if (stage === undefined) {
      throw this.stageUnknown("it is not in its competition's bracket");
    }
    switch (stage.kind) {
      case 'qualifier':
        return 'season_qualifier';
      case 'semiFinal':
        return 'season_semi_final';
      case 'finalOnly':
        return 'season_final';
      case 'finalAndBronze':
        // Every shape with this stage has one semifinal stage, right before it.
        return this.classifyFinalOrBronze(
          match.id,
          placed
            .filter(({ kind }) => kind === 'semiFinal')
            .flatMap(({ matches }) => matches),
          stage.matches,
        );
    }
  }

  private playoffShape(
    playoffPlaces: number | undefined,
  ): readonly TpPlayoffStage[] {
    if (playoffPlaces === undefined) {
      throw this.stageUnknown(
        'its tournament gives no single number of playoff places',
      );
    }
    const shape = this.shapes.stages(playoffPlaces);
    if (shape === undefined) {
      const known = this.shapes.knownPlaces();
      throw this.stageUnknown(
        `its tournament gives ${playoffPlaces} playoff places, and only ${known.slice(0, -1).join(', ')} and ${known.at(-1)} are known`,
      );
    }
    return shape;
  }

  /** Every distinct `(phaseOrder, round)` pair among `nonMain`, sorted ascending. */
  private buildStages(nonMain: TpBracketMatch[]): Stage[] {
    const byKey = new Map<string, Stage>();
    for (const m of nonMain) {
      const key = `${m.phaseOrder}:${m.round}`;
      const stage = byKey.get(key);
      if (stage) {
        stage.matches.push(m);
      } else {
        byKey.set(key, {
          phaseOrder: m.phaseOrder,
          round: m.round,
          matches: [m],
        });
      }
    }
    return [...byKey.values()].sort(
      (a, b) => a.phaseOrder - b.phaseOrder || a.round - b.round,
    );
  }

  /**
   * Tells a final from a bronze match by which teams won the semifinals. See
   * the class doc comment for a tied semifinal and a lone match.
   */
  private classifyFinalOrBronze(
    matchId: string,
    semifinals: TpBracketMatch[],
    lastMatches: TpBracketMatch[],
  ): MatchCategory {
    const winners = semifinals.flatMap((m) =>
      m.winner === 'home'
        ? [m.homeTeamTpId]
        : m.winner === 'away'
          ? [m.awayTeamTpId]
          : [],
    );
    if (winners.length === 0) {
      throw this.stageUnknown(
        'neither semifinal has a winner, so the final cannot be told from the bronze match',
      );
    }
    const finals = lastMatches.filter(
      (m) =>
        winners.includes(m.homeTeamTpId) || winners.includes(m.awayTeamTpId),
    );
    if (lastMatches.length === 2 && finals.length !== 1) {
      throw this.stageUnknown(
        'exactly one of the two matches of its last stage should have a ' +
          `semifinal winner, but ${finals.length} do`,
      );
    }
    const loneMatch = lastMatches.length === 1 ? lastMatches.at(0) : undefined;
    if (loneMatch !== undefined) {
      this.checkLoneLastMatch(loneMatch, semifinals, winners);
    }
    return finals.some((m) => m.id === matchId)
      ? 'season_final'
      : 'season_bronze';
  }

  /**
   * Throws when the only last-stage match drawn up does not follow from the
   * semifinals: both its teams must have played in them, in different ones, and
   * once both have a winner it must pair the two winners or the two losers.
   */
  private checkLoneLastMatch(
    { homeTeamTpId, awayTeamTpId }: TpBracketMatch,
    semifinals: TpBracketMatch[],
    winners: string[],
  ): void {
    const teams = [homeTeamTpId, awayTeamTpId];
    const semifinalists = semifinals.flatMap((m) => [
      m.homeTeamTpId,
      m.awayTeamTpId,
    ]);
    if (!teams.every((team) => semifinalists.includes(team))) {
      throw this.stageUnknown(
        semifinals.length === 1
          ? 'the only match of its last stage has a team that did not play in ' +
              'the only semifinal in the bracket, so the other semifinal is missing'
          : 'the only match of its last stage has a team that played in neither semifinal',
      );
    }
    const winnersIn = teams.filter((team) => winners.includes(team)).length;
    if (winners.length === 2 && winnersIn === 1) {
      throw this.stageUnknown(
        'the only match of its last stage should have both semifinal ' +
          'winners or neither, but has one',
      );
    }
    const sameSemifinal = semifinals.some(
      (m) => teams.includes(m.homeTeamTpId) && teams.includes(m.awayTeamTpId),
    );
    if (sameSemifinal) {
      throw this.stageUnknown(
        'the only match of its last stage pairs the two teams of one semifinal',
      );
    }
  }

  private stageUnknown(reason: string): Error {
    return new Error(`its playoff stage could not be told: ${reason}`);
  }
}
