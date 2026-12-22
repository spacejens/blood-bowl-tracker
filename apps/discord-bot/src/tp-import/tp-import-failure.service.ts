import type {
  ImportResult,
  TpOfficialTeamsImportResult,
} from '@blood-bowl-tracker/api-contract';
import type {
  TpFetchCompetitionImportResult,
  TpFetchCompetitionImportSkip,
  TpFetchCompetitionTeamResult,
  TpFetchMatchImportResult,
  TpFetchMatchTeamsImportResult,
  TpFetchOfficialTeamsImportResult,
  TpFetchOfficialTeamsRulesSetResult,
  TpFetchTeamImportResult,
} from '@blood-bowl-tracker/import-tp-server';
import { Injectable } from '@nestjs/common';

import { NumberFormatterService } from '../shared/number-formatter.service';
import type { TpImportOutcome } from './tp-import-dispatch.service';

/** One reported stage: what it is and what it did. */
interface TpImportStageRow {
  label: string;
  summary: string;
}

/** One reported error, labelled with the stage it came from. */
export interface TpImportStageError {
  label: string;
  message: string;
}

/**
 * How an import went: every stage clean, the primary stage imported but
 * some stage reported errors, or the primary stage imported nothing.
 */
export type TpImportStatus = 'completed' | 'completedWithErrors' | 'failed';

/** Everything one import outcome says about itself, ready to render. */
export interface TpImportAssessment {
  /** What was imported, e.g. `match 400a295c-6de6-4f14-bea8-422dfd85cf4e (ogretoberfest-14)`. */
  subject: string;
  status: TpImportStatus;
  /** Lines shown under the status, such as the era. */
  notes: string[];
  rows: TpImportStageRow[];
  errors: TpImportStageError[];
}

/** An assessment before its status is derived. */
interface Summary {
  subject: string;
  /** The import's primary stage imported nothing: a hard failure. */
  failed: boolean;
  notes: string[];
  rows: TpImportStageRow[];
  errors: TpImportStageError[];
}

/** A stage's result, with what it removed when it can remove anything. */
type StageResult = ImportResult & { removed?: number };

/** A stage's result to report under a label. */
interface LabelledResult {
  label: string;
  result: StageResult;
}

/** The official team list's write stages, in reporting order. */
const OFFICIAL_TEAMS_WRITE_STAGES = [
  { key: 'races', plural: 'races', singular: 'race' },
  { key: 'positions', plural: 'positions', singular: 'position' },
  {
    key: 'characteristics',
    plural: 'characteristics',
    singular: 'characteristic',
  },
  { key: 'keywords', plural: 'keywords', singular: 'keyword' },
  {
    key: 'startingSkills',
    plural: 'starting skills',
    singular: 'starting skill',
  },
  {
    key: 'skillCategories',
    plural: 'skill categories',
    singular: 'skill category',
  },
] as const satisfies readonly {
  key: keyof TpOfficialTeamsImportResult;
  plural: string;
  singular: string;
}[];

/** What an import that did nothing on purpose says about itself. */
const SKIP_NOTES = {
  'already-imported': 'Already imported: nothing to do',
  deferred: 'Deferred: no teams are registered yet',
} as const satisfies Record<TpFetchCompetitionImportSkip, string>;

/** What a match import says about an unplayed match it skipped on purpose. */
const PLANNED_MATCH_NOT_RECORDED_NOTE =
  'Match not recorded: an unplayed playoff or qualifier match is not stored until it has been played';

/**
 * Judges a TP import outcome, the one place that decides what counts as a
 * failure, so every consumer (`/importtp`'s reply, the TP feed) agrees. A
 * stage error does not make the import `failed` — the live imports collect
 * errors rather than throw, so partial success is normal and is
 * `completedWithErrors`. Only the primary stage importing nothing (the
 * competition, the match, the team, or every rules set) is `failed`.
 *
 * A competition import that skipped on purpose (`skipped`: already imported,
 * or deferred until teams register) is `completed` with a note and no errors:
 * neither is a failure.
 *
 * A match import that skipped its match on purpose
 * (`plannedMatchNotRecorded`: an unplayed playoff or qualifier match) is
 * likewise not `failed`: it carries a note, and its teams' and
 * competition's stages are judged as usual.
 *
 * Any real failure — `failed` or `completedWithErrors` — is worth a
 * maintainer's attention; `isRealFailure` is that rule.
 *
 * A backfill the import ran (completed matches, whether every one of a new or
 * force-backfilled competition or just the planned ones since played, and,
 * for a match import, registered teams) gets its own rows after the import's
 * own stages. A match or competition import's SPP adjustments, settled last, get
 * the last row.
 *
 * Pure, depending only on the pure `NumberFormatterService`, so specs may pass
 * both real.
 */
