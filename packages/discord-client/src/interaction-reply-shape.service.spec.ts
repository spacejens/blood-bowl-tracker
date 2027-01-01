import { Test } from '@nestjs/testing';
import type { RepliableInteraction } from 'discord.js';
import {
  DiscordAPIError,
  MessageFlags,
  PermissionFlagsBits,
  PermissionsBitField,
  RESTJSONErrorCodes,
} from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';

import { ChannelPostPermissionService } from './channel-post-permission.service';
import { InteractionReplyShapeService } from './interaction-reply-shape.service';
import { ReplyTimeLimitError } from './reply-time-limit-error';
import {
  SHARE_BUTTON_CUSTOM_ID,
  ShareButtonService,
} from './share-button.service';
import { EXPECTED_SHARE_ROW } from './share-button.test-helpers';

/** A direct message: no guild, so there is no one to share with. */
const DM = {
  guildId: null,
  memberPermissions: null,
} as unknown as RepliableInteraction;

/**
 * An interaction in a guild channel. `member` lists the member's permissions
 * there; `null` means Discord sent none (permission unknown).
 */
function inGuild(
  options: { member?: bigint[] | null; customId?: string } = {},
): RepliableInteraction {
  const { member = [PermissionFlagsBits.SendMessages], customId } = options;
  return {
    guildId: 'g1',
    memberPermissions: member === null ? null : new PermissionsBitField(member),
    channel: { isThread: () => false },
    ...(customId === undefined ? {} : { customId }),
  } as unknown as RepliableInteraction;
}

const ROW = { type: 1, components: [] };

/** A Discord API error with the given JSON error code. */
function apiError(code: number): DiscordAPIError {
  return new DiscordAPIError(
    { code, message: 'Discord said no' },
    code,
    404,
    'PATCH',
    '/webhooks/1/token/messages/@original',
    {},
  );
}

