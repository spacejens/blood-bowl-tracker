import { LeaguesQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable, Logger } from '@nestjs/common';

import { DiscordBotConfigService } from '../discord-bot-config.service';

/**
 * The league named by `DEFAULT_LEAGUE_NAME`, which otherwise-unscoped
 * insights are narrowed to. Looked up on every call, with no cache, so a
 * league imported after startup is picked up without a restart. A configured
 * name that matches no league falls back to all leagues (with a warning),
 * never to an error reply.
 */
@Injectable()
export class DefaultLeagueService {
  private readonly logger = new Logger(DefaultLeagueService.name);

  constructor(
    private readonly config: DiscordBotConfigService,
    private readonly leaguesQueries: LeaguesQueriesService,
  ) {}

  async resolve(): Promise<{ id: number; name: string } | undefined> {
    const name = this.config.getDefaultLeagueName();
    if (name === undefined) {
      return undefined;
    }
    const league = await this.leaguesQueries.findByName(name);
    if (league === undefined) {
      this.logger.warn(
        `DEFAULT_LEAGUE_NAME "${name}" matches no league; covering all leagues`,
      );
    }
    return league;
  }
}
