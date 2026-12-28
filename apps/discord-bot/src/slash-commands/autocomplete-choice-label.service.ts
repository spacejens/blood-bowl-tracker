import { CoachesQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';

import { PlayerContextService } from '../insights/player-context.service';
import { TeamContextService } from '../insights/team-context.service';
import { DateRangeFormatterService } from '../shared/date-range-formatter.service';

/** One Discord autocomplete suggestion: the label shown and the value sent back. */
export interface AutocompleteChoice {
  name: string;
  value: string;
}

/** An era or competition search hit: its owning league and its own span. */
export interface DatedScopeRow {
  id: number;
  name: string;
  leagueName: string;
  startDate: string | null;
  endDate: string | null;
}

/** Discord rejects an autocomplete choice name longer than this. */
const MAX_CHOICE_NAME_LENGTH = 100;

const ELLIPSIS = '…';

/** What a name keeps however long the qualifier after it is. */
const MIN_NAME_LENGTH = 20;

/** The parts of a suggestion label, in the order they are shown. */
export interface ChoiceLabelParts {
  name: string;
  /** Tells apart suggestions sharing a name, so it is not cut for the name. */
  qualifier?: string;
  /** Extra context, the first thing to go. */
  suffix: string;
}

/**
 * Builds the autocomplete suggestion labels that need context beyond an
 * entity's own row, so a coach can tell same-named teams, players, coaches,
 * eras and competitions apart. Labels match how the insights toplists
 * identify the same entities: a team by race and coach, a player by the full
 * position/team/race/era/coach set, a coach by career span, and an era or
 * competition by league and date span, and a trophy by its competition group
 * and league.
 *
 * Every label is kept within Discord's 100-character limit by cutting from
 * the end, so the context suffix is shortened first and the entity name is
 * only cut when it alone, or with a qualifier, is too long. Missing context falls back to the bare
 * name; a suggestion is never dropped. Each choice's value is the entity id
 * as a string, which is what the commands' resolvers parse back out.
 */
@Injectable()
export class AutocompleteChoiceLabelService {
  constructor(
    private readonly teamContext: TeamContextService,
    private readonly playerContext: PlayerContextService,
    private readonly coachesQueries: CoachesQueriesService,
    private readonly dateRangeFormatter: DateRangeFormatterService,
  ) {}

  async teamChoices(
    rows: { id: number; name: string }[],
  ): Promise<AutocompleteChoice[]> {
    const decorated = await this.teamContext.attachSuffixes(
      rows,
      (row) => row.id,
      { includeRace: true, includeCoach: true },
    );
    return decorated.map((row) =>
      this.choice(row.id, row.name, row.contextSuffix),
    );
  }

  async playerChoices(
    rows: { id: number; name: string }[],
  ): Promise<AutocompleteChoice[]> {
    const decorated = await this.playerContext.attachSuffixes(
      rows,
      (row) => row.id,
      {
        includePosition: true,
        includeTeam: true,
        includeRace: true,
        includeEra: true,
        includeCoach: true,
      },
    );
    return decorated.map((row) =>
      this.choice(row.id, row.name, row.contextSuffix),
    );
  }

  async coachChoices(
    rows: { id: number; name: string }[],
  ): Promise<AutocompleteChoice[]> {
    const spans = await this.coachesQueries.getCareerSpansByIds(
      rows.map((row) => row.id),
    );
    return rows.map((row) => {
      const span = spans.get(row.id);
      const suffix =
        span === undefined
          ? ''
          : ` (${this.dateRangeFormatter.format(span.start, span.end)})`;
      return this.choice(row.id, row.name, suffix);
    });
  }

  trophyChoices(
    rows: {
      id: number;
      name: string;
      competitionGroupName: string | null;
      leagueName: string | null;
    }[],
  ): AutocompleteChoice[] {
    return rows.map((row) => {
      const context = [row.competitionGroupName, row.leagueName].filter(
        (part): part is string => part !== null,
      );
      const suffix = context.length === 0 ? '' : ` (${context.join(', ')})`;
      return this.choice(row.id, row.name, suffix);
    });
  }

  datedScopeChoices(rows: DatedScopeRow[]): AutocompleteChoice[] {
    return rows.map((row) =>
      this.choice(
        row.id,
        row.name,
        ` (${row.leagueName}, ${this.dateRangeFormatter.format(row.startDate, row.endDate)})`,
      ),
    );
  }

  /**
   * One suggestion labelled `name` + `suffix`, valued with the id. Public for
   * callers that build their own context suffix, such as the bounty admin
   * commands.
   */
  choice(id: number, name: string, suffix: string): AutocompleteChoice {
    return this.textChoice(String(id), { name, suffix });
  }

  /**
   * As {@link choice}, for a value that is not one id. The label is kept
   * within Discord's limit by cutting from the end, so the suffix goes first;
   * a name too long to leave room for the qualifier is shortened before it.
   */
  textChoice(
    value: string,
    { name, qualifier = '', suffix }: ChoiceLabelParts,
  ): AutocompleteChoice {
    const nameRoom = Math.max(
      MAX_CHOICE_NAME_LENGTH - qualifier.length,
      MIN_NAME_LENGTH,
    );
    const fittedName = this.fit(name, nameRoom);
    const head = `${fittedName}${qualifier}`;
    // There is no room for context after a shortened name, nor after a head
    // that fills the limit exactly, where appending it would only clip the
    // head's last character.
    const isFull =
      fittedName !== name || head.length === MAX_CHOICE_NAME_LENGTH;
    const label = isFull ? head : `${head}${suffix}`;
    return { name: this.fit(label, MAX_CHOICE_NAME_LENGTH), value };
  }

  /**
   * Cuts text to `limit` from the end, marking the cut with an ellipsis.
   * Discord may count its limit in UTF-16 units (as the discord.js validators
   * do with `.length`), which is stricter than counting code points, so the
   * text is measured in UTF-16 units and the cut accumulates whole code
   * points, never splitting a surrogate pair.
   */
  private fit(text: string, limit: number): string {
    if (text.length <= limit) {
      return text;
    }
    let kept = '';
    for (const character of text) {
      if (kept.length + character.length > limit - 1) {
        break;
      }
      kept += character;
    }
    return `${kept}${ELLIPSIS}`;
  }
}
