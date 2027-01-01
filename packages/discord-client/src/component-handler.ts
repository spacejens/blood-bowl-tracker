import type { InteractionKind } from '@blood-bowl-tracker/domain-enums';
import type {
  ButtonInteraction,
  InteractionReplyOptions,
  StringSelectMenuInteraction,
} from 'discord.js';

import type { HandledInteractionParameter } from './handled-interaction';

/**
 * Should read only `interaction.customId`, for the same reason described on
 * `SlashCommandDefinition`: the `/debuginteractions` retrigger button calls a
 * registered handler directly with a fabricated interaction exposing only
 * `customId`. Its reply is sent ephemerally as a new message, visible only
 * to whoever clicked, and the message the button is on is left unchanged.
 * The one built-in exception is the share button (`ShareReplyService`), which
 * updates the components of the message it is on to take itself off and
 * returns `ALREADY_ANSWERED_REPLY` so nothing more is sent.
 */
export type ButtonHandler = (
  interaction: ButtonInteraction,
) => Promise<string | InteractionReplyOptions>;

/**
 * Should read only `interaction.customId` and `interaction.values`, for the
 * same reason described on `SlashCommandDefinition`. Its reply is sent
 * ephemerally as a new message, like a button handler's.
 */
export type SelectMenuHandler = (
  interaction: StringSelectMenuInteraction,
) => Promise<string | InteractionReplyOptions>;

/** How a component handler is treated by the dispatcher. */
export interface ComponentHandlerOptions {
  /**
   * For a handler that acts on a secret choice of the user, such as a vote.
   * Its replies get no "Share publicly" button. Its customId's remainder, its
   * selected values and its error messages reach neither the
   * interaction-handled listeners nor the "Handled" log line. It may read
   * `.user`, and must not be run again on someone else's behalf (see
   * `DiscordClientService.isPrivateComponent`).
   */
  isPrivate?: boolean;
  /**
   * For a handler that acknowledges the interaction itself, before it waits
   * for anything else. The dispatcher then never defers its reply when it is
   * slow, which would collide with that, and sets it no time limit.
   */
  acknowledgesItself?: boolean;
}

/** A handler with its options, as the dispatcher stores it. */
export interface RegisteredHandler<T> extends ComponentHandlerOptions {
  handler: T;
  isPrivate: boolean;
}

/** A registered handler with the prefix that matched. */
export interface MatchedHandler<T> extends RegisteredHandler<T> {
  prefix: string;
}

/** One component interaction to answer with its handler. */
export interface ReplyWithHandlerOptions {
  interaction: ButtonInteraction | StringSelectMenuInteraction;
  handle: () => Promise<string | InteractionReplyOptions>;
  /** See `ComponentHandlerOptions.acknowledgesItself`. */
  acknowledgesItself: boolean | undefined;
  /** Human-readable description of the component, for the log line. */
  description: string;
  kind: Extract<InteractionKind, 'button' | 'select_menu'>;
  /** The matched customId prefix, which is the catalog entry's name. */
  name: string;
  parameters: HandledInteractionParameter[];
  isPrivate: boolean;
}

/** What the dispatcher logs and records about one component interaction. */
export type ComponentDetails = Pick<
  ReplyWithHandlerOptions,
  'description' | 'kind' | 'name' | 'parameters' | 'isPrivate'
>;
