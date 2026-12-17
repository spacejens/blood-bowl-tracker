import { describe, expect, it } from 'vitest';

import { PlayerLookupResultSchema } from './player-lookup';

describe('PlayerLookupResultSchema', () => {
  it('accepts a found result carrying id, team era and era', () => {
    expect(
      PlayerLookupResultSchema.parse({
        found: true,
        id: 7,
        teamEraId: 40,
        eraId: 3,
      }),
    ).toEqual({ found: true, id: 7, teamEraId: 40, eraId: 3 });
  });

  it('accepts a not-found result with nothing else', () => {
    expect(PlayerLookupResultSchema.parse({ found: false })).toEqual({
      found: false,
    });
  });

  it('rejects a found result missing its team era or era', () => {
    expect(() =>
      PlayerLookupResultSchema.parse({ found: true, id: 7, eraId: 3 }),
    ).toThrow();
    expect(() =>
      PlayerLookupResultSchema.parse({ found: true, id: 7, teamEraId: 40 }),
    ).toThrow();
  });
});
