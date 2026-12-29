import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** The grace period's length when the variable is not set. */
const DEFAULT_NOMINATION_GRACE_PERIOD_HOURS = 2;
/** How long a Season MVP voting round lasts when the variable is not set. */
const DEFAULT_NOMINATION_VOTING_PERIOD_HOURS = 24;
/** How long a re-vote between tied players lasts when the variable is not set. */
const DEFAULT_NOMINATION_REVOTE_PERIOD_HOURS = 24;
/** One year; a far larger number would put the deadline past any valid date. */
const MAX_NOMINATION_PERIOD_HOURS = 8760;

@Injectable()
export class DiscordBotConfigService {
  constructor(private readonly configService: ConfigService) {}

  getDatabaseUrl(): string {
    return this.getRequired('DATABASE_URL');
  }

  getDiscordBotToken(): string {
    return this.getRequired('DISCORD_BOT_TOKEN');
  }

  /**
   * Discord channel id for every developer-facing message the bot posts, such
   * as startup messages, configuration problems and TP feed diagnostics.
   * Required, so a new kind of debug message needs no setting of its own.
   */
  getDebugDiscordChannelId(): string {
    return this.getRequired('DEBUG_DISCORD_CHANNEL_ID');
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
    return this.getOptional('DEBUG_COMMAND_DISCORD_ROLE_ID');
  }

  /**
   * Discord role id whose members may run slash commands restricted to the
   * `admin` role (league-administrator commands such as `/importtp`).
   * Optional and independent of the debug role: unset or empty means no role
   * check is applied to those commands. Never throws, for the same reason as
   * the getter above.
   */
  getAdminCommandDiscordRoleId(): string | undefined {
    return this.getOptional('ADMIN_COMMAND_DISCORD_ROLE_ID');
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
    return this.getOptional('TP_FEED_SOURCE_DISCORD_CHANNEL_ID');
  }

  /**
   * Discord channel id bounties are announced in. Optional: unset or empty
   * turns announcements off, while the bounty commands keep working. Never
   * throws, like the other optional channel getters.
   */
  getBountiesDiscordChannelId(): string | undefined {
    return this.getOptional('BOUNTIES_DISCORD_CHANNEL_ID');
  }

  /**
   * Discord channel id nominations are announced and posted in. Optional:
   * unset or empty turns posting off, while nominations are still recorded.
   * Never throws, like the other optional channel getters.
   */
  getNominationsDiscordChannelId(): string | undefined {
    return this.getOptional('NOMINATIONS_DISCORD_CHANNEL_ID');
  }

  /**
   * Name of the league that otherwise-unscoped insights are narrowed to.
   * Optional: unset, empty or blank turns the default off and every unscoped
   * insight covers all leagues. Never throws, like the other optional
   * getters; whether the name matches a league is checked where it is used.
   */
  getDefaultLeagueName(): string | undefined {
    const name = this.getOptional('DEFAULT_LEAGUE_NAME')?.trim();
    return name === '' ? undefined : name;
  }

  /**
   * How many hours nominations stay allowed once a competition's deciding
   * matches are played. Optional, 2 by default; anything but a positive whole
   * number of at most 8760 (one year) throws. A grace period already running
   * keeps its stored deadline.
   */
  getNominationGracePeriodHours(): number {
    return this.getPeriodHours(
      'NOMINATION_GRACE_PERIOD_HOURS',
      DEFAULT_NOMINATION_GRACE_PERIOD_HOURS,
    );
  }

  /**
   * How many hours people can vote for a Season MVP. Optional, 24 by default,
   * and validated like the grace period. A round already running keeps its
   * stored deadline.
   */
  getNominationVotingPeriodHours(): number {
    return this.getPeriodHours(
      'NOMINATION_VOTING_PERIOD_HOURS',
      DEFAULT_NOMINATION_VOTING_PERIOD_HOURS,
    );
  }

  /** The same for a re-vote between tied players. */
  getNominationRevotePeriodHours(): number {
    return this.getPeriodHours(
      'NOMINATION_REVOTE_PERIOD_HOURS',
      DEFAULT_NOMINATION_REVOTE_PERIOD_HOURS,
    );
  }

  /**
   * Discord role id whose members may vote for a Season MVP. Optional: unset
   * or empty opens voting to everyone who can see the ballot, which is a
   * choice a league can make and nothing to warn about.
   */
  getNominationVoterDiscordRoleId(): string | undefined {
    return this.getOptional('NOMINATION_VOTER_DISCORD_ROLE_ID');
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

  /** The variable's value, or `undefined` when it is unset or empty. */
  private getOptional(key: string): string | undefined {
    const value = this.configService.get<string>(key);
    return value === '' ? undefined : value;
  }

  /**
   * A period length in hours, or the default when the variable is unset or
   * empty; anything but a positive whole number of at most 8760 throws.
   */
  private getPeriodHours(key: string, defaultHours: number): number {
    const value = this.getOptional(key);
    if (value === undefined) {
      return defaultHours;
    }
    const hours = Number(value);
    if (
      !Number.isSafeInteger(hours) ||
      hours < 1 ||
      hours > MAX_NOMINATION_PERIOD_HOURS
    ) {
      throw new Error(
        `${key} must be a positive whole number of at most ${MAX_NOMINATION_PERIOD_HOURS}`,
      );
    }
    return hours;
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
