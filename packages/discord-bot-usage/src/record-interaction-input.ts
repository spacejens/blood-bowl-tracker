import type {
  InteractionKind,
  InteractionOutcome,
} from '@blood-bowl-tracker/domain-enums';

/** One command option, or one component value, as recorded against an event. */
export interface InteractionParameter {
  key: string;
  /** Undefined when the interaction carried the key but no value for it. */
  value: string | undefined;
}

/**
 * Everything needed to record one interaction, expressed in plain data rather
 * than discord.js types. That is what keeps this package free of a discord.js
 * dependency: the caller does the extraction, this package does the storing.
 */
export interface RecordInteractionInput {
  kind: InteractionKind;
  /** Command name, or the matched button/select-menu customId prefix. */
  name: string;
  occurredAt: Date;
  discordUserId: string;
  username: string;
  /** Undefined in a DM, which belongs to no guild. */
  discordGuildId: string | undefined;
  guildName: string | undefined;
  /** The user's per-guild nickname, when they have one. */
  nickname: string | undefined;
  discordChannelId: string;
  channelName: string | undefined;
  outcome: InteractionOutcome;
  /** Set only when `outcome` is `'failure'`. */
  errorMessage: string | undefined;
  parameters: InteractionParameter[];
}
