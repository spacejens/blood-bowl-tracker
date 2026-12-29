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

  /** What is counted, or the trophy's name when there is no word for it. */
  private label({ kind, types, trophyName }: SeasonLeaderCategory): string {
    if (kind === 'max_spp_sum') {
      return 'most SPP';
    }
    const counted = this.countedType(types);
    const noun = counted === undefined ? undefined : EVENT_NOUNS[counted];
    return noun === undefined ? trophyName : `most ${noun}`;
  }

  /**
   * The one action type that names what is counted. A casualty rule lists the
   * injury severities next to `casualty` itself.
   */
  private countedType({
    actionTypes,
    consequenceTypes,
  }: SeasonLeaderCategory['types']): ActionType | undefined {
    if (consequenceTypes.length > 0) {
      return undefined;
    }
    if (actionTypes.includes('casualty')) {
      return 'casualty';
    }
    return actionTypes.length === 1 ? actionTypes.at(0) : undefined;
  }
}
