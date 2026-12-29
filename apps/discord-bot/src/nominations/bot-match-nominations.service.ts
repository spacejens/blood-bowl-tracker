import { BotIdentityService } from '@blood-bowl-tracker/discord-client';
import { MatchesService } from '@blood-bowl-tracker/game-data';
import { MatchFeatsService } from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { BotNominationReasonService } from './bot-nomination-reason.service';
import { NominationPostsService } from './nomination-posts.service';

/**
 * Nominates, in the bot's own name, the players who did something rare in
 * matches a live import has newly recorded as played. Each match is dealt with
 * once: afterwards its mark is cleared, also when nobody was nominated or its
 * competition takes no nominations, unless the caller says a closed one may
 * still open. One that fails keeps its mark.
 *
 * Call it only once the whole import has finished: the feats read players'
 * career SPP, which an import settles last.
 */
@Injectable()
export class BotMatchNominationsService {
  private readonly logger = new Logger(BotMatchNominationsService.name);

  constructor(
    private readonly feats: MatchFeatsService,
    private readonly matches: MatchesService,
    private readonly posts: NominationPostsService,
    private readonly reasons: BotNominationReasonService,
    private readonly identity: BotIdentityService,
    private readonly errorLog: ErrorLogService,
  ) {}

  /**
   * One match at a time, so posts come in match order. Never rejects.
   * `keepMarkWhenClosed` leaves a match of a closed competition marked, for
   * when opening it failed and a later import may still open it.
   */
  async nominateFrom(
    matchIds: readonly number[],
    { keepMarkWhenClosed }: { keepMarkWhenClosed: boolean },
  ): Promise<void> {
    for (const matchId of matchIds) {
      try {
        const { closed } = await this.nominateForMatch(matchId);
        if (!(closed && keepMarkWhenClosed)) {
          await this.matches.clearAwaitsBotNominations(matchId);
        }
      } catch (error) {
        this.errorLog.logError(
          this.logger,
          `Failed to nominate players for match ${matchId}`,
          error,
        );
      }
    }
  }

  private async nominateForMatch(
    matchId: number,
  ): Promise<{ closed: boolean }> {
    const found = await this.feats.findByMatch(matchId);
    if (found === undefined) {
      return { closed: false };
    }
    for (const { playerId, feats } of found.players) {
      const { outcome } = await this.posts.nominate({
        competitionId: found.competitionId,
        playerId,
        matchId,
        reason: this.reasons.reason(feats),
        nominatorDiscordUserId: this.identity.userId(),
        byBot: true,
      });
      if (outcome === 'closed') {
        return { closed: true };
      }
    }
    return { closed: false };
  }
}
