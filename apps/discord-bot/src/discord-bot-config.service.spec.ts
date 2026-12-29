import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { DiscordBotConfigService } from './discord-bot-config.service';

describe('DiscordBotConfigService', () => {
  let service: DiscordBotConfigService;
  let configService: MockProxy<ConfigService>;

  beforeEach(async () => {
    configService = mock<ConfigService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        DiscordBotConfigService,
        { provide: ConfigService, useValue: configService },
      ],
    }).compile();
    service = moduleRef.get(DiscordBotConfigService);
  });

  it('returns the configured database URL', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'DATABASE_URL' ? 'postgres://x' : undefined,
    );
    expect(service.getDatabaseUrl()).toBe('postgres://x');
    expect(configService.get).toHaveBeenCalledWith('DATABASE_URL');
  });

  it('throws when the database URL is not configured', () => {
    vi.mocked(configService.get).mockReturnValue(undefined);
    expect(() => service.getDatabaseUrl()).toThrow(
      'DATABASE_URL is not configured',
    );
    expect(configService.get).toHaveBeenCalledWith('DATABASE_URL');
  });

  it('returns the configured Discord bot token', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'DISCORD_BOT_TOKEN' ? 'tkn' : undefined,
    );
    expect(service.getDiscordBotToken()).toBe('tkn');
    expect(configService.get).toHaveBeenCalledWith('DISCORD_BOT_TOKEN');
  });

  it('throws when the Discord bot token is not configured', () => {
    vi.mocked(configService.get).mockReturnValue(undefined);
    expect(() => service.getDiscordBotToken()).toThrow(
      'DISCORD_BOT_TOKEN is not configured',
    );
    expect(configService.get).toHaveBeenCalledWith('DISCORD_BOT_TOKEN');
  });

  it('returns the configured debug channel', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'DEBUG_DISCORD_CHANNEL_ID' ? '42' : undefined,
    );
    expect(service.getDebugDiscordChannelId()).toBe('42');
    expect(configService.get).toHaveBeenCalledWith('DEBUG_DISCORD_CHANNEL_ID');
  });

  it.each([undefined, ''])(
    'throws when the debug channel is not configured (%j)',
    (value) => {
      vi.mocked(configService.get).mockReturnValue(value);
      expect(() => service.getDebugDiscordChannelId()).toThrow(
        'DEBUG_DISCORD_CHANNEL_ID is not configured',
      );
    },
  );

  it('returns the configured random insights cron expression', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'RANDOM_INSIGHTS_CRON' ? '0 * * * *' : undefined,
    );
    expect(service.getRandomInsightsCron()).toBe('0 * * * *');
    expect(configService.get).toHaveBeenCalledWith('RANDOM_INSIGHTS_CRON');
  });

  it('throws when the random insights cron expression is not configured', () => {
    vi.mocked(configService.get).mockReturnValue(undefined);
    expect(() => service.getRandomInsightsCron()).toThrow(
      'RANDOM_INSIGHTS_CRON is not configured',
    );
  });

  it('returns the configured random insights channel', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'RANDOM_INSIGHTS_DISCORD_CHANNEL_ID' ? '99' : undefined,
    );
    expect(service.getRandomInsightsDiscordChannelId()).toBe('99');
    expect(configService.get).toHaveBeenCalledWith(
      'RANDOM_INSIGHTS_DISCORD_CHANNEL_ID',
    );
  });

  it('throws when the random insights channel is not configured', () => {
    vi.mocked(configService.get).mockReturnValue(undefined);
    expect(() => service.getRandomInsightsDiscordChannelId()).toThrow(
      'RANDOM_INSIGHTS_DISCORD_CHANNEL_ID is not configured',
    );
  });

  it('returns the filter probability as a number', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'RANDOM_INSIGHTS_FILTER_PROBABILITY' ? '50' : undefined,
    );
    expect(service.getRandomInsightsFilterProbability()).toBe(50);
    expect(configService.get).toHaveBeenCalledWith(
      'RANDOM_INSIGHTS_FILTER_PROBABILITY',
    );
  });

  it('accepts 0 and 100 as filter probabilities', () => {
    vi.mocked(configService.get).mockReturnValue('0');
    expect(service.getRandomInsightsFilterProbability()).toBe(0);
    vi.mocked(configService.get).mockReturnValue('100');
    expect(service.getRandomInsightsFilterProbability()).toBe(100);
  });

  it('throws when the filter probability is not configured', () => {
    vi.mocked(configService.get).mockReturnValue(undefined);
    expect(() => service.getRandomInsightsFilterProbability()).toThrow(
      'RANDOM_INSIGHTS_FILTER_PROBABILITY is not configured',
    );
  });

  it('throws when the filter probability is not an integer', () => {
    vi.mocked(configService.get).mockReturnValue('half');
    expect(() => service.getRandomInsightsFilterProbability()).toThrow(
      'RANDOM_INSIGHTS_FILTER_PROBABILITY must be an integer between 0 and 100',
    );
    vi.mocked(configService.get).mockReturnValue('12.5');
    expect(() => service.getRandomInsightsFilterProbability()).toThrow(
      'RANDOM_INSIGHTS_FILTER_PROBABILITY must be an integer between 0 and 100',
    );
  });

  it('throws when the filter probability is out of range', () => {
    vi.mocked(configService.get).mockReturnValue('101');
    expect(() => service.getRandomInsightsFilterProbability()).toThrow(
      'RANDOM_INSIGHTS_FILTER_PROBABILITY must be an integer between 0 and 100',
    );
    vi.mocked(configService.get).mockReturnValue('-1');
    expect(() => service.getRandomInsightsFilterProbability()).toThrow(
      'RANDOM_INSIGHTS_FILTER_PROBABILITY must be an integer between 0 and 100',
    );
  });

  it('returns the current-era filter probability as a number', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'RANDOM_INSIGHTS_FILTER_CURRENT_ERA_PROBABILITY'
        ? '75'
        : undefined,
    );
    expect(service.getRandomInsightsFilterCurrentEraProbability()).toBe(75);
    expect(configService.get).toHaveBeenCalledWith(
      'RANDOM_INSIGHTS_FILTER_CURRENT_ERA_PROBABILITY',
    );
  });

  it('throws when the current-era filter probability is not configured', () => {
    vi.mocked(configService.get).mockReturnValue(undefined);
    expect(() =>
      service.getRandomInsightsFilterCurrentEraProbability(),
    ).toThrow(
      'RANDOM_INSIGHTS_FILTER_CURRENT_ERA_PROBABILITY is not configured',
    );
  });

  it('throws when the current-era filter probability is out of range', () => {
    vi.mocked(configService.get).mockReturnValue('200');
    expect(() =>
      service.getRandomInsightsFilterCurrentEraProbability(),
    ).toThrow(
      'RANDOM_INSIGHTS_FILTER_CURRENT_ERA_PROBABILITY must be an integer between 0 and 100',
    );
  });

  it('returns the configured port as a number', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'PORT' ? '4000' : undefined,
    );
    expect(service.getPort()).toBe(4000);
    expect(configService.get).toHaveBeenCalledWith('PORT');
  });

  it('defaults to port 3000 when not configured', () => {
    vi.mocked(configService.get).mockReturnValue(undefined);
    expect(service.getPort()).toBe(3000);
    expect(configService.get).toHaveBeenCalledWith('PORT');
  });

  it('enables the standby startup message when the toggle is unset', () => {
    vi.mocked(configService.get).mockReturnValue(undefined);
    expect(service.getStandbyStartupMessageEnabled()).toBe(true);
    expect(configService.get).toHaveBeenCalledWith(
      'STANDBY_STARTUP_MESSAGE_ENABLED',
    );
  });

  it('enables the standby startup message when the toggle is "true"', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'STANDBY_STARTUP_MESSAGE_ENABLED' ? 'true' : undefined,
    );
    expect(service.getStandbyStartupMessageEnabled()).toBe(true);
    expect(configService.get).toHaveBeenCalledWith(
      'STANDBY_STARTUP_MESSAGE_ENABLED',
    );
  });

  it('disables the standby startup message when the toggle is "false"', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'STANDBY_STARTUP_MESSAGE_ENABLED' ? 'false' : undefined,
    );
    expect(service.getStandbyStartupMessageEnabled()).toBe(false);
    expect(configService.get).toHaveBeenCalledWith(
      'STANDBY_STARTUP_MESSAGE_ENABLED',
    );
  });

  it('reads the standby startup message toggle case-insensitively', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'STANDBY_STARTUP_MESSAGE_ENABLED' ? '  FALSE  ' : undefined,
    );
    expect(service.getStandbyStartupMessageEnabled()).toBe(false);
    expect(configService.get).toHaveBeenCalledWith(
      'STANDBY_STARTUP_MESSAGE_ENABLED',
    );
  });

  it('treats any other standby startup message toggle value as enabled', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'STANDBY_STARTUP_MESSAGE_ENABLED' ? 'yes' : undefined,
    );
    expect(service.getStandbyStartupMessageEnabled()).toBe(true);
    expect(configService.get).toHaveBeenCalledWith(
      'STANDBY_STARTUP_MESSAGE_ENABLED',
    );
  });

  it('returns the configured debug command role id', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'DEBUG_COMMAND_DISCORD_ROLE_ID'
        ? '900000000000000000'
        : undefined,
    );
    expect(service.getDebugCommandDiscordRoleId()).toBe('900000000000000000');
    expect(configService.get).toHaveBeenCalledWith(
      'DEBUG_COMMAND_DISCORD_ROLE_ID',
    );
  });

  it('returns undefined when the debug command role id is not configured', () => {
    vi.mocked(configService.get).mockReturnValue(undefined);
    expect(service.getDebugCommandDiscordRoleId()).toBeUndefined();
  });

  it('treats an empty debug command role id as not configured', () => {
    vi.mocked(configService.get).mockReturnValue('');
    expect(service.getDebugCommandDiscordRoleId()).toBeUndefined();
  });

  it('returns the configured TP feed source channel', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'TP_FEED_SOURCE_DISCORD_CHANNEL_ID'
        ? '910000000000000000'
        : undefined,
    );
    expect(service.getTpFeedSourceDiscordChannelId()).toBe(
      '910000000000000000',
    );
    expect(configService.get).toHaveBeenCalledWith(
      'TP_FEED_SOURCE_DISCORD_CHANNEL_ID',
    );
  });

  it('returns undefined when the TP feed source channel is not configured', () => {
    vi.mocked(configService.get).mockReturnValue(undefined);
    expect(service.getTpFeedSourceDiscordChannelId()).toBeUndefined();
  });

  it('treats an empty TP feed source channel as not configured', () => {
    vi.mocked(configService.get).mockReturnValue('');
    expect(service.getTpFeedSourceDiscordChannelId()).toBeUndefined();
  });

  it('returns the configured bounties channel id', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'BOUNTIES_DISCORD_CHANNEL_ID' ? '940000000000000000' : undefined,
    );
    expect(service.getBountiesDiscordChannelId()).toBe('940000000000000000');
    expect(configService.get).toHaveBeenCalledWith(
      'BOUNTIES_DISCORD_CHANNEL_ID',
    );
  });

  it('returns undefined when the bounties channel is not configured', () => {
    vi.mocked(configService.get).mockReturnValue(undefined);
    expect(service.getBountiesDiscordChannelId()).toBeUndefined();
  });

  it('treats an empty bounties channel id as not configured', () => {
    vi.mocked(configService.get).mockReturnValue('');
    expect(service.getBountiesDiscordChannelId()).toBeUndefined();
  });

  it('returns the configured nominations channel id', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'NOMINATIONS_DISCORD_CHANNEL_ID'
        ? '950000000000000000'
        : undefined,
    );
    expect(service.getNominationsDiscordChannelId()).toBe('950000000000000000');
  });

  it.each([undefined, ''])(
    'treats a nominations channel id of %j as not configured',
    (value) => {
      vi.mocked(configService.get).mockReturnValue(value);
      expect(service.getNominationsDiscordChannelId()).toBeUndefined();
    },
  );

  it('returns the configured default league name, trimmed', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'DEFAULT_LEAGUE_NAME' ? '  tLoEG ' : undefined,
    );
    expect(service.getDefaultLeagueName()).toBe('tLoEG');
    expect(configService.get).toHaveBeenCalledWith('DEFAULT_LEAGUE_NAME');
  });

  it('returns undefined when the default league is not configured', () => {
    vi.mocked(configService.get).mockReturnValue(undefined);
    expect(service.getDefaultLeagueName()).toBeUndefined();
  });

  it('treats an empty or blank default league name as not configured', () => {
    vi.mocked(configService.get).mockReturnValue('');
    expect(service.getDefaultLeagueName()).toBeUndefined();
    vi.mocked(configService.get).mockReturnValue('   ');
    expect(service.getDefaultLeagueName()).toBeUndefined();
  });

  it.each([
    [undefined, 2],
    ['', 2],
    ['6', 6],
    ['8760', 8760],
  ])('reads a grace period of %j as %i hours', (value, hours) => {
    vi.mocked(configService.get).mockReturnValue(value);
    expect(service.getNominationGracePeriodHours()).toBe(hours);
    expect(configService.get).toHaveBeenCalledWith(
      'NOMINATION_GRACE_PERIOD_HOURS',
    );
  });

  it.each(['0', '-1', '1.5', 'two', ' ', '8761', '1000000000000'])(
    'rejects a grace period of %j',
    (value) => {
      vi.mocked(configService.get).mockReturnValue(value);
      expect(() => service.getNominationGracePeriodHours()).toThrow(
        'NOMINATION_GRACE_PERIOD_HOURS must be a positive whole number of at most 8760',
      );
    },
  );

  it('returns the configured admin command role id', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'ADMIN_COMMAND_DISCORD_ROLE_ID'
        ? '930000000000000000'
        : undefined,
    );
    expect(service.getAdminCommandDiscordRoleId()).toBe('930000000000000000');
    expect(configService.get).toHaveBeenCalledWith(
      'ADMIN_COMMAND_DISCORD_ROLE_ID',
    );
  });

  it('returns undefined when the admin command role id is not configured', () => {
    vi.mocked(configService.get).mockReturnValue(undefined);
    expect(service.getAdminCommandDiscordRoleId()).toBeUndefined();
  });

  it('treats an empty admin command role id as not configured', () => {
    vi.mocked(configService.get).mockReturnValue('');
    expect(service.getAdminCommandDiscordRoleId()).toBeUndefined();
  });

  it('returns the configured TP frontend base URL', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'TP_FRONTEND_BASE_URL'
        ? 'https://tourplay.net/en/blood-bowl/'
        : undefined,
    );
    expect(service.getTpFrontendBaseUrl()).toBe(
      'https://tourplay.net/en/blood-bowl/',
    );
  });

  it('throws when the TP frontend base URL is not configured', () => {
    vi.mocked(configService.get).mockReturnValue(undefined);
    expect(() => service.getTpFrontendBaseUrl()).toThrow(
      'TP_FRONTEND_BASE_URL is not configured',
    );
  });

  it('returns the configured TP backend base URL', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'TP_BACKEND_BASE_URL' ? 'https://tourplay.net/api/' : undefined,
    );
    expect(service.getTpBackendBaseUrl()).toBe('https://tourplay.net/api/');
  });

  it('throws when the TP backend base URL is not configured', () => {
    vi.mocked(configService.get).mockReturnValue(undefined);
    expect(() => service.getTpBackendBaseUrl()).toThrow(
      'TP_BACKEND_BASE_URL is not configured',
    );
  });

  it('reads TP scraping as enabled when set to "true"', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'TP_SCRAPING_ENABLED' ? 'true' : undefined,
    );
    expect(service.getTpScrapingEnabled()).toBe(true);
    expect(configService.get).toHaveBeenCalledWith('TP_SCRAPING_ENABLED');
  });

  it('reads TP scraping as disabled when set to "false"', () => {
    vi.mocked(configService.get).mockImplementation((key: string) =>
      key === 'TP_SCRAPING_ENABLED' ? 'false' : undefined,
    );
    expect(service.getTpScrapingEnabled()).toBe(false);
  });

  it.each([
    [' TRUE ', true],
    ['True', true],
    ['\tfalse\n', false],
    ['FALSE', false],
  ])(
    'accepts TP scraping value %j, ignoring case and surrounding whitespace',
    (value, expected) => {
      vi.mocked(configService.get).mockReturnValue(value);
      expect(service.getTpScrapingEnabled()).toBe(expected);
    },
  );

  it('throws when TP scraping enabled is not configured', () => {
    vi.mocked(configService.get).mockReturnValue(undefined);
    expect(() => service.getTpScrapingEnabled()).toThrow(
      'TP_SCRAPING_ENABLED is not configured',
    );
  });

  it('throws when TP scraping enabled is an empty string', () => {
    vi.mocked(configService.get).mockReturnValue('');
    expect(() => service.getTpScrapingEnabled()).toThrow(
      'TP_SCRAPING_ENABLED is not configured',
    );
  });

  it.each(['yes', '1', '0', 'on', 'off', 'truee', '   '])(
    'throws for TP scraping enabled value %j',
    (value) => {
      vi.mocked(configService.get).mockReturnValue(value);
      expect(() => service.getTpScrapingEnabled()).toThrow(
        'TP_SCRAPING_ENABLED must be "true" or "false"',
      );
    },
  );

  describe.each([
    ['NOMINATION_VOTING_PERIOD_HOURS', 'getNominationVotingPeriodHours'],
    ['NOMINATION_REVOTE_PERIOD_HOURS', 'getNominationRevotePeriodHours'],
  ] as const)('%s', (key, getter) => {
    it.each([
      [undefined, 24],
      ['', 24],
      ['1', 1],
      ['8760', 8760],
    ])('reads %j as %i hours', (value, hours) => {
      vi.mocked(configService.get).mockReturnValue(value);
      expect(service[getter]()).toBe(hours);
      expect(configService.get).toHaveBeenCalledWith(key);
    });

    it.each(['0', '-1', '1.5', 'two', '8761'])('rejects %j', (value) => {
      vi.mocked(configService.get).mockReturnValue(value);
      expect(() => service[getter]()).toThrow(
        `${key} must be a positive whole number of at most 8760`,
      );
    });
  });

  it.each([
    ['940000000000000000', '940000000000000000'],
    ['', undefined],
    [undefined, undefined],
  ])('reads the voter role %j as %j', (value, role) => {
    vi.mocked(configService.get).mockReturnValue(value);
    expect(service.getNominationVoterDiscordRoleId()).toBe(role);
    expect(configService.get).toHaveBeenCalledWith(
      'NOMINATION_VOTER_DISCORD_ROLE_ID',
    );
  });
});
