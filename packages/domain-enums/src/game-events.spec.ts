import { describe, expect, expectTypeOf, it } from 'vitest';

import type {
  GameEventGiveUpResolution,
  GameEventOrigin,
  GameEventType,
} from './game-events';
import {
  GAME_EVENT_GIVE_UP_RESOLUTIONS,
  GAME_EVENT_ORIGINS,
  GAME_EVENT_TYPES,
} from './game-events';

describe('GAME_EVENT_TYPES', () => {
  it('lists the event types the bus carries', () => {
    expect(GAME_EVENT_TYPES).toEqual([
      'player_status_changed',
      'player_killed',
      'era_ended',
    ]);
  });

  it('has no duplicate values', () => {
    expect(new Set(GAME_EVENT_TYPES).size).toBe(GAME_EVENT_TYPES.length);
  });

  it('types GameEventType as exactly its listed values', () => {
    expectTypeOf<GameEventType>().toEqualTypeOf<
      'player_status_changed' | 'player_killed' | 'era_ended'
    >();
  });
});

describe('GAME_EVENT_ORIGINS', () => {
  it('lists every source a game event can come from', () => {
    expect(GAME_EVENT_ORIGINS).toEqual([
      'bbl-import',
      'tp-import',
      'manual-import',
      'tp-live',
      'bot',
      'clock',
    ]);
  });

  it('has no duplicate values', () => {
    expect(new Set(GAME_EVENT_ORIGINS).size).toBe(GAME_EVENT_ORIGINS.length);
  });

  it('types GameEventOrigin as exactly its listed values', () => {
    expectTypeOf<GameEventOrigin>().toEqualTypeOf<
      'bbl-import' | 'tp-import' | 'manual-import' | 'tp-live' | 'bot' | 'clock'
    >();
  });
});

describe('GAME_EVENT_GIVE_UP_RESOLUTIONS', () => {
  it('lists how a given-up delivery can be resolved', () => {
    expect(GAME_EVENT_GIVE_UP_RESOLUTIONS).toEqual(['retried', 'dismissed']);
  });

  it('types GameEventGiveUpResolution as exactly its listed values', () => {
    expectTypeOf<GameEventGiveUpResolution>().toEqualTypeOf<
      'retried' | 'dismissed'
    >();
  });
});
