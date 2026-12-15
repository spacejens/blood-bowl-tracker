/**
 * Routing prefixes for the `/givenupevents` buttons. The dynamic remainder is
 * the `game_event_give_ups.id` the button acts on; nothing else is encoded,
 * because the give-up is re-read when the button is clicked.
 *
 * Must not overlap any other registered prefix: `DiscordClientService`
 * matches component handlers by `startsWith`, first registered wins. The
 * `admin:` namespace keeps them clear of the `debug:` and deepdive prefixes.
 */
export const GIVE_UP_REPLAY_CUSTOM_ID_PREFIX = 'admin:giveup:replay:';
export const GIVE_UP_DISMISS_CUSTOM_ID_PREFIX = 'admin:giveup:dismiss:';
