import type { GameEventType } from '@blood-bowl-tracker/domain-enums';
import { GAME_EVENT_TYPES } from '@blood-bowl-tracker/domain-enums';
import { describe, expect, expectTypeOf, it } from 'vitest';

import type { GameEvent } from './game-event-schema';
import { gameEventSchema } from './game-event-schema';

describe('gameEventSchema', () => {
  it('has one member per domain event type', () => {
    expectTypeOf<GameEvent['type']>().toEqualTypeOf<GameEventType>();
    expect(
      gameEventSchema.options.map((o) => o.shape.type.value).sort(),
    ).toEqual([...GAME_EVENT_TYPES].sort());
  });

  it('accepts a status change from an unknown status', () => {
    const event = {
      type: 'player_status_changed',
      payload: { playerId: 1, from: null, to: 'dead' },
    };
    expect(gameEventSchema.parse(event)).toEqual(event);
  });

  it('rejects a status change to an unknown status', () => {
    expect(() =>
      gameEventSchema.parse({
        type: 'player_status_changed',
        payload: { playerId: 1, from: null, to: 'eaten' },
      }),
    ).toThrow();
  });

  it('accepts a kill without a known killer', () => {
    const event = {
      type: 'player_killed',
      payload: { playerId: 1, matchId: 2 },
    };
    expect(gameEventSchema.parse(event)).toEqual(event);
  });

  it('accepts a kill naming the killer and their team era', () => {
    const event = {
      type: 'player_killed',
      payload: {
        playerId: 1,
        matchId: 2,
        killerPlayerId: 3,
        killerTeamEraId: 4,
      },
    };
    expect(gameEventSchema.parse(event)).toEqual(event);
  });

  it('accepts an era end', () => {
    expect(
      gameEventSchema.parse({ type: 'era_ended', payload: { eraId: 5 } }),
    ).toEqual({ type: 'era_ended', payload: { eraId: 5 } });
  });

  it('rejects unknown payload keys, so a typo fails loudly', () => {
    expect(() =>
      gameEventSchema.parse({
        type: 'era_ended',
        payload: { eraId: 5, era: 5 },
      }),
    ).toThrow();
  });

  it('rejects a non-integer id', () => {
    expect(() =>
      gameEventSchema.parse({ type: 'era_ended', payload: { eraId: 1.5 } }),
    ).toThrow();
  });
});
