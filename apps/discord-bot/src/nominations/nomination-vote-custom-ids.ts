/**
 * Routing prefixes of the voting components. The remainder is
 * `<competition id>:<round>`, for a page or menu followed by its number. The
 * round is part of it so that an old ballot's button cannot vote in a re-vote.
 * Must not overlap any other registered prefix: component handlers match by
 * `startsWith`, first registered wins.
 */
export const VOTE_OPEN_CUSTOM_ID_PREFIX = 'nomination-vote:open:';
export const VOTE_PAGE_CUSTOM_ID_PREFIX = 'nomination-vote:page:';
export const VOTE_PICK_CUSTOM_ID_PREFIX = 'nomination-vote:pick:';
