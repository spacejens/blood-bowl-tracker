import { describe, expect, it } from 'vitest';

import { UNEXPLAINED_PLAYER_GAPS } from './unexplained-player-gaps';

describe('UNEXPLAINED_PLAYER_GAPS', () => {
  it('is a non-zero SPP adjustment', () => {
    expect(UNEXPLAINED_PLAYER_GAPS).toEqual([
      { column: 'spp_adjustment', test: 'ne0' },
    ]);
  });
});
