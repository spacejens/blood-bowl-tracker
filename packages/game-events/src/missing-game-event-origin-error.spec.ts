import { describe, expect, it } from 'vitest';

import { MissingGameEventOriginError } from './missing-game-event-origin-error';

describe('MissingGameEventOriginError', () => {
  it('is an Error with its own name', () => {
    const error = new MissingGameEventOriginError('era_ended');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('MissingGameEventOriginError');
  });

  it('names the event type in its message', () => {
    expect(new MissingGameEventOriginError('era_ended').message).toBe(
      "Cannot publish game event 'era_ended': no game event origin is set for this work",
    );
  });
});
