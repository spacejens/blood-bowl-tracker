/**
 * A game event was published outside any origin context: an entry point
 * that writes game data forgot to set one. A programming error, thrown so
 * the write it belongs to rolls back rather than commit without its event.
 */
export class MissingGameEventOriginError extends Error {
  constructor(type: string) {
    super(
      `Cannot publish game event '${type}': no game event origin is set for this work`,
    );
    this.name = 'MissingGameEventOriginError';
  }
}
