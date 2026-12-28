import {
  ADMIN_COMMAND_ROLE_ID,
  MemberRoleAccessService,
} from '@blood-bowl-tracker/discord-client';
import type { NominationRemover } from '@blood-bowl-tracker/game-data';
import { Inject, Injectable } from '@nestjs/common';
import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
} from 'discord.js';

/**
 * Says whose nominations the user behind an interaction may remove. The
 * command is open to everyone, so the league-administrator role is checked
 * here rather than through `restrictedRole`. As there, no configured role
 * makes everyone an administrator, and with one configured nobody is in a
 * direct message, where there is no role to check.
 */
@Injectable()
export class NominationRemoverService {
  constructor(
    private readonly memberRoleAccess: MemberRoleAccessService,
    @Inject(ADMIN_COMMAND_ROLE_ID)
    private readonly adminRoleId: string | undefined,
  ) {}

  of(
    interaction: AutocompleteInteraction | ChatInputCommandInteraction,
  ): NominationRemover {
    return {
      discordUserId: interaction.user.id,
      isAdmin:
        this.adminRoleId === undefined ||
        this.memberRoleAccess.hasRole(interaction.member, this.adminRoleId),
    };
  }
}
