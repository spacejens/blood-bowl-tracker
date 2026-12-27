import { DiscordClientService } from '@blood-bowl-tracker/discord-client';
import { Test } from '@nestjs/testing';
import type {
  ButtonInteraction,
  ChatInputCommandInteraction,
} from 'discord.js';
import { ApplicationCommandOptionType } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DeepMockProxy } from 'vitest-mock-extended';
import { mockDeep } from 'vitest-mock-extended';

import { ON_THIS_DATE_BUTTON_CUSTOM_ID_PREFIX } from '../deepdive/button-custom-ids';
import {
  INSIGHTS_BUTTON_ERA_NOT_FOUND_MESSAGE,
  ON_THIS_DATE_BUTTON_INVALID_MESSAGE,
  ON_THIS_DATE_INVALID_DATE_MESSAGE,
} from '../error-messages';
import { OnThisDateFactsService } from '../insights/facts/on-this-date.service';
import { DateButtonIdService } from '../shared/date-button-id.service';
import { MonthDayService } from '../shared/month-day.service';
import { InsightsCommandService } from './insights-command.service';
import { OnThisDateCommandService } from './on-this-date-command.service';
import { SlashCommandRegistryService } from './slash-command-registry.service';

function interaction(date: string | null): ChatInputCommandInteraction {
  const mocked = mockDeep<ChatInputCommandInteraction>();
  mocked.options.getString.mockImplementation((name: string) =>
    name === 'date' ? date : null,
  );
  return mocked;
}

function buttonInteraction(customId: string): ButtonInteraction {
  const mocked = mockDeep<ButtonInteraction>();
  Object.defineProperty(mocked, 'customId', { value: customId });
  return mocked;
}

