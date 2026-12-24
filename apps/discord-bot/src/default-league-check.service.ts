import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { DiscordBotConfigService } from './discord-bot-config.service';
import { DEFAULT_LEAGUE_NOT_FOUND_MESSAGE } from './error-messages';
import { DefaultLeagueService } from './insights/default-league.service';
import { StartupNotifierService } from './startup-notifier.service';

const SETTING = 'DEFAULT_LEAGUE_NAME';

/**
 * Checks the configured default league once, when this machine becomes
 * active, so a `DEFAULT_LEAGUE_NAME` that matches no league is reported in
 * the startup channel instead of silently widening every unscoped insight to
 * all leagues. `DefaultLeagueService` already logs the warning; this only
 * adds the post. The bot keeps running either way.
 *
 * Registered in `AppModule` next to `StartupNotifierService` and
 * `LeaderElectionService`, which it is used with.
 */
@Injectable()
export class DefaultLeagueCheckService {
  private readonly logger = new Logger(DefaultLeagueCheckService.name);

  constructor(
    private readonly config: DiscordBotConfigService,
    private readonly defaultLeague: DefaultLeagueService,
    private readonly startupNotifier: StartupNotifierService,
    private readonly errorLog: ErrorLogService,
  ) {}

  /**
   * Never rejects: a failure of the check, or of posting what it found, is
   * logged under its own message and swallowed.
   */
  async check(): Promise<void> {
    let missingName: string;
    try {
      const name = this.config.getDefaultLeagueName();
      if (name === undefined) {
        return;
      }
      const league = await this.defaultLeague.resolve();
      if (league !== undefined) {
        this.logger.log(`Default league is ${league.name} (id ${league.id})`);
        return;
      }
      missingName = name;
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        'Failed to check the default league',
        error,
      );
      return;
    }
    await this.report(`"${missingName}": ${DEFAULT_LEAGUE_NOT_FOUND_MESSAGE}`);
  }

  private async report(detail: string): Promise<void> {
    try {
      await this.startupNotifier.postConfigurationProblem(SETTING, detail);
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        'Failed to post the default league problem to the startup channel',
        error,
      );
    }
  }
}
