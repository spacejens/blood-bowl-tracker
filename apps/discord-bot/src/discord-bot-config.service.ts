import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class DiscordBotConfigService {
  constructor(private readonly configService: ConfigService) {}

  getDatabaseUrl(): string {
    return this.getRequired('DATABASE_URL');
  }

  getDiscordBotToken(): string {
    return this.getRequired('DISCORD_BOT_TOKEN');
  }

  getStartupMessageDiscordChannelId(): string {
    return this.getRequired('STARTUP_MESSAGE_DISCORD_CHANNEL_ID');
  }

  /**
   * Whether the standby machine announces itself on startup. Optional and
   * default-on; setting it to "false" silences the standby's boot message in
   * environments that restart often, where it is pure noise. Only an explicit
   * "false" disables it, so an unset or unrecognised value never silently
   * turns the announcement off. Unlike the
   * getters above it never throws: there is nothing to fail fast about when
   * the variable is genuinely optional.
   */
  getStandbyStartupMessageEnabled(): boolean {
    const value = this.configService.get<string>(
      'STANDBY_STARTUP_MESSAGE_ENABLED',
    );
    if (!value) return true;
    return value.trim().toLowerCase() !== 'false';
  }

  /**
   * Discord role id whose members may run slash commands restricted to the
   * `debug` role. Optional: unset or empty means no role check is applied and
   * those commands behave like any other. Like the getter above it never
   * throws — there is nothing to fail fast about when the variable is
   * genuinely optional.
   */
  getDebugCommandDiscordRoleId(): string | undefined {
    return (
      this.configService.get<string>('DEBUG_COMMAND_DISCORD_ROLE_ID') ||
      undefined
    );
  }

  /**
   * Discord role id whose members may run slash commands restricted to the
   * `admin` role (league-administrator commands such as `/importtp`).
   * Optional and independent of the debug role: unset or empty means no role
   * check is applied to those commands. Never throws, for the same reason as
   * the getter above.
   */
  getAdminCommandDiscordRoleId(): string | undefined {
    return (
      this.configService.get<string>('ADMIN_COMMAND_DISCORD_ROLE_ID') ||
      undefined
    );
  }

  /** TP's frontend base URL, with a trailing slash. */
  getTpFrontendBaseUrl(): string {
    return this.getRequired('TP_FRONTEND_BASE_URL');
  }

  /** TP's backend API base URL, with a trailing slash. */
  getTpBackendBaseUrl(): string {
    return this.getRequired('TP_BACKEND_BASE_URL');
  }

  /**
   * Master switch for all TP scraping and importing. Mandatory: only "true"
   * or "false" (case-insensitive, surrounding whitespace ignored) are
   * accepted, and anything else — including an unset or empty value — throws,
   * so a typo can never silently turn TP traffic on or off. When false the
   * bot sends no request to TP: `/importtp` refuses, and the TP feed parses
   * and echoes notifications but imports nothing.
   */
  getTpScrapingEnabled(): boolean {
    const value = this.getRequired('TP_SCRAPING_ENABLED').trim().toLowerCase();
    if (value === 'true') return true;
    if (value === 'false') return false;
    throw new Error('TP_SCRAPING_ENABLED must be "true" or "false"');
  }

  /**
   * Discord channel id the TP notification feed listens to. Optional: unset or
   * empty turns the whole feature off — the listener never registers a message
   * handler at all, so nothing is parsed and nothing is logged. Like the
   * getters above it never throws, because there is nothing to fail fast about
   * when the variable is genuinely optional.
   */
  getTpFeedSourceDiscordChannelId(): string | undefined {
    return (
      this.configService.get<string>('TP_FEED_SOURCE_DISCORD_CHANNEL_ID') ||
      undefined
    );
  }

  /**
   * Discord channel id for TP diagnostics: each parsed notification as one line
   * of plain text, failed imports, TP block and resume notices, imports
   * interrupted by a shutdown, and player status conflicts. Optional, and
   * independent of the source channel: unset
   * leaves the listener running — messages are still parsed and drift warnings
   * are still logged — but nothing is posted anywhere.
   */
  getTpFeedDebugDiscordChannelId(): string | undefined {
    return (
      this.configService.get<string>('TP_FEED_DEBUG_DISCORD_CHANNEL_ID') ||
      undefined
    );
  }

  /**
   * Discord channel id bounties are announced in. Optional: unset or empty
   * turns announcements off, while the bounty commands keep working. Never
   * throws, like the other optional channel getters.
   */
  getBountiesDiscordChannelId(): string | undefined {
    return (
      this.configService.get<string>('BOUNTIES_DISCORD_CHANNEL_ID') || undefined
    );
  }

  /**
   * Discord channel id poison game events are reported to. Optional: unset or
   * empty logs them only.
   */
  getGameEventsDebugDiscordChannelId(): string | undefined {
    return (
      this.configService.get<string>('GAME_EVENTS_DEBUG_DISCORD_CHANNEL_ID') ||
      undefined
    );
  }

  /**
   * Name of the league that otherwise-unscoped insights are narrowed to.
   * Optional: unset, empty or blank turns the default off and every unscoped
   * insight covers all leagues. Never throws, like the other optional
   * getters; whether the name matches a league is checked where it is used.
   */
  getDefaultLeagueName(): string | undefined {
    return (
      this.configService.get<string>('DEFAULT_LEAGUE_NAME')?.trim() || undefined
    );
  }

  getRandomInsightsCron(): string {
    return this.getRequired('RANDOM_INSIGHTS_CRON');
  }

  getRandomInsightsDiscordChannelId(): string {
    return this.getRequired('RANDOM_INSIGHTS_DISCORD_CHANNEL_ID');
  }

  getRandomInsightsFilterProbability(): number {
    return this.getRequiredPercent('RANDOM_INSIGHTS_FILTER_PROBABILITY');
  }

  getRandomInsightsFilterCurrentEraProbability(): number {
    return this.getRequiredPercent(
      'RANDOM_INSIGHTS_FILTER_CURRENT_ERA_PROBABILITY',
    );
  }

  getPort(): number {
    const port = this.configService.get<string>('PORT');
    return port ? Number(port) : 3000;
  }

  private getRequired(key: string): string {
    const value = this.configService.get<string>(key);
    if (!value) {
      throw new Error(`${key} is not configured`);
    }
    return value;
  }

  /** An integer percentage (0-100); anything else fails fast at startup. */
  private getRequiredPercent(key: string): number {
    const value = Number(this.getRequired(key));
    if (!Number.isInteger(value) || value < 0 || value > 100) {
      throw new Error(`${key} must be an integer between 0 and 100`);
    }
    return value;
  }
}