describe('InteractionReplyShapeService', () => {
  let service: InteractionReplyShapeService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        InteractionReplyShapeService,
        ShareButtonService,
        ChannelPostPermissionService,
      ],
    }).compile();
    service = moduleRef.get(InteractionReplyShapeService);
  });

  it('refuses a restricted command ephemerally', () => {
    expect(service.accessDenied(DM)).toEqual({
      content: "You don't have permission to use this command.",
      flags: MessageFlags.Ephemeral,
    });
  });

  it('offers to share the refusal in a guild', () => {
    expect(service.accessDenied(inGuild())).toEqual({
      content: "You don't have permission to use this command.",
      flags: MessageFlags.Ephemeral,
      components: [EXPECTED_SHARE_ROW],
    });
  });

  it('leaves the share button off a reply that may not be shared', () => {
    expect(service.toReply('secret', inGuild(), false)).toEqual({
      content: 'secret',
      flags: MessageFlags.Ephemeral,
    });
    expect(service.toEditReply('secret', inGuild(), false)).toBe('secret');
  });

  describe('failure', () => {
    it('answers an ordinary failure with the generic text', () => {
      expect(service.failure(new Error('boom'))).toBe('I am badly hurt');
    });

    it('asks the user to try again when the time limit passed', () => {
      expect(service.failure(new ReplyTimeLimitError())).toBe(
        'That took too long, please try again.',
      );
    });
  });

  describe('toReply', () => {
    it('sends plain text as a private reply', () => {
      expect(service.toReply('the answer', DM)).toEqual({
        content: 'the answer',
        flags: MessageFlags.Ephemeral,
      });
    });

    it('marks a reply without flags private, keeping the rest', () => {
      const embeds = [{ title: 'Orc' }];
      const components = [{ type: 1, components: [] }];

      expect(
        service.toReply({ content: 'text', embeds, components }, DM),
      ).toEqual({
        content: 'text',
        embeds,
        components,
        flags: MessageFlags.Ephemeral,
      });
    });

    it('adds the ephemeral flag to flags the reply already has, without dropping them', () => {
      expect(
        service.toReply(
          { content: 'x', flags: MessageFlags.SuppressEmbeds },
          DM,
        ),
      ).toEqual({
        content: 'x',
        flags: MessageFlags.SuppressEmbeds | MessageFlags.Ephemeral,
      });
    });

    it('leaves an already private reply private', () => {
      expect(
        service.toReply({ content: 'x', flags: MessageFlags.Ephemeral }, DM),
      ).toEqual({ content: 'x', flags: MessageFlags.Ephemeral });
    });

    it('drops the channel reply and keeps the rest', () => {
      expect(
        service.toReply({ content: 'private', channelReply: 'public' }, DM),
      ).toEqual({ content: 'private', flags: MessageFlags.Ephemeral });
    });

    it('appends the share button in its own row to a guild reply', () => {
      expect(service.toReply('the answer', inGuild())).toEqual({
        content: 'the answer',
        flags: MessageFlags.Ephemeral,
        components: [EXPECTED_SHARE_ROW],
      });
    });

    it("keeps the reply's own rows before the share row", () => {
      expect(
        service.toReply({ content: 'x', components: [ROW, ROW] }, inGuild()),
      ).toEqual({
        content: 'x',
        flags: MessageFlags.Ephemeral,
        components: [ROW, ROW, EXPECTED_SHARE_ROW],
      });
    });

    it("offers the button when the member's permissions are unknown", () => {
      expect(
        service.toReply('the answer', inGuild({ member: null })).components,
      ).toEqual([EXPECTED_SHARE_ROW]);
    });

    it('leaves the button off for a member who cannot post in the channel', () => {
      expect(service.toReply('the answer', inGuild({ member: [] }))).toEqual({
        content: 'the answer',
        flags: MessageFlags.Ephemeral,
      });
    });

    it('leaves the button off in a direct message', () => {
      expect(service.toReply('the answer', DM).components).toBeUndefined();
    });

    it('leaves the button off a reply that already has five rows', () => {
      const components = [ROW, ROW, ROW, ROW, ROW];
      expect(
        service.toReply({ content: 'x', components }, inGuild()).components,
      ).toEqual(components);
    });

    it('appends the button to a reply with four rows', () => {
      const components = [ROW, ROW, ROW, ROW];
      expect(
        service.toReply({ content: 'x', components }, inGuild()).components,
      ).toEqual([...components, EXPECTED_SHARE_ROW]);
    });

    it('leaves the button off the reply to a share click', () => {
      expect(
        service.toReply(
          'cannot share',
          inGuild({ customId: SHARE_BUTTON_CUSTOM_ID }),
        ),
      ).toEqual({ content: 'cannot share', flags: MessageFlags.Ephemeral });
    });
  });

  describe('needsSharePrompt', () => {
    const full = [ROW, ROW, ROW, ROW, ROW];

    it('needs one for a guild reply whose five rows leave no room for the button', () => {
      expect(
        service.needsSharePrompt({ content: 'x', components: full }, inGuild()),
      ).toBe(true);
    });

    it('needs none when the button fits', () => {
      expect(
        service.needsSharePrompt(
          { content: 'x', components: [ROW, ROW, ROW, ROW] },
          inGuild(),
        ),
      ).toBe(false);
    });

    it('needs none for plain text', () => {
      expect(service.needsSharePrompt('x', inGuild())).toBe(false);
    });

    it('needs none in a direct message', () => {
      expect(
        service.needsSharePrompt({ content: 'x', components: full }, DM),
      ).toBe(false);
    });

    it('needs none when the member cannot post in the channel', () => {
      expect(
        service.needsSharePrompt(
          { content: 'x', components: full },
          inGuild({ member: [] }),
        ),
      ).toBe(false);
    });

    it('needs none for the reply to a share click', () => {
      expect(
        service.needsSharePrompt(
          { content: 'x', components: full },
          inGuild({ customId: SHARE_BUTTON_CUSTOM_ID }),
        ),
      ).toBe(false);
    });
  });

  describe('toEditReply', () => {
    it('passes plain text through unchanged', () => {
      expect(service.toEditReply('the answer', DM)).toBe('the answer');
    });

    it('keeps only the message body, dropping reply-only flags', () => {
      const embeds = [{ title: 'Done' }];
      const components = [{ type: 1, components: [] }];

      expect(
        service.toEditReply(
          {
            content: 'text',
            embeds,
            components,
            flags: MessageFlags.Ephemeral,
          },
          DM,
        ),
      ).toEqual({ content: 'text', embeds, components });
    });

    it("keeps the reply's limit on mentions", () => {
      expect(
        service.toEditReply(
          { content: '@everyone', allowedMentions: { parse: [] } },
          DM,
        ),
      ).toEqual({ content: '@everyone', allowedMentions: { parse: [] } });
    });

    it('keeps the flag that hides link previews, but not the ephemeral one', () => {
      expect(
        service.toEditReply(
          {
            content: 'https://example.com',
            flags: MessageFlags.Ephemeral | MessageFlags.SuppressEmbeds,
          },
          DM,
        ),
      ).toEqual({
        content: 'https://example.com',
        flags: MessageFlags.SuppressEmbeds,
      });
    });

    it("ignores the reply's channel version", () => {
      expect(
        service.toEditReply({ content: 'detail', channelReply: 'generic' }, DM),
      ).toEqual({ content: 'detail' });
    });

    it('clears earlier text when the reply has none', () => {
      const embeds = [{ title: 'Done' }];

      const body = service.toEditReply(
        { embeds, flags: MessageFlags.Ephemeral },
        DM,
      );

      expect(body).toEqual({ content: null, embeds });
      expect(body).not.toHaveProperty('components');
    });

    it('leaves embeds and components out of an edit of a reply without them', () => {
      const body = service.toEditReply({ content: 'x' }, DM);

      expect(body).not.toHaveProperty('embeds');
      expect(body).not.toHaveProperty('components');
    });

    it('turns plain text into a body carrying the share button in a guild', () => {
      expect(service.toEditReply('the answer', inGuild())).toEqual({
        content: 'the answer',
        components: [EXPECTED_SHARE_ROW],
      });
    });

    it("appends the share row after the edit's own rows", () => {
      const embeds = [{ title: 'Orc' }];
      expect(
        service.toEditReply({ embeds, components: [ROW] }, inGuild()),
      ).toEqual({
        content: null,
        embeds,
        components: [ROW, EXPECTED_SHARE_ROW],
      });
    });

    it('leaves the button off an edit for a member who cannot post', () => {
      expect(service.toEditReply('the answer', inGuild({ member: [] }))).toBe(
        'the answer',
      );
    });

    it('leaves the button off an edit with five rows', () => {
      const components = [ROW, ROW, ROW, ROW, ROW];
      expect(
        service.toEditReply({ content: 'x', components }, inGuild()),
      ).toEqual({ content: 'x', components });
    });

    it('leaves the button off the edit answering a share click', () => {
      expect(
        service.toEditReply(
          { content: 'Orc facts', components: [ROW] },
          inGuild({ customId: SHARE_BUTTON_CUSTOM_ID }),
        ),
      ).toEqual({ content: 'Orc facts', components: [ROW] });
    });
  });

  describe('toChannelMessage', () => {
    it('mentions the invoking user ahead of plain text, allowing only that mention', () => {
      const message = service.toChannelMessage('the answer', 'u1');

      expect(message).toEqual({
        content: '<@u1> the answer',
        allowedMentions: { users: ['u1'] },
      });
      expect(message).not.toHaveProperty('embeds');
      expect(message).not.toHaveProperty('components');
    });

    it('keeps embeds and components, drops the ephemeral flag, and prefixes the text', () => {
      const embeds = [{ title: 'Done' }];
      const components = [{ type: 1, components: [] }];

      const message = service.toChannelMessage(
        { content: 'text', embeds, components, flags: MessageFlags.Ephemeral },
        'u1',
      );

      expect(message).toEqual({
        content: '<@u1> text',
        embeds,
        components,
        allowedMentions: { users: ['u1'] },
      });
      expect(message).not.toHaveProperty('flags');
    });

    it("posts the reply's channel version in its place when it has one", () => {
      const embeds = [{ title: 'Failed' }];

      expect(
        service.toChannelMessage(
          {
            embeds: [{ title: 'Failed: secret detail' }],
            flags: MessageFlags.Ephemeral,
            channelReply: { embeds },
          },
          'u1',
        ),
      ).toEqual({
        content: '<@u1>',
        embeds,
        allowedMentions: { users: ['u1'] },
      });
    });

    it('posts a plain-text channel version with the mention ahead of it', () => {
      expect(
        service.toChannelMessage(
          { content: 'secret detail', channelReply: 'It failed.' },
          'u1',
        ),
      ).toEqual(expect.objectContaining({ content: '<@u1> It failed.' }));
    });

    it('uses the mention alone as the text of a reply without any', () => {
      const embeds = [{ title: 'Done' }];

      expect(
        service.toChannelMessage(
          { embeds, flags: MessageFlags.Ephemeral },
          'u1',
        ),
      ).toEqual({
        content: '<@u1>',
        embeds,
        allowedMentions: { users: ['u1'] },
      });
    });
  });

  describe('isReplyExpired', () => {
    it('recognises an invalid webhook token', () => {
      expect(
        service.isReplyExpired(
          apiError(RESTJSONErrorCodes.InvalidWebhookToken),
        ),
      ).toBe(true);
    });

    it('recognises an unknown webhook', () => {
      expect(
        service.isReplyExpired(apiError(RESTJSONErrorCodes.UnknownWebhook)),
      ).toBe(true);
    });

    it('does not treat another Discord API error as an expired reply', () => {
      expect(
        service.isReplyExpired(apiError(RESTJSONErrorCodes.UnknownMessage)),
      ).toBe(false);
    });

    it('does not treat a non-Discord error carrying the same code as an expired reply', () => {
      const error = Object.assign(new Error('look-alike'), {
        code: RESTJSONErrorCodes.InvalidWebhookToken,
      });

      expect(service.isReplyExpired(error)).toBe(false);
    });
  });
});
