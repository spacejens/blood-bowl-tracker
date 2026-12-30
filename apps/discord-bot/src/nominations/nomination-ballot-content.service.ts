import type { VotingRound } from '@blood-bowl-tracker/game-data';
import { NominationVoteTallyService } from '@blood-bowl-tracker/game-data';
import {
  NominationsQueriesService,
  PlayerContextNamesService,
} from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';

import type { BallotContent } from './nomination-ballot-message.service';
import { NominationTextService } from './nomination-text.service';

/** Reads who can be voted for in a round and why they were nominated. */
@Injectable()
export class NominationBallotContentService {
  constructor(
    private readonly tally: NominationVoteTallyService,
    private readonly nominations: NominationsQueriesService,
    private readonly playerContext: PlayerContextNamesService,
    private readonly text: NominationTextService,
  ) {}

  async read({
    competitionId,
    round,
    competitionName,
  }: VotingRound & { competitionName: string }): Promise<BallotContent> {
    const candidates = await this.tally.candidates(competitionId, round);
    const nominations = Map.groupBy(
      await this.nominations.listByCompetition(competitionId),
      (nomination) => nomination.playerId,
    );
    const context = await this.playerContext.getPlayerContextNamesByIds(
      candidates.map((candidate) => candidate.playerId),
    );
    return {
      competitionId,
      round,
      competitionName,
      candidates: candidates.map(({ playerId, playerName }) => {
        const names = context.get(playerId);
        return {
          playerName,
          context: names && this.text.playerContext(names),
          nominations: nominations.get(playerId) ?? [],
        };
      }),
    };
  }
}
