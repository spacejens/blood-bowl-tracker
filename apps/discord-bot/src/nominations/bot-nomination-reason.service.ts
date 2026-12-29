import type { MatchFeat } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';

import { NominationTextService } from './nomination-text.service';

/** Says why the bot nominates a player. Pure formatting. */
@Injectable()
export class BotNominationReasonService {
  constructor(private readonly text: NominationTextService) {}

  /** All the feats in one sentence. `feats` is not empty. */
  reason(feats: readonly MatchFeat[]): string {
    const sentence = feats.map((feat) => this.phrase(feat)).join('; ');
    return this.text.cutReason(
      `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`,
    );
  }

  private phrase(feat: MatchFeat): string {
    switch (feat.kind) {
      case 'carried_the_win':
        return `earned all ${feat.spp} non-MVP SPP of the winning team`;
      case 'big_haul':
        return `earned ${feat.spp} SPP`;
      case 'touchdowns':
        return `scored ${feat.count} touchdowns`;
      case 'casualties':
        return `caused ${feat.count} casualties`;
      case 'kills':
        return `killed ${feat.count} opponents`;
      case 'all_rounder':
        return 'scored a touchdown, completed a pass and caused a casualty';
      case 'interception_and_touchdown':
        return 'made an interception and scored a touchdown';
      case 'died_a_hero':
        return `died after earning ${feat.spp} SPP`;
      case 'veteran_slayer':
        return `killed ${feat.victimName}, who had earned ${feat.careerSpp} SPP`;
      case 'star_slayer':
        return `killed star player ${feat.victimName}`;
    }
  }
}
