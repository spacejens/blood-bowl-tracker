import type { InteractionEventRow } from '@blood-bowl-tracker/discord-bot-usage';
import { InteractionEventsQueryService } from '@blood-bowl-tracker/discord-bot-usage';
import { INTERACTION_OUTCOMES } from '@blood-bowl-tracker/domain-enums';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { ChatInputCommandInteraction, User } from 'discord.js';
import { ButtonStyle, ComponentType, MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DeepMockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import { MAX_DESCRIPTION_LENGTH } from '../../description-limits';
import { DEBUG_INTERACTIONS_NO_RESULTS_MESSAGE } from '../../error-messages';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { DebugInteractionRowFormatterService } from './debug-interaction-row-formatter.service';
import {
  DebugInteractionsCommandService,
  MAX_DEBUG_INTERACTIONS,
} from './debug-interactions-command.service';
import { DebugRetriggerButtonsService } from './debug-retrigger-buttons.service';
import { OptionValueResolverService } from './option-value-resolver.service';

const OCCURRED_AT = new Date('2026-09-09T12:00:00.000Z');

function eventRow(
  overrides: Partial<InteractionEventRow> = {},
): InteractionEventRow {
  return {
    id: 1,
    occurredAt: OCCURRED_AT,
    kind: 'command',
    name: 'insights',
    outcome: 'success',
    errorMessage: null,
    username: 'coach42',
    guildName: 'Test League',
    channelName: 'general',
    parameters: [],
    ...overrides,
  };
}

/** A `/debuginteractions` invocation with the given option values. */
function interaction(options: {
  user?: string;
  outcome?: string;
}): ChatInputCommandInteraction {
  const mocked = mockDeep<ChatInputCommandInteraction>();
  mocked.options.getUser.mockImplementation((name: string) =>
    name === 'user' && options.user !== undefined
      ? Object.assign(mock<User>(), { id: options.user })
      : null,
  );
  mocked.options.getString.mockImplementation((name: string) =>
    name === 'outcome' ? (options.outcome ?? null) : null,
  );
  return mocked;
}

describe('DebugInteractionsCommandService', () => {
  let service: DebugInteractionsCommandService;
  let events: DeepMockProxy<InteractionEventsQueryService>;
  let registry: DeepMockProxy<SlashCommandRegistryService>;
  let optionValues: DeepMockProxy<OptionValueResolverService>;

  beforeEach(async () => {
    events = mockDeep<InteractionEventsQueryService>();
    events.listRecent.mockResolvedValue([eventRow()]);
    registry = mockDeep<SlashCommandRegistryService>();
    optionValues = mockDeep<OptionValueResolverService>();
    // Default: pass parameters through unchanged, so tests that do not care
    // about decoration keep asserting on the raw recorded values.
    optionValues.resolveParameters.mockImplementation((parameters) =>
      Promise.resolve(parameters),
    );
    optionValues.resolveComponentParameters.mockImplementation(
      (_prefix, _kind, parameters) => Promise.resolve(parameters),
    );

    const moduleRef = await Test.createTestingModule({
      providers: [
        DebugInteractionsCommandService,
        // Real, per the pure dependency-free formatting service carve-out in
        // CLAUDE.md: mocking it would leave the rendered rows unasserted.
        DebugInteractionRowFormatterService,
        DebugRetriggerButtonsService,
        { provide: InteractionEventsQueryService, useValue: events },
        { provide: SlashCommandRegistryService, useValue: registry },
        { provide: OptionValueResolverService, useValue: optionValues },
      ],
    }).compile();
    service = moduleRef.get(DebugInteractionsCommandService);
  });

  it('registers itself on module init', () => {
    service.onModuleInit();

    expect(registry.register).toHaveBeenCalledTimes(1);
    expect(registry.register).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'debuginteractions' }),
    );
  });

  it('carries the shared debug prefix in its name and description', () => {
    const command = service.buildCommand();

    expect(command.name).toBe('debuginteractions');
    expect(command.description).toBe('Debug: List recent bot interactions');
  });

  it('restricts the command to the debug role', () => {
    expect(service.buildCommand().restrictedRole).toBe('debug');
  });

  it('offers optional user and outcome options', () => {
    const command = service.buildCommand();

    expect(command.options?.map((option) => option.name)).toEqual([
      'user',
      'outcome',
    ]);
    expect(
      command.options?.every(
        (option) => (option as { required?: boolean }).required !== true,
      ),
    ).toBe(true);
  });

  it('offers one outcome choice per INTERACTION_OUTCOMES value, in order', () => {
    const command = service.buildCommand();
    const outcome = command.options?.[1] as {
      choices?: { name: string; value: string }[];
    };

    expect(outcome.choices?.map((choice) => choice.value)).toEqual([
      ...INTERACTION_OUTCOMES,
    ]);
  });

  it('lists unfiltered when the outcome option is not a known outcome', async () => {
    await service.execute(interaction({ outcome: 'timeout' }));

    expect(events.listRecent).toHaveBeenCalledWith({
      discordUserId: undefined,
      outcome: undefined,
      limit: MAX_DEBUG_INTERACTIONS,
    });
  });

  it('offers exactly the two outcome choices', () => {
    const command = service.buildCommand();
    const outcome = command.options?.[1] as {
      choices?: { name: string; value: string }[];
    };

    expect(outcome.choices).toEqual([
      { name: 'Success', value: 'success' },
      { name: 'Failure', value: 'failure' },
    ]);
  });

  it('lists unfiltered when neither option is given', async () => {
    await service.execute(interaction({}));

    expect(events.listRecent).toHaveBeenCalledWith({
      discordUserId: undefined,
      outcome: undefined,
      limit: MAX_DEBUG_INTERACTIONS,
    });
  });

  it('filters to the picked user', async () => {
    await service.execute(interaction({ user: 'u1' }));

    expect(events.listRecent).toHaveBeenCalledWith({
      discordUserId: 'u1',
      outcome: undefined,
      limit: MAX_DEBUG_INTERACTIONS,
    });
  });

  it('filters to the chosen outcome', async () => {
    await service.execute(interaction({ outcome: 'failure' }));

    expect(events.listRecent).toHaveBeenCalledWith({
      discordUserId: undefined,
      outcome: 'failure',
      limit: MAX_DEBUG_INTERACTIONS,
    });
  });

  it('combines both filters', async () => {
    await service.execute(interaction({ user: 'u1', outcome: 'success' }));

    expect(events.listRecent).toHaveBeenCalledWith({
      discordUserId: 'u1',
      outcome: 'success',
      limit: MAX_DEBUG_INTERACTIONS,
    });
  });

  it('caps the listing at twenty rows', () => {
    expect(MAX_DEBUG_INTERACTIONS).toBe(20);
  });

  it('replies with one embed row per interaction', async () => {
    events.listRecent.mockResolvedValue([
      eventRow({ name: 'insights' }),
      eventRow({
        kind: 'button',
        name: 'coach:42',
        outcome: 'failure',
        errorMessage: 'boom',
      }),
    ]);

    const reply = await service.execute(interaction({}));

    expect(reply).toEqual({
      embeds: [
        {
          title: 'Recent interactions',
          description:
            '1. <t:1788955200:f> — coach42 in Test League #general — /insights — ✅\n2. <t:1788955200:f> — coach42 in Test League #general — button coach:42 — ❌ boom',
        },
      ],
      components: [
        {
          type: ComponentType.ActionRow,
          components: [
            {
              type: ComponentType.Button,
              style: ButtonStyle.Secondary,
              label: '1',
              custom_id: 'debug:retrigger:1',
            },
            {
              type: ComponentType.Button,
              style: ButtonStyle.Secondary,
              label: '2',
              custom_id: 'debug:retrigger:1',
            },
          ],
        },
      ],
      flags: MessageFlags.Ephemeral,
    });
  });

  it('attaches one retrigger button per listed row', async () => {
    events.listRecent.mockResolvedValue([
      eventRow({ id: 11 }),
      eventRow({ id: 12 }),
    ]);

    const reply = await service.execute(interaction({}));

    const components = (
      reply as unknown as {
        components: { components: { custom_id: string; label: string }[] }[];
      }
    ).components;
    expect(components[0]?.components.map((button) => button.custom_id)).toEqual(
      ['debug:retrigger:11', 'debug:retrigger:12'],
    );
    expect(components[0]?.components.map((button) => button.label)).toEqual([
      '1',
      '2',
    ]);
  });

  it('replies with the no-results message and no embed when nothing matches', async () => {
    events.listRecent.mockResolvedValue([]);

    const reply = await service.execute(interaction({}));

    expect(reply).toEqual({
      content: DEBUG_INTERACTIONS_NO_RESULTS_MESSAGE,
      flags: MessageFlags.Ephemeral,
    });
  });

  it('truncates the description to the safety-net limit when it would overflow', async () => {
    events.listRecent.mockResolvedValue(
      Array.from({ length: MAX_DEBUG_INTERACTIONS }, () =>
        eventRow({
          outcome: 'failure',
          errorMessage: 'x'.repeat(1000),
        }),
      ),
    );

    const reply = await service.execute(interaction({}));

    const description = defined(
      (reply as { embeds: { description: string }[] }).embeds[0],
    ).description;
    expect(description).toHaveLength(MAX_DESCRIPTION_LENGTH);
    expect(description.endsWith('…')).toBe(true);
  });

  it('renders resolved parameter names instead of the recorded ids', async () => {
    events.listRecent.mockResolvedValue([
      eventRow({ parameters: [{ key: 'race', value: '17' }] }),
    ]);
    optionValues.resolveParameters.mockResolvedValue([
      { key: 'race', value: 'Orc' },
    ]);

    const reply = await service.execute(interaction({}));

    expect(
      (reply as { embeds: { description: string }[] }).embeds[0]?.description,
    ).toContain('(race: Orc)');
  });

  it('resolves the parameters of every listed row', async () => {
    events.listRecent.mockResolvedValue([
      eventRow({ parameters: [{ key: 'race', value: '17' }] }),
      eventRow({ parameters: [{ key: 'coach', value: '4' }] }),
    ]);

    await service.execute(interaction({}));

    expect(optionValues.resolveParameters).toHaveBeenCalledTimes(2);
    expect(optionValues.resolveParameters).toHaveBeenNthCalledWith(1, [
      { key: 'race', value: '17' },
    ]);
    expect(optionValues.resolveParameters).toHaveBeenNthCalledWith(2, [
      { key: 'coach', value: '4' },
    ]);
  });

  it('resolves a button row through its customId prefix, not resolveParameters', async () => {
    events.listRecent.mockResolvedValue([
      eventRow({
        kind: 'button',
        name: 'deepdive:coach:',
        parameters: [{ key: 'id', value: '42' }],
      }),
    ]);
    optionValues.resolveComponentParameters.mockResolvedValue([
      { key: 'id', value: 'zog' },
    ]);

    const reply = await service.execute(interaction({}));

    expect(optionValues.resolveComponentParameters).toHaveBeenCalledWith(
      'deepdive:coach:',
      'button',
      [{ key: 'id', value: '42' }],
    );
    expect(optionValues.resolveParameters).not.toHaveBeenCalled();
    expect(
      (reply as { embeds: { description: string }[] }).embeds[0]?.description,
    ).toContain('(id: zog)');
  });

  it('resolves a select-menu row through its customId prefix', async () => {
    events.listRecent.mockResolvedValue([
      eventRow({
        kind: 'select_menu',
        name: 'deepdive:race:',
        parameters: [{ key: 'value', value: '7' }],
      }),
    ]);
    optionValues.resolveComponentParameters.mockResolvedValue([
      { key: 'value', value: 'Orc' },
    ]);

    await service.execute(interaction({}));

    expect(optionValues.resolveComponentParameters).toHaveBeenCalledWith(
      'deepdive:race:',
      'select_menu',
      [{ key: 'value', value: '7' }],
    );
  });

  it('keeps a description of exactly the safety-net limit untouched', async () => {
    const descriptionFor = async (errorLength: number): Promise<string> => {
      events.listRecent.mockResolvedValue([
        eventRow({ outcome: 'failure', errorMessage: 'x'.repeat(errorLength) }),
      ]);
      const reply = await service.execute(interaction({}));
      return defined((reply as { embeds: { description: string }[] }).embeds[0])
        .description;
    };
    const baseline = await descriptionFor(100);

    const exact = await descriptionFor(
      100 + MAX_DESCRIPTION_LENGTH - baseline.length,
    );

    expect(exact).toHaveLength(MAX_DESCRIPTION_LENGTH);
    expect(exact.endsWith('…')).toBe(false);
  });

  it('always replies ephemerally', async () => {
    events.listRecent.mockResolvedValue([]);
    const empty = await service.execute(interaction({}));
    events.listRecent.mockResolvedValue([eventRow()]);
    const filled = await service.execute(interaction({}));

    for (const reply of [empty, filled]) {
      expect(reply).toMatchObject({ flags: MessageFlags.Ephemeral });
    }
  });
});
