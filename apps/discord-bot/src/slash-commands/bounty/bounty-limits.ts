/** The largest amount the `bounties.amount` integer column holds. */
export const MAX_BOUNTY_AMOUNT = 2_147_483_647;

/** The longest reason an admin command accepts. */
export const MAX_BOUNTY_REASON_LENGTH = 1000;

/**
 * The largest player photo a bounty command accepts, below Discord's
 * default upload limit for bots, since the photo is uploaded again with
 * every announcement.
 */
export const MAX_BOUNTY_PHOTO_BYTES = 8 * 1024 * 1024;
