import { Test } from '@nestjs/testing';
import type { Channel, Client, GuildMember } from 'discord.js';
import {
  ChannelType,
  DiscordAPIError,
  PermissionFlagsBits,
  PermissionsBitField,
  RESTJSONErrorCodes,
} from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type DeepMockProxy, mockDeep } from 'vitest-mock-extended';

import {
  ChannelSetupCheckService,
  type RequiredChannelPermissions,
} from './channel-setup-check.service';
import { DISCORD_GATEWAY_CLIENT } from './gateway-client';

const VIEW = { flag: PermissionFlagsBits.ViewChannel, name: 'View Channel' };
const SEND = { flag: PermissionFlagsBits.SendMessages, name: 'Send Messages' };
const ATTACH = { flag: PermissionFlagsBits.AttachFiles, name: 'Attach Files' };
const MANAGE_THREADS = {
  flag: PermissionFlagsBits.ManageThreads,
  name: 'Manage Threads',
};

const REQUIRED: RequiredChannelPermissions = {
  messages: [VIEW, SEND, ATTACH],
  posts: [VIEW, ATTACH, MANAGE_THREADS],
};

/** A plain object, not a mock proxy, so resolving a promise with it is safe. */
const BOT_MEMBER = { id: 'bot' } as unknown as GuildMember;

function discordApiError(code: number): DiscordAPIError {
  return new DiscordAPIError(
    { code, message: 'Discord error' },
    code,
    404,
    'GET',
    '/channels/123',
    {},
  );
}

describe('ChannelSetupCheckService', () => {
  let client: DeepMockProxy<Client>;
  let service: ChannelSetupCheckService;

  beforeEach(async () => {
    client = mockDeep<Client>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ChannelSetupCheckService,
        { provide: DISCORD_GATEWAY_CLIENT, useValue: client },
      ],
    }).compile();
    service = moduleRef.get(ChannelSetupCheckService);
  });

  /**
   * Makes the client fetch a guild channel of `type` in which the bot holds
   * `granted`. With `meCached: false` the guild has not cached the bot's own
   * member, so it has to be fetched.
   */
  function stubGuildChannel(
    type: ChannelType,
    granted: bigint[],
    meCached = true,
  ): {
    fetchMe: ReturnType<typeof vi.fn>;
    permissionsFor: ReturnType<typeof vi.fn>;
  } {
    const fetchMe = vi.fn().mockResolvedValue(BOT_MEMBER);
    const permissionsFor = vi
      .fn()
      .mockReturnValue(new PermissionsBitField(granted));
    const channel = {
      type,
      guild: { members: { me: meCached ? BOT_MEMBER : null, fetchMe } },
      permissionsFor,
    };
    client.channels.fetch.mockResolvedValue(channel as unknown as Channel);
    return { fetchMe, permissionsFor };
  }

  it('reports a text channel with every required permission as ok', async () => {
    const { permissionsFor, fetchMe } = stubGuildChannel(
      ChannelType.GuildText,
      [VIEW.flag, SEND.flag, ATTACH.flag],
    );

    await expect(service.check('123', REQUIRED)).resolves.toEqual({
      status: 'ok',
      type: 'text channel',
    });
    expect(client.channels.fetch).toHaveBeenCalledWith('123');
    expect(permissionsFor).toHaveBeenCalledWith(BOT_MEMBER);
    expect(fetchMe).not.toHaveBeenCalled();
  });

  it('checks an announcement channel against the message permissions', async () => {
    stubGuildChannel(ChannelType.GuildAnnouncement, [VIEW.flag]);

    await expect(service.check('123', REQUIRED)).resolves.toEqual({
      status: 'missing-permissions',
      type: 'announcement channel',
      missing: ['Send Messages', 'Attach Files'],
    });
  });

  it('checks a forum channel against the post permissions', async () => {
    stubGuildChannel(ChannelType.GuildForum, [VIEW.flag, SEND.flag]);

    await expect(service.check('123', REQUIRED)).resolves.toEqual({
      status: 'missing-permissions',
      type: 'forum channel',
      missing: ['Attach Files', 'Manage Threads'],
    });
  });

  it('reports a media channel with every post permission as ok', async () => {
    stubGuildChannel(ChannelType.GuildMedia, [
      VIEW.flag,
      ATTACH.flag,
      MANAGE_THREADS.flag,
    ]);

    await expect(service.check('123', REQUIRED)).resolves.toEqual({
      status: 'ok',
      type: 'media channel',
    });
  });

  it("fetches the bot's own member when the guild has not cached it", async () => {
    const { fetchMe, permissionsFor } = stubGuildChannel(
      ChannelType.GuildText,
      [VIEW.flag, SEND.flag, ATTACH.flag],
      false,
    );

    await expect(service.check('123', REQUIRED)).resolves.toEqual({
      status: 'ok',
      type: 'text channel',
    });
    expect(fetchMe).toHaveBeenCalledTimes(1);
    expect(permissionsFor).toHaveBeenCalledWith(BOT_MEMBER);
  });

  it("passes on a failure to fetch the bot's own member", async () => {
    const error = new Error('member fetch failed');
    const { fetchMe } = stubGuildChannel(
      ChannelType.GuildText,
      [VIEW.flag, SEND.flag, ATTACH.flag],
      false,
    );
    fetchMe.mockRejectedValue(error);

    await expect(service.check('123', REQUIRED)).rejects.toBe(error);
  });

  it.each([
    [ChannelType.GuildVoice, 'voice channel'],
    [ChannelType.GuildCategory, 'category'],
    [ChannelType.GuildStageVoice, 'stage channel'],
    [ChannelType.PublicThread, 'thread'],
    [ChannelType.PrivateThread, 'thread'],
    [ChannelType.AnnouncementThread, 'thread'],
    [ChannelType.DM, 'direct message'],
    [ChannelType.GuildDirectory, 'channel of unknown type 14'],
  ])('reports channel type %s as unsupported', async (type, name) => {
    client.channels.fetch.mockResolvedValue({ type } as unknown as Channel);

    await expect(service.check('123', REQUIRED)).resolves.toEqual({
      status: 'unsupported-type',
      type: name,
    });
  });

  it('reports a channel Discord does not return as not found', async () => {
    client.channels.fetch.mockResolvedValue(null);

    await expect(service.check('123', REQUIRED)).resolves.toEqual({
      status: 'not-found',
    });
  });

  it.each([
    ['Unknown Channel', RESTJSONErrorCodes.UnknownChannel],
    ['Missing Access', RESTJSONErrorCodes.MissingAccess],
    ['Invalid Form Body', RESTJSONErrorCodes.InvalidFormBodyOrContentType],
  ])('reports a %s error as not found', async (_name, code) => {
    client.channels.fetch.mockRejectedValue(discordApiError(code));

    await expect(service.check('123', REQUIRED)).resolves.toEqual({
      status: 'not-found',
    });
  });

  it('passes any other fetch failure to the caller', async () => {
    const error = new Error('socket hang up');
    client.channels.fetch.mockRejectedValue(error);

    await expect(service.check('123', REQUIRED)).rejects.toBe(error);
  });

  it('passes on a Discord error that does not mean the channel is missing', async () => {
    const error = discordApiError(RESTJSONErrorCodes.MissingPermissions);
    client.channels.fetch.mockRejectedValue(error);

    await expect(service.check('123', REQUIRED)).rejects.toBe(error);
  });
});
