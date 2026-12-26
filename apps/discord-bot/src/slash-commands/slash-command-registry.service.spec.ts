import { DiscordClientService } from '@blood-bowl-tracker/discord-client';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { SlashCommandRegistryService } from './slash-command-registry.service';

describe('SlashCommandRegistryService', () => {
  let registry: SlashCommandRegistryService;
  let discordClient: MockProxy<DiscordClientService>;

  beforeEach(async () => {
    discordClient = mock<DiscordClientService>();
    discordClient.registerCommands.mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        SlashCommandRegistryService,
        { provide: DiscordClientService, useValue: discordClient },
      ],
    }).compile();
    registry = moduleRef.get(SlashCommandRegistryService);
  });

  it('registers all accumulated commands in a single registerCommands call', async () => {
    registry.register({
      name: 'insights',
      description: 'a',
      execute: vi.fn(),
    });
    registry.register({
      name: 'deepdive',
      description: 'b',
      execute: vi.fn(),
    });
    await registry.flush();
    expect(discordClient.registerCommands).toHaveBeenCalledTimes(1);
    const commands = defined(
      discordClient.registerCommands.mock.calls[0]?.[0],
    ) as {
      name: string;
    }[];
    expect(commands.map((c) => c.name)).toEqual(['insights', 'deepdive']);
  });

  it('calls registerCommands with an empty list when nothing registered', async () => {
    await registry.flush();
    expect(discordClient.registerCommands).toHaveBeenCalledWith([]);
  });

  it('finds a registered command by its name', () => {
    const insights = { name: 'insights', description: 'a', execute: vi.fn() };
    registry.register(insights);
    registry.register({ name: 'deepdive', description: 'b', execute: vi.fn() });

    expect(registry.findByName('insights')).toBe(insights);
  });

  it('returns undefined for a name nothing registered', () => {
    registry.register({ name: 'insights', description: 'a', execute: vi.fn() });

    expect(registry.findByName('gone')).toBeUndefined();
  });

  it('returns every registered command, in registration order', () => {
    const insights = { name: 'insights', description: 'a', execute: vi.fn() };
    const deepdive = { name: 'deepdive', description: 'b', execute: vi.fn() };
    registry.register(insights);
    registry.register(deepdive);

    expect(registry.all()).toEqual([insights, deepdive]);
  });

  it('returns an empty list when nothing registered', () => {
    expect(registry.all()).toEqual([]);
  });

  it('returns a copy, so a caller cannot mutate the registry', () => {
    registry.register({ name: 'insights', description: 'a', execute: vi.fn() });

    registry.all().push({ name: 'sneaky', description: 'c', execute: vi.fn() });

    expect(registry.all().map((command) => command.name)).toEqual(['insights']);
  });
});
