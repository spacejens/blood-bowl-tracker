import { Test } from '@nestjs/testing';
import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';

import type { PostPermissionContext } from './channel-post-permission.service';
import { ChannelPostPermissionService } from './channel-post-permission.service';

interface ContextOptions {
  member?: bigint[] | null;
  app?: bigint[];
  /** `null` means Discord gave no channel object. */
  thread?: boolean | null;
}

function context({
  member = [],
  app = [],
  thread = false,
}: ContextOptions = {}): PostPermissionContext {
  return {
    memberPermissions: member === null ? null : new PermissionsBitField(member),
    appPermissions: new PermissionsBitField(app),
    channel: thread === null ? null : { isThread: () => thread },
  } as unknown as PostPermissionContext;
}

describe('ChannelPostPermissionService', () => {
  let service: ChannelPostPermissionService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [ChannelPostPermissionService],
    }).compile();
    service = moduleRef.get(ChannelPostPermissionService);
  });

  describe('memberPermission', () => {
    it('is allowed when the member may send messages in a channel', () => {
      expect(
        service.memberPermission(
          context({ member: [PermissionFlagsBits.SendMessages] }),
        ),
      ).toBe('allowed');
    });

    it('is denied when the member may not send messages in a channel', () => {
      expect(service.memberPermission(context({ member: [] }))).toBe('denied');
    });

    it('is unknown when Discord sent no member permissions', () => {
      expect(service.memberPermission(context({ member: null }))).toBe(
        'unknown',
      );
    });

    it('needs SendMessagesInThreads, not SendMessages, in a thread', () => {
      expect(
        service.memberPermission(
          context({ member: [PermissionFlagsBits.SendMessages], thread: true }),
        ),
      ).toBe('denied');
      expect(
        service.memberPermission(
          context({
            member: [PermissionFlagsBits.SendMessagesInThreads],
            thread: true,
          }),
        ),
      ).toBe('allowed');
    });

    it('needs SendMessages when there is no channel object', () => {
      expect(
        service.memberPermission(
          context({ member: [PermissionFlagsBits.SendMessages], thread: null }),
        ),
      ).toBe('allowed');
    });

    it('allows an administrator', () => {
      expect(
        service.memberPermission(
          context({ member: [PermissionFlagsBits.Administrator] }),
        ),
      ).toBe('allowed');
    });
  });

  describe('botCanPost', () => {
    it('is true when the bot may send messages in a channel', () => {
      expect(
        service.botCanPost(
          context({ app: [PermissionFlagsBits.SendMessages] }),
        ),
      ).toBe(true);
    });

    it('is false when the bot may not send messages', () => {
      expect(service.botCanPost(context({ app: [] }))).toBe(false);
    });

    it('needs SendMessagesInThreads in a thread', () => {
      expect(
        service.botCanPost(
          context({ app: [PermissionFlagsBits.SendMessages], thread: true }),
        ),
      ).toBe(false);
      expect(
        service.botCanPost(
          context({
            app: [PermissionFlagsBits.SendMessagesInThreads],
            thread: true,
          }),
        ),
      ).toBe(true);
    });
  });
});
