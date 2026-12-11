import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { eraEndEvents } from './era-end-events';
import { gameEventCursors } from './game-event-cursors';
import {
  gameEventOriginEnum,
  gameEvents,
  gameEventTypeEnum,
} from './game-events';

describe('game_events', () => {
  const config = getTableConfig(gameEvents);
  const column = (name: string) => config.columns.find((c) => c.name === name);

  it('is named game_events in the game_data schema', () => {
    expect(config.schema).toBe('game_data');
    expect(config.name).toBe('game_events');
  });

  it('stores type, origin, occurrence time, schema version, payload and poison mark', () => {
    expect(column('type')?.notNull).toBe(true);
    expect(column('origin')?.notNull).toBe(true);
    expect(column('occurred_at')?.notNull).toBe(true);
    expect(column('occurred_at')?.hasDefault).toBe(true);
    expect(column('schema_version')?.notNull).toBe(true);
    expect(column('payload')?.getSQLType()).toBe('jsonb');
    expect(column('payload')?.notNull).toBe(true);
    expect(column('poison_reported_at')?.notNull).toBe(false);
  });

  it('builds its enums from domain-enums', () => {
    expect(gameEventTypeEnum.enumValues).toEqual([
      'player_status_changed',
      'player_killed',
      'era_ended',
    ]);
    expect(gameEventOriginEnum.enumValues).toContain('clock');
  });
});

describe('game_event_cursors', () => {
  const config = getTableConfig(gameEventCursors);
  const column = (name: string) => config.columns.find((c) => c.name === name);

  it('keeps one last delivered event id per subscriber', () => {
    expect(column('subscriber')?.notNull).toBe(true);
    expect(column('subscriber')?.isUnique).toBe(true);
    expect(column('last_event_id')?.notNull).toBe(true);
  });
});

describe('era_end_events', () => {
  const config = getTableConfig(eraEndEvents);
  const column = (name: string) => config.columns.find((c) => c.name === name);

  it('records each era at most once', () => {
    expect(column('era_id')?.notNull).toBe(true);
    expect(column('era_id')?.isUnique).toBe(true);
  });
});