describe('OnThisDateCommandService', () => {
  let service: OnThisDateCommandService;
  let facts: DeepMockProxy<OnThisDateFactsService>;
  let monthDay: DeepMockProxy<MonthDayService>;
  let insightsCommand: DeepMockProxy<InsightsCommandService>;
  let registry: DeepMockProxy<SlashCommandRegistryService>;
  let discordClient: DeepMockProxy<DiscordClientService>;
  let buttonId: DeepMockProxy<DateButtonIdService>;

  beforeEach(async () => {
    facts = mockDeep<OnThisDateFactsService>();
    facts.resolve.mockResolvedValue('rendered insight');

    monthDay = mockDeep<MonthDayService>();
    monthDay.parse.mockReturnValue({ month: 2, day: 29 });
    monthDay.today.mockReturnValue({ month: 6, day: 1 });

    insightsCommand = mockDeep<InsightsCommandService>();
    insightsCommand.buildScopeOptions.mockReturnValue([
      {
        name: 'league',
        description: 'Scope the insight to a single league (optional)',
        type: ApplicationCommandOptionType.String,
        autocomplete: true,
      },
    ]);
    insightsCommand.resolveScopeOptions.mockResolvedValue({
      kind: 'ok',
      resolved: {},
    });
    insightsCommand.toFactScope.mockReturnValue({});
    insightsCommand.applyScopeSuffix.mockImplementation((reply) => reply);
    insightsCommand.autocompleteScopeOption.mockResolvedValue(undefined);

    registry = mockDeep<SlashCommandRegistryService>();

    discordClient = mockDeep<DiscordClientService>();

    buttonId = mockDeep<DateButtonIdService>();
    buttonId.decode.mockReturnValue({
      monthDay: { month: 2, day: 29 },
      scopeToken: undefined,
    });

    insightsCommand.resolveScopeById.mockResolvedValue({
      kind: 'ok',
      resolved: {},
    });

    const moduleRef = await Test.createTestingModule({
      providers: [
        OnThisDateCommandService,
        { provide: OnThisDateFactsService, useValue: facts },
        { provide: MonthDayService, useValue: monthDay },
        { provide: InsightsCommandService, useValue: insightsCommand },
        { provide: SlashCommandRegistryService, useValue: registry },
        { provide: DiscordClientService, useValue: discordClient },
        { provide: DateButtonIdService, useValue: buttonId },
      ],
    }).compile();
    service = moduleRef.get(OnThisDateCommandService);
  });

  it('registers itself on module init', () => {
    service.onModuleInit();

    expect(registry.register).toHaveBeenCalledTimes(1);
    expect(registry.register).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'onthisdate' }),
    );
  });

  it('offers a date option alongside the shared scope options', () => {
    const command = service.buildCommand();

    expect(command.options?.map((option) => option.name)).toEqual([
      'date',
      'league',
    ]);
  });

  it('resolves the named date', async () => {
    const reply = await service.execute(interaction('02-29'));

    expect(reply).toBe('rendered insight');
    expect(monthDay.parse).toHaveBeenCalledWith('02-29');
    expect(facts.resolve).toHaveBeenCalledWith({
      monthDay: { month: 2, day: 29 },
      scope: {},
    });
  });

  it('defaults to today when the option is omitted', async () => {
    await service.execute(interaction(null));

    expect(monthDay.parse).not.toHaveBeenCalled();
    expect(facts.resolve).toHaveBeenCalledWith({
      monthDay: { month: 6, day: 1 },
      scope: {},
    });
  });

  it('rejects an unparseable date instead of falling back to today', async () => {
    monthDay.parse.mockReturnValue(undefined);

    const reply = await service.execute(interaction('not-a-date'));

    expect(reply).toBe(ON_THIS_DATE_INVALID_DATE_MESSAGE);
    expect(facts.resolve).not.toHaveBeenCalled();
    expect(insightsCommand.resolveScopeOptions).not.toHaveBeenCalled();
  });

  it('reports a scope that could not be resolved', async () => {
    insightsCommand.resolveScopeOptions.mockResolvedValue({
      kind: 'error',
      message: 'no such era',
    });

    const reply = await service.execute(interaction('02-29'));

    expect(reply).toBe('no such era');
    expect(facts.resolve).not.toHaveBeenCalled();
  });

  it('passes the resolved scope through and suffixes the reply title', async () => {
    const resolved = {
      era: { id: 7, name: 'Era Seven', startDate: '2020-01-01', endDate: null },
    };
    insightsCommand.resolveScopeOptions.mockResolvedValue({
      kind: 'ok',
      resolved,
    });
    insightsCommand.toFactScope.mockReturnValue({ eraId: 7 });

    const reply = await service.execute(interaction('02-29'));

    expect(facts.resolve).toHaveBeenCalledWith({
      monthDay: { month: 2, day: 29 },
      scope: { eraId: 7 },
    });
    expect(insightsCommand.applyScopeSuffix).toHaveBeenCalledWith(
      'rendered insight',
      resolved,
    );
    expect(reply).toBe('rendered insight');
  });

  it('delegates scope autocomplete', async () => {
    const choices = [{ name: 'Era Seven', value: '7' }];
    insightsCommand.autocompleteScopeOption.mockResolvedValue(choices);

    const result =
      await service.autocomplete(
        mockDeep<Parameters<OnThisDateCommandService['autocomplete']>[0]>(),
      );

    expect(result).toEqual(choices);
  });

  it('offers nothing for the date option, which is free text', async () => {
    const result =
      await service.autocomplete(
        mockDeep<Parameters<OnThisDateCommandService['autocomplete']>[0]>(),
      );

    expect(result).toEqual([]);
  });

  it('registers a button handler for the on-this-date prefix on module init', () => {
    service.onModuleInit();

    expect(discordClient.registerButtonHandler).toHaveBeenCalledWith(
      ON_THIS_DATE_BUTTON_CUSTOM_ID_PREFIX,
      expect.any(Function),
    );
  });

  it('decodes the id part of a button customId, without the prefix', async () => {
    await service.handleDateButton(buttonInteraction('onthisdate:02-29'));

    expect(buttonId.decode).toHaveBeenCalledWith('02-29');
  });

  it('renders an unscoped button through the same reply path as the command', async () => {
    const reply = await service.handleDateButton(
      buttonInteraction('onthisdate:02-29'),
    );

    expect(reply).toBe('rendered insight');
    expect(facts.resolve).toHaveBeenCalledWith({
      monthDay: { month: 2, day: 29 },
      scope: {},
    });
  });

  it('carries a scope from the button into the reply and its title', async () => {
    const resolved = {
      era: {
        id: 12,
        name: 'Era Twelve',
        startDate: '2020-01-01',
        endDate: null,
      },
    };
    buttonId.decode.mockReturnValue({
      monthDay: { month: 2, day: 29 },
      scopeToken: { kind: 'era', id: 12 },
    });
    insightsCommand.resolveScopeById.mockResolvedValue({
      kind: 'ok',
      resolved,
    });
    insightsCommand.toFactScope.mockReturnValue({ eraId: 12 });

    await service.handleDateButton(
      buttonInteraction('onthisdate:02-29:era:12'),
    );

    expect(insightsCommand.resolveScopeById).toHaveBeenCalledWith({
      kind: 'era',
      id: 12,
    });
    expect(facts.resolve).toHaveBeenCalledWith({
      monthDay: { month: 2, day: 29 },
      scope: { eraId: 12 },
    });
    expect(insightsCommand.applyScopeSuffix).toHaveBeenCalledWith(
      'rendered insight',
      resolved,
    );
  });

  it('reports a scoped entity that no longer exists', async () => {
    buttonId.decode.mockReturnValue({
      monthDay: { month: 2, day: 29 },
      scopeToken: { kind: 'era', id: 12 },
    });
    insightsCommand.resolveScopeById.mockResolvedValue({
      kind: 'error',
      message: INSIGHTS_BUTTON_ERA_NOT_FOUND_MESSAGE,
    });

    const reply = await service.handleDateButton(
      buttonInteraction('onthisdate:02-29:era:12'),
    );

    expect(reply).toBe(INSIGHTS_BUTTON_ERA_NOT_FOUND_MESSAGE);
    expect(facts.resolve).not.toHaveBeenCalled();
  });

  it('answers with the unreadable-button message on an undecodable customId', async () => {
    buttonId.decode.mockReturnValue(undefined);

    const reply = await service.handleDateButton(
      buttonInteraction('onthisdate:nonsense'),
    );

    expect(reply).toBe(ON_THIS_DATE_BUTTON_INVALID_MESSAGE);
    expect(insightsCommand.resolveScopeById).not.toHaveBeenCalled();
    expect(facts.resolve).not.toHaveBeenCalled();
  });
});
