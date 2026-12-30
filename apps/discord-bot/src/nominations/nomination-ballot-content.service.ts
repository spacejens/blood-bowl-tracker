import type { VotingRound } from '@blood-bowl-tracker/game-data';
import { NominationVoteTallyService } from '@blood-bowl-tracker/game-data';
import type { NominationDetail } from '@blood-bowl-tracker/game-data-queries';
import {
  NominationsQueriesService,
  PlayerContextNamesService,
} from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';

import { TpLinksService } from '../tp-links/tp-links.service';
import type { BallotCandidate } from './nomination-ballot-layout.service';
import type { BallotContent } from './nomination-ballot-message.service';
import { NominationTextService } from './nomination-text.service';
import { PlayerRosterUrlsService } from './player-roster-urls.service';

/** A ballot's content as read just now. */
export interface BallotReading {
  content: BallotContent;
  /** Whether links may be missing because a TP lookup failed. */
  tpLookupFailed: boolean;
}

/**
 * Reads who can be voted for in a round, why they were nominated, and where
 * the players and matches are in TP. A TP lookup that fails is logged and ends
 * the looking up: the ballot goes with the links found until then, so that a
 * slow database does not hold up the announcements.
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
  }: VotingRound & { competitionName: string }): Promise<BallotReading> {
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
    const matches = await this.tpLinks.lookUpMatchLinks(
      this.matchIds(
        voteable.flatMap(({ playerId }) => nominations.get(playerId) ?? []),
      ),
      competitionId,
    );
    let tpLookupFailed = matches.failed;
    const candidates: BallotCandidate[] = [];
    for (const { playerId, playerName } of voteable) {
      const names = context.get(playerId);
      const rosters = tpLookupFailed
        ? undefined
        : await this.playerRosterUrls.forPlayer(playerId);
      tpLookupFailed ||= rosters?.failed === true;
      candidates.push({
        playerName,
        context: names && this.text.playerContext(names),
        rosterUrls: rosters?.links ?? [],
        nominations: (nominations.get(playerId) ?? []).map((nomination) => ({
          ...nomination,
          matchUrl:
            nomination.matchId === null
              ? undefined
              : matches.links.get(nomination.matchId),
        })),
      });
    }
    return {
      content: { competitionId, round, competitionName, candidates },
      tpLookupFailed,
    };
  }

  /** The matches the nominations are about, each once. */
  private matchIds(nominations: readonly NominationDetail[]): number[] {
    return [
      ...new Set(
        nominations
          .map(({ matchId }) => matchId)
          .filter((matchId) => matchId !== null),
      ),
    ];
  }
}
