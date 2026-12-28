/**
 * Routing prefix for the `/nominations` page buttons. The dynamic remainder
 * is `<competition id>:<1-based page>` - nothing else, because the list is
 * read again on every click.
 *
 * Must not overlap any other registered prefix: `DiscordClientService`
 * matches component handlers by `startsWith`, first registered wins.
 */
export const NOMINATIONS_PAGE_CUSTOM_ID_PREFIX = 'nominations:page:';