@Injectable()
export class TpImportFailureService {
  constructor(private readonly numbers: NumberFormatterService) {}

  assess(outcome: TpImportOutcome): TpImportAssessment {
    const { failed, ...summary } = this.summarize(outcome);
    return { ...summary, status: this.status(failed, summary.errors) };
  }

  isRealFailure(assessment: TpImportAssessment): boolean {
    return assessment.status !== 'completed';
  }

  private status(
    failed: boolean,
    errors: TpImportStageError[],
  ): TpImportStatus {
    if (failed) {
      return 'failed';
    }
    return errors.length > 0 ? 'completedWithErrors' : 'completed';
  }

  private summarize(outcome: TpImportOutcome): Summary {
    switch (outcome.kind) {
      case 'competition':
        return this.competition(outcome.tournamentSlug, outcome.result);
      case 'match':
        return this.match(
          `match ${outcome.matchId} (${outcome.tournamentSlug})`,
          outcome.result,
        );
      case 'matchTeams':
        return this.matchTeams(
          `teams of match ${outcome.matchId} (${outcome.tournamentSlug})`,
          outcome.result,
        );
      case 'roster':
        return this.roster(outcome.rosterId, outcome.result);
      case 'officialTeams':
        return this.officialTeams(outcome.result);
    }
  }

  private competition(
    tournamentSlug: string,
    result: TpFetchCompetitionImportResult,
  ): Summary {
    if (result.skipped !== undefined) {
      return {
        subject: `competition ${tournamentSlug}`,
        failed: false,
        notes: [SKIP_NOTES[result.skipped]],
        rows: [],
        errors: [],
      };
    }
    const head = this.stages([
      { label: 'Competition', result: result.competition },
    ]);
    const teams = this.teams('Teams', result.teams);
    const tail = this.stages([
      { label: 'Participation', result: result.participation },
      { label: 'Trophy awards', result: result.trophyAwards },
      { label: 'Extra trophy awards', result: result.extraTrophyAwards },
      ...this.ranOnly('Planned matches', result.plannedMatches),
      ...this.ranOnly('Matches backfill', result.matchesBackfill),
      { label: 'SPP adjustments', result: result.sppAdjustments },
    ]);
    return {
      subject: `competition ${tournamentSlug}`,
      failed: result.competition.imported === 0,
      notes: [this.eraNote(result.era)],
      rows: [...head.rows, ...teams.rows, ...tail.rows],
      errors: [...head.errors, ...teams.errors, ...tail.errors],
    };
  }

  private match(subject: string, result: TpFetchMatchImportResult): Summary {
    const own = this.stages([
      { label: 'Competition', result: result.competition },
      { label: 'Home team', result: result.homeTeam.team },
      { label: 'Home players', result: result.homeTeam.players },
      { label: 'Away team', result: result.awayTeam.team },
      { label: 'Away players', result: result.awayTeam.players },
      { label: 'Star player hires', result: result.starPlayerHires },
      { label: 'Match', result: result.match },
      { label: 'Participation', result: result.participation },
      { label: 'Events', result: result.events },
      { label: 'Outcome', result: result.outcome },
    ]);
    const backfill = this.matchBackfill(result);
    const spp = this.stages([
      { label: 'SPP adjustments', result: result.sppAdjustments },
    ]);
    const notRecorded = result.plannedMatchNotRecorded === true;
    return {
      subject,
      failed: result.match.imported === 0 && !notRecorded,
      notes: [
        this.eraNote(result.homeTeam.era),
        ...(notRecorded ? [PLANNED_MATCH_NOT_RECORDED_NOTE] : []),
      ],
      rows: [...own.rows, ...backfill.rows, ...spp.rows],
      errors: [...own.errors, ...backfill.errors, ...spp.errors],
    };
  }

  /**
   * Both teams of a match, whatever state the match is in. Both teams are
   * the point, so either not being imported fails it. The match fetch has
   * no row of its own — it never imports anything — but its errors lead.
   */
  private matchTeams(
    subject: string,
    result: TpFetchMatchTeamsImportResult,
  ): Summary {
    const teams = this.stages([
      { label: 'Home team', result: result.homeTeam.team },
      { label: 'Home players', result: result.homeTeam.players },
      { label: 'Away team', result: result.awayTeam.team },
      { label: 'Away players', result: result.awayTeam.players },
    ]);
    return {
      subject,
      failed:
        result.homeTeam.team.imported === 0 ||
        result.awayTeam.team.imported === 0,
      notes: [this.eraNote(result.homeTeam.era)],
      rows: teams.rows,
      errors: [...this.labelled('Match', result.match), ...teams.errors],
    };
  }

