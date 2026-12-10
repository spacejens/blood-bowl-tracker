import type { InteractionReplyOptions } from 'discord.js';

/**
 * What a button or select-menu handler returns when it has already answered
 * the interaction itself, such as by updating the message the component is
 * on, so the dispatcher must send nothing further. The dispatcher compares it
 * by identity, so a handler must return this exact object.
 */
export const ALREADY_ANSWERED_REPLY: InteractionReplyOptions = Object.freeze(
  {},
);
