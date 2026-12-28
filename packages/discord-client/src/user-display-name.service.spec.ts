import { Test } from '@nestjs/testing';
import type { Client } from 'discord.js';
import { DiscordAPIError, RESTJSONErrorCodes } from 'discord.js';
import type { Mock } from 'vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeepMockProxy } from 'vitest-mock-extended';
import { mockDeep } from 'vitest-mock-extended';

import { DISCORD_GATEWAY_CLIENT } from './gateway-client';
import { UserDisplayNameService } from './user-display-name.service';

function apiError(code: number): DiscordAPIError {
  return new DiscordAPIError(
    { code, message: 'Refused' },
    code,
    404,
    'GET',
    'https://discord.invalid',
    {},
  );
}

describe('UserDisplayNameService', () => {
  let service: UserDisplayNameService;
  let client: DeepMockProxy<Client>;
  let fetchMember: Mock<(userId: string) => Promise<{ displayName: string }>>;

  beforeEach(async () => {
    client = mockDeep<Client>();
    fetchMember = vi
      .fn<(userId: string) => Promise<{ displayName: string }>>()
      .mockResolvedValue({ displayName: 'Server nick' });
    client.guilds.fetch.mockResolvedValue({
      members: { fetch: fetchMember },
    } as never);
    client.users.fetch.mockResolvedValue({
      displayName: 'Global name',
    } as never);
    const moduleRef = await Test.createTestingModule({
      providers: [
        UserDisplayNameService,
        { provide: DISCORD_GATEWAY_CLIENT, useValue: client },
      ],
    }).compile();
    service = moduleRef.get(UserDisplayNameService);
  });

  it("returns a member's server display name", async () => {
    await expect(service.displayName('111', 'guild-1')).resolves.toBe(
      'Server nick',
    );
    expect(client.guilds.fetch).toHaveBeenCalledWith('guild-1');
    expect(fetchMember).toHaveBeenCalledWith('111');
    expect(client.users.fetch).not.toHaveBeenCalled();
  });

  it("returns the user's own display name outside a guild", async () => {
    await expect(service.displayName('111', null)).resolves.toBe('Global name');
    expect(client.users.fetch).toHaveBeenCalledWith('111');
    expect(client.guilds.fetch).not.toHaveBeenCalled();
  });

  it.each([RESTJSONErrorCodes.UnknownMember, RESTJSONErrorCodes.UnknownUser])(
    "returns the user's own display name when Discord answers %s for the member",
    async (code) => {
      fetchMember.mockRejectedValue(apiError(code));

      await expect(service.displayName('111', 'guild-1')).resolves.toBe(
        'Global name',
      );
    },
  );

  it('passes on any other failure to fetch the member', async () => {
    const error = apiError(RESTJSONErrorCodes.MissingAccess);
    fetchMember.mockRejectedValue(error);

    await expect(service.displayName('111', 'guild-1')).rejects.toBe(error);
    expect(client.users.fetch).not.toHaveBeenCalled();
  });

  it('passes on a plain error from the member fetch', async () => {
    const error = new Error('socket closed');
    fetchMember.mockRejectedValue(error);

    await expect(service.displayName('111', 'guild-1')).rejects.toBe(error);
    expect(client.users.fetch).not.toHaveBeenCalled();
  });

  it('passes on a failure to fetch the guild', async () => {
    const error = apiError(RESTJSONErrorCodes.UnknownGuild);
    client.guilds.fetch.mockRejectedValue(error);

    await expect(service.displayName('111', 'guild-1')).rejects.toBe(error);
    expect(client.users.fetch).not.toHaveBeenCalled();
  });

  it('passes on a failure to fetch the user', async () => {
    const error = apiError(RESTJSONErrorCodes.UnknownUser);
    client.users.fetch.mockRejectedValue(error);

    await expect(service.displayName('111', null)).rejects.toBe(error);
  });
});
