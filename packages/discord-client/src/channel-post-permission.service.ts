import { Injectable } from '@nestjs/common';
import type { RepliableInteraction } from 'discord.js';
import { PermissionFlagsBits } from 'discord.js';

/**
 * Whether a member may post in a channel, or `unknown` when the interaction
 * carries no member permissions (Discord sends none outside a guild).
 */
export type MemberPostPermission = 'allowed' | 'denied' | 'unknown';

/** The parts of an interaction a post-permission check reads. */
export type PostPermissionContext = Pick<
  RepliableInteraction,
  'memberPermissions' | 'appPermissions' | 'channel'
>;

/**
 * Answers whether the member behind an interaction, or the bot itself, may
 * post a message in the interaction's channel, from the permissions Discord
 * resolved for that channel and sent with the interaction. A thread needs
 * `SendMessagesInThreads`; any other channel, including one Discord gave no
 * channel object for, needs `SendMessages`. Pure and dependency-free.
 */
@Injectable()
export class ChannelPostPermissionService {
  memberPermission(interaction: PostPermissionContext): MemberPostPermission {
    const permissions = interaction.memberPermissions;
    if (!permissions) {
      return 'unknown';
    }
    return permissions.has(this.requiredPermission(interaction))
      ? 'allowed'
      : 'denied';
  }

  botCanPost(interaction: PostPermissionContext): boolean {
    return interaction.appPermissions.has(this.requiredPermission(interaction));
  }

  private requiredPermission(interaction: PostPermissionContext): bigint {
    return interaction.channel?.isThread()
      ? PermissionFlagsBits.SendMessagesInThreads
      : PermissionFlagsBits.SendMessages;
  }
}
