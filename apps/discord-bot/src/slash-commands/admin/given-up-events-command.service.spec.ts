import type { UnresolvedGameEventGiveUp } from '@blood-bowl-tracker/game-events';
import { GameEventGiveUpService } from '@blood-bowl-tracker/game-events';
import { Test } from '@nestjs/testing';
import type { APIEmbed, InteractionReplyOptions } from 'discord.js';
import { MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { MAX_DESCRIPTION_LENGTH } from '../../description-limits';
import { GIVEN_UP_EVENTS_NONE_MESSAGE } from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { GIVE_UP_REPLAY_CUSTOM_ID_PREFIX } from './admin-custom-ids';
import { GivenUpEventsButtonsService } from './given-up-events-buttons.service';
import {
  GivenUpEventsCommandService,
  MAX_LISTED_GIVE_UPS,
} from './given-up-events-command.service';
import { GivenUpEventsFormatterService } from './given-up-events-formatter.service';

function giveUp(id: number): UnresolvedGameEventGiveUp {
  return {
    id,
    subscriber: 'bounty-settlement',
    eventId: 100 + id,
    attempts: 4,
    lastError: 'boom',
    givenUpAt: new Date('2026-12-02T10:00:00.000Z'),
    resolvedAt: null,
    resolution: null,
    eventType: 'player_killed',
    eventOrigin: 'tp-import',
    eventOccurredAt: new Date('2026-12-01T10:00:00.000Z'),
  };
}

function embedOf(reply: InteractionReplyOptions): APIEmbed {
  return (reply.embeds ?? [])[0] as APIEmbed;
}

/**
 * The formatter and button builder are pure, dependency-free formatting
 * services, so they are passed real (CLAUDE.md's pure formatting exception)
 * and the rendered reply is asserted as a whole.
 */
describe('GivenUpEventsCommandService', () => {
  let service: GivenUpEventsCommandService;
  let giveUps: MockProxy<GameEventGiveUpService>;
  let registry: MockProxy<SlashCommandRegistryService>;

  beforeEach(async () => {
    giveUps = mock<GameEventGiveUpService>();
    registry = mock<SlashCommandRegistryService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        GivenUpEventsCommandService,
        GivenUpEventsFormatterService,
        NumberFormatterService,
        GivenUpEventsButtonsService,
        { provide: GameEventGiveUpService, useValue: giveUps },
        { provide: SlashCommandRegistryService, useValue: registry },
      ],
    }).compile();
    service = moduleRef.get(GivenUpEventsCommandService);
  });

  it('registers /givenupevents for the admin role on module init', () => {
    service.onModuleInit();

    expect(registry.register).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'givenupevents',
        restrictedRole: 'admin',
      }),
    );
  });

  it('routes the registered command to execute', async () => {
    giveUps.listUnresolved.mockResolvedValue([]);
    const definition = service.buildCommand();

    await expect(definition.execute({} as never)).resolves.toEqual({
      content: GIVEN_UP_EVENTS_NONE_MESSAGE,
      flags: MessageFlags.Ephemeral,
    });
  });

  it('answers with a plain private message when nothing is open', async () => {
    giveUps.listUnresolved.mockResolvedValue([]);

    await expect(service.execute()).resolves.toEqual({
      content: GIVEN_UP_EVENTS_NONE_MESSAGE,
      flags: MessageFlags.Ephemeral,
    });
  });

  it('lists the open give-ups privately with their buttons', async () => {
    giveUps.listUnresolved.mockResolvedValue([giveUp(1), giveUp(2)]);

    const reply = await service.execute();

    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    const embed = embedOf(reply);
    expect(embed.title).toBe('Given-up game event deliveries');
    expect(embed.description).toContain('1. `bounty-settlement`');
    expect(embed.description).toContain('event 102');
    expect(embed.footer).toBeUndefined();
    expect(reply.components).toHaveLength(2);
    expect(JSON.stringify(reply.components)).toContain(
      `${GIVE_UP_REPLAY_CUSTOM_ID_PREFIX}2`,
    );
  });

  it('shows the first ten and says how many more are open', async () => {
    const open = Array.from({ length: MAX_LISTED_GIVE_UPS + 3 }, (_, i) =>
      giveUp(i + 1),
    );
    giveUps.listUnresolved.mockResolvedValue(open);

    const reply = await service.execute();

    const embed = embedOf(reply);
    expect(embed.description).toContain('10. `bounty-settlement`');
    expect(embed.description).not.toContain('11. ');
    expect(embed.footer).toEqual({
      text: '3 more not shown. Resolve some and run /givenupevents again.',
    });
    expect(reply.components).toHaveLength(4);
    expect(JSON.stringify(reply.components)).not.toContain(
      `${GIVE_UP_REPLAY_CUSTOM_ID_PREFIX}11"`,
    );
  });

  it('shows only whole rows with exactly their buttons and counts the rest', async () => {
    const long = '😀'.repeat(200);
    giveUps.listUnresolved.mockResolvedValue(
      Array.from({ length: MAX_LISTED_GIVE_UPS }, (_, i) => ({
        ...giveUp(i + 1),
        lastError: long,
      })),
    );

    const reply = await service.execute();

    const embed = embedOf(reply);
    const description = embed.description ?? '';
    const displayed = description.split('\n\n').length;
    expect(displayed).toBeGreaterThan(0);
    expect(displayed).toBeLessThan(MAX_LISTED_GIVE_UPS);
    expect(description.length).toBeLessThanOrEqual(MAX_DESCRIPTION_LENGTH);
    expect(description.split('\n\n').every((row) => row.endsWith(long))).toBe(
      true,
    );
    const ids = JSON.stringify(reply.components)
      .matchAll(
        new RegExp(
          `${RegExp.escape(GIVE_UP_REPLAY_CUSTOM_ID_PREFIX)}(\\d+)`,
          'gv',
        ),
      )
      .map((match) => Number(match[1]))
      .toArray();
    expect(ids).toEqual(Array.from({ length: displayed }, (_, i) => i + 1));
    expect(embed.footer?.text).toBe(
      `${MAX_LISTED_GIVE_UPS - displayed} more not shown. Resolve some and run /givenupevents again.`,
    );
  });

  it('groups a large hidden count with thousands separators', async () => {
    giveUps.listUnresolved.mockResolvedValue(
      Array.from({ length: 1010 }, (_, i) => giveUp(i + 1)),
    );

    const reply = await service.execute();

    expect(embedOf(reply).footer?.text).toBe(
      '1,000 more not shown. Resolve some and run /givenupevents again.',
    );
  });

  it('shows no footer for exactly ten', async () => {
    giveUps.listUnresolved.mockResolvedValue(
      Array.from({ length: MAX_LISTED_GIVE_UPS }, (_, i) => giveUp(i + 1)),
    );

    expect(embedOf(await service.execute()).footer).toBeUndefined();
  });
});