  /**
   * The competition backfill a match import ran after creating the
   * competition: its registered teams, their participation and awards, its
   * planned matches and every completed match, and, once it has awards, the
   * trophies TP does not record. Nothing when it ran none.
   */
  private matchBackfill(
    result: TpFetchMatchImportResult,
  ): Pick<Summary, 'rows' | 'errors'> {
    const participants = result.participantsBackfill;
    const parts = [
      ...(participants === undefined
        ? []
        : [
            this.teams('Backfilled teams', participants.teams),
            this.stages([
              {
                label: 'Backfilled participation',
                result: participants.participation,
              },
              {
                label: 'Backfilled trophy awards',
                result: participants.trophyAwards,
              },
            ]),
          ]),
      this.stages(
        this.ranOnly(
          'Backfilled extra trophy awards',
          result.extraTrophyAwards,
        ),
      ),
      this.stages([
        ...this.ranOnly('Planned matches', result.plannedMatches),
        ...this.ranOnly('Matches backfill', result.matchesBackfill),
      ]),
    ];
    return {
      rows: parts.flatMap((part) => part.rows),
      errors: parts.flatMap((part) => part.errors),
    };
  }

  /** One row summarizing several live team imports, plus each team's errors. */
  private teams(
    label: string,
    teams: TpFetchCompetitionTeamResult[],
  ): Pick<Summary, 'rows' | 'errors'> {
    const imported = teams.filter((team) => team.team.imported > 0).length;
    const players = teams.reduce((sum, team) => sum + team.players.imported, 0);
    return {
      rows: [
        {
          label,
          summary: `${this.numbers.count(imported)} of ${this.numbers.count(teams.length)} imported, ${this.numbers.counted(players, 'player')}`,
        },
      ],
      errors: teams.flatMap((team) => [
        ...this.labelled(`Team ${team.rosterId}`, team.team),
        ...this.labelled(`Team ${team.rosterId} players`, team.players),
      ]),
    };
  }

  /** A stage to report only when it ran. */
  private ranOnly(
    label: string,
    result: StageResult | undefined,
  ): LabelledResult[] {
    return result === undefined ? [] : [{ label, result }];
  }

  private roster(rosterId: string, result: TpFetchTeamImportResult): Summary {
    return {
      subject: `team ${rosterId}`,
      failed: result.team.imported === 0,
      notes: [this.eraNote(result.era)],
      ...this.stages([
        { label: 'Team', result: result.team },
        { label: 'Players', result: result.players },
      ]),
    };
  }

  private officialTeams(result: TpFetchOfficialTeamsImportResult): Summary {
    return {
      subject: 'official teams',
      failed: result.rulesSets.every(
        (rulesSet) => rulesSet.write === undefined,
      ),
      notes: [],
      rows: result.rulesSets.map((rulesSet) => ({
        label: `Rules set ${rulesSet.rulesSet}`,
        summary: this.rulesSetSummary(rulesSet),
      })),
      errors: result.rulesSets.flatMap((rulesSet) => {
        const prefix = `Rules set ${rulesSet.rulesSet}`;
        const { write } = rulesSet;
        return [
          ...this.labelled(`${prefix} fetch`, rulesSet.fetch),
          ...(write === undefined
            ? []
            : OFFICIAL_TEAMS_WRITE_STAGES.flatMap((stage) =>
                this.labelled(`${prefix} ${stage.plural}`, write[stage.key]),
              )),
        ];
      }),
    };
  }

  private rulesSetSummary(
    rulesSet: TpFetchOfficialTeamsRulesSetResult,
  ): string {
    const fetched = `fetched ${this.numbers.counted(rulesSet.fetch.imported, 'race')}`;
    const { write } = rulesSet;
    if (write === undefined) {
      return `${fetched}, nothing written`;
    }
    const written = OFFICIAL_TEAMS_WRITE_STAGES.map((stage) =>
      this.numbers.counted(
        write[stage.key].imported,
        stage.singular,
        stage.plural,
      ),
    ).join(', ');
    return `${fetched}; wrote ${written}`;
  }

  /** A row per stage, counting what it imported and removed, plus its errors. */
  private stages(stages: LabelledResult[]): Pick<Summary, 'rows' | 'errors'> {
    return {
      rows: stages.map(({ label, result }) => ({
        label,
        summary: this.stageSummary(result),
      })),
      errors: stages.flatMap(({ label, result }) =>
        this.labelled(label, result),
      ),
    };
  }

  /** What a stage did; a removal is mentioned only when there was one. */
  private stageSummary({ imported, removed = 0 }: StageResult): string {
    const summary = `${this.numbers.count(imported)} imported`;
    return removed === 0
      ? summary
      : `${summary}, ${this.numbers.count(removed)} removed`;
  }

  private labelled(label: string, result: ImportResult): TpImportStageError[] {
    return result.errors.map((error) => ({ label, message: error.message }));
  }

  private eraNote(era: string | undefined): string {
    return `Era: ${era ?? 'not resolved'}`;
  }
}
