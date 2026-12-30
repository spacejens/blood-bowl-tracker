import type { ActionType } from '@blood-bowl-tracker/domain-enums';
import type { SeasonLeaderCategory } from '@blood-bowl-tracker/game-data';
import { Injectable } from '@nestjs/common';

import { NominationTextService } from './nomination-text.service';

/** What the events of an action type are called, for those with a word. */
const EVENT_NOUNS: Readonly<Partial<Record<ActionType, string>>> = {
  touchdown: 'touchdowns',
  completion: 'completions',
  foul: 'fouls',
  casualty: 'casualties',
  death: 'kills',
};

/** The action types a rule counting casualties may list. */
const CASUALTY_ACTION_TYPES: ReadonlySet<ActionType> = new Set([
  'casualty',
  'badly_hurt',
  'serious_injury',
  'death',
]);

/** Says what a player leads a competition in. Pure formatting. */
@Injectable()
export class SeasonLeaderReasonService {
  constructor(private readonly text: NominationTextService) {}

  /** All the categories in one sentence. `categories` is not empty. */
  reason(categories: readonly SeasonLeaderCategory[]): string {
    const led = categories.map(
      (category) => `${this.label(category)} (${category.figure})`,
    );
    return this.text.cutReason(`Season leader: ${led.join(', ')}.`);
  }

  /**
   * What is counted, or the trophy's name when the rule is not a plain one or
   * there is no word for what it counts, since a word would then claim more
   * than the figure covers.
   */
  private label(category: SeasonLeaderCategory): string {
    const { kind, types, trophyName } = category;
    if (!this.isPlain(category)) {
      return trophyName;
    }
    if (kind === 'max_spp_sum') {
      return types.actionTypes.length === 0 ? 'most SPP' : trophyName;
    }
    const counted = this.countedType(types.actionTypes);
    const noun = counted === undefined ? undefined : EVENT_NOUNS[counted];
    return noun === undefined ? trophyName : `most ${noun}`;
  }

  /**
   * Whether the rule counts what players of any position did, needing no
   * consequence and leaving nothing out.
   */
  private isPlain({
    role,
    restrictsPositions,
    types,
    excludedTypes,
  }: SeasonLeaderCategory): boolean {
    return (
      role === 'acting' &&
      !restrictsPositions &&
      types.consequenceTypes.length === 0 &&
      excludedTypes.actionTypes.length === 0 &&
      excludedTypes.consequenceTypes.length === 0
    );
  }

  /**
   * The one action type that names what is counted. A casualty rule lists the
   * injury severities next to `casualty` itself.
   */
  private countedType(
    actionTypes: readonly ActionType[],
  ): ActionType | undefined {
    if (
      actionTypes.includes('casualty') &&
      actionTypes.every((type) => CASUALTY_ACTION_TYPES.has(type))
    ) {
      return 'casualty';
    }
    return actionTypes.length === 1 ? actionTypes.at(0) : undefined;
  }
}
