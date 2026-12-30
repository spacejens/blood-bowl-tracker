import { NOMINATION_VOTE_ROUNDS } from '@blood-bowl-tracker/domain-enums';
import type { VotingRound } from '@blood-bowl-tracker/game-data';
import { Injectable } from '@nestjs/common';

import { OptionIdService } from '../slash-commands/option-id.service';
import {
  VOTE_PAGE_CUSTOM_ID_PREFIX,
  VOTE_PICK_CUSTOM_ID_PREFIX,
} from './nomination-vote-custom-ids';

/** What a voting component's custom id says. */
export interface VoteComponentId {
  round: VotingRound;
  /** The page or menu number; undefined on the Vote button. */
  number: number | undefined;
}

/**
 * The custom ids of the voting components, written and read.
 *
 * Pure over the pure `OptionIdService`, so specs pass both real.
 */
@Injectable()
export class NominationVoteIdsService {
  constructor(private readonly optionId: OptionIdService) {}

  /** A page button; pages count from 1. */
  page({ competitionId, round }: VotingRound, page: number): string {
    return `${VOTE_PAGE_CUSTOM_ID_PREFIX}${competitionId}:${round}:${page}`;
  }

  /** A menu; the number only keeps the ids of one message apart. */
  menu({ competitionId, round }: VotingRound, menu: number): string {
    return `${VOTE_PICK_CUSTOM_ID_PREFIX}${competitionId}:${round}:${menu}`;
  }

  parse(customId: string, prefix: string): VoteComponentId | undefined {
    const [competition = '', name, number = ''] = customId
      .slice(prefix.length)
      .split(':');
    const competitionId = this.optionId.parse(competition);
    const round = NOMINATION_VOTE_ROUNDS.find((known) => known === name);
    return competitionId === undefined || round === undefined
      ? undefined
      : {
          round: { competitionId, round },
          number: this.optionId.parse(number),
        };
  }
}
