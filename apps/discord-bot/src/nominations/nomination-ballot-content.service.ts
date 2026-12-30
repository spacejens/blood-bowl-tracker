import type { VotingRound } from '@blood-bowl-tracker/game-data';
import { NominationVoteTallyService } from '@blood-bowl-tracker/game-data';
import type { NominationDetail } from '@blood-bowl-tracker/game-data-queries';
import {
  NominationsQueriesService,
  PlayerContextNamesService,
} from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';

import { TpLinksService } from '../tp-links/tp-links.service';
import type {
  BallotCandidate,
  BallotNomination,
} from './nomination-ballot-layout.service';
import type { BallotContent } from './nomination-ballot-message.service';
import { NominationTextService } from './nomination-text.service';
import { PlayerRosterUrlsService } from './player-roster-urls.service';

/**
 * Reads who can be voted for in a round, why they were nominated, and where
 * the players and matches are in TP. A TP lookup that fails is logged and
 * leaves out only its own link.
 */
@Injectable()
export class NominationBallotContentService {
  constructor(
    private readonly tally: NominationVoteTallyService,
    private readonly nominations: NominationsQueriesService,
    private readonly playerContext: PlayerContextNamesService,
    private readonly text: NominationTextService,
    private readonly playerRosterUrls: PlayerRosterUrlsService,
    private readonly tpLinks: TpLinksService,
  ) {}

  async read({
    competitionId,
    round,
    competitionName,
  }: VotingRound & { competitionName: string }): Promise<BallotContent> {
    const voteable = await this.tally.candidates(competitionId, round);
    const nominations = Map.groupBy(
      await this.nominations.listByCompetition(competitionId),
      (nomination) => nomination.playerId,
    );
    const context = await this.playerContext.getPlayerContextNamesByIds(
      voteable.map((candidate) => candidate.playerId),
    );
    // One lookup at a time: a ballot can have many, and starting them all at
    // once would take every connection of the database pool.
    const matchUrls = new Map<number, string | undefined>();
    const candidates: BallotCandidate[] = [];
    for (const { playerId, playerName } of voteable) {
      const names = context.get(playerId);
      const rosterUrls = await this.playerRosterUrls.forPlayer(playerId);
      const linked: BallotNomination[] = [];
      for (const nomination of nominations.get(playerId) ?? []) {
        linked.push({
          ...nomination,
          matchUrl: await this.matchUrl(nomination, matchUrls),
        });
      }
      candidates.push({
        playerName,
        context: names && this.text.playerContext(names),
        rosterUrls,
        nominations: linked,
      });
    }
    return { competitionId, round, competitionName, candidates };
  }

  /** The nomination's match page, looked up unless `known` has the answer. */
  private async matchUrl(
    { matchId, competitionId }: NominationDetail,
    known: Map<number, string | undefined>,
  ): Promise<string | undefined> {
    if (matchId === null) {
      return undefined;
    }
    if (!known.has(matchId)) {
      known.set(matchId, await this.tpLinks.matchLink(matchId, competitionId));
    }
    return known.get(matchId);
  }
}
