import { Test } from '@nestjs/testing';
import { DiscordAPIError, MessageFlags, RESTJSONErrorCodes } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';

import { InteractionReplyShapeService } from './interaction-reply-shape.service';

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
      providers: [InteractionReplyShapeService],
    }).compile();
    service = moduleRef.get(InteractionReplyShapeService);
  });

  it('refuses a restricted command ephemerally', () => {
    expect(service.accessDenied()).toEqual({
      content: "You don't have permission to use this command.",
      flags: MessageFlags.Ephemeral,
    });
  });

  describe('toReply', () => {
    it('sends plain text as a private reply', () => {
      expect(service.toReply('the answer')).toEqual({
        content: 'the answer',
        flags: MessageFlags.Ephemeral,
      });
    });

    it('marks a reply without flags private, keeping the rest', () => {
      const embeds = [{ title: 'Orc' }];
      const components = [{ type: 1, components: [] }];

      expect(service.toReply({ content: 'text', embeds, components })).toEqual({
        content: 'text',
        embeds,
        components,
        flags: MessageFlags.Ephemeral,
      });
    });

    it('adds the ephemeral flag to flags the reply already has, without dropping them', () => {
      expect(
        service.toReply({ content: 'x', flags: MessageFlags.SuppressEmbeds }),
      ).toEqual({
        content: 'x',
        flags: MessageFlags.SuppressEmbeds | MessageFlags.Ephemeral,
      });
    });

    it('leaves an already private reply private', () => {
      expect(
        service.toReply({ content: 'x', flags: MessageFlags.Ephemeral }),
      ).toEqual({ content: 'x', flags: MessageFlags.Ephemeral });
    });

    it('drops the channel reply and keeps the rest', () => {
      expect(
        service.toReply({ content: 'private', channelReply: 'public' }),
      ).toEqual({ content: 'private', flags: MessageFlags.Ephemeral });
    });
  });

  describe('toEditReply', () => {
    it('passes plain text through unchanged', () => {
      expect(service.toEditReply('the answer')).toBe('the answer');
    });

    it('keeps only the message body, dropping reply-only flags', () => {
      const embeds = [{ title: 'Done' }];
      const components = [{ type: 1, components: [] }];

      expect(
        service.toEditReply({
          content: 'text',
          embeds,
          components,
          flags: 64,
        }),
      ).toEqual({ content: 'text', embeds, components });
    });

    it("ignores the reply's channel version", () => {
      expect(
        service.toEditReply({ content: 'detail', channelReply: 'generic' }),
      ).toEqual({
        content: 'detail',
        embeds: undefined,
        components: undefined,
      });
    });

    it('clears earlier text when the reply has none', () => {
      const embeds = [{ title: 'Done' }];

      expect(service.toEditReply({ embeds, flags: 64 })).toEqual({
        content: null,
        embeds,
        components: undefined,
      });
    });
  });

  describe('toChannelMessage', () => {
    it('mentions the invoking user ahead of plain text, allowing only that mention', () => {
      expect(service.toChannelMessage('the answer', 'u1')).toEqual({
        content: '<@u1> the answer',
        embeds: undefined,
        components: undefined,
        allowedMentions: { users: ['u1'] },
      });
    });

    it('keeps embeds and components, drops the ephemeral flag, and prefixes the text', () => {
      const embeds = [{ title: 'Done' }];
      const components = [{ type: 1, components: [] }];

      const message = service.toChannelMessage(
        { content: 'text', embeds, components, flags: 64 },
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
            flags: 64,
            channelReply: { embeds },
          },
          'u1',
        ),
      ).toEqual({
        content: '<@u1>',
        embeds,
        components: undefined,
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

      expect(service.toChannelMessage({ embeds, flags: 64 }, 'u1')).toEqual({
        content: '<@u1>',
        embeds,
        components: undefined,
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
