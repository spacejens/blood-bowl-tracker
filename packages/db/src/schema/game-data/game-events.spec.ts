import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { historyRegistry } from '../history';
import { eraEndEvents } from './era-end-events';
import {
  GAME_EVENT_SUBSCRIBER_NAME_MAX_LENGTH,
  gameEventCursors,
} from './game-event-cursors';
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

  it('records the inserting transaction id by default', () => {
    expect(column('tx_id')?.getSQLType()).toBe('xid8');
    expect(column('tx_id')?.notNull).toBe(true);
    expect(column('tx_id')?.hasDefault).toBe(true);
  });

  it('indexes the delivery order (tx_id, id)', () => {
    const [orderIndex] = config.indexes;
    expect(config.indexes).toHaveLength(1);
    expect(orderIndex.config.name).toBe('game_events_tx_id_id_index');
    expect(
      orderIndex.config.columns.map((c) => (c as { name: string }).name),
    ).toEqual(['tx_id', 'id']);
  });

  it('is not history-tracked', () => {
    expect(
      historyRegistry.some((entry) => entry.tableName === 'game_events'),
    ).toBe(false);
    expect(column('history_version')).toBeUndefined();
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

  it('keeps one last delivered (tx_id, id) position per subscriber', () => {
    expect(column('subscriber')?.notNull).toBe(true);
    expect(column('subscriber')?.isUnique).toBe(true);
    expect(column('subscriber')?.getSQLType()).toBe(
      `varchar(${GAME_EVENT_SUBSCRIBER_NAME_MAX_LENGTH})`,
    );
    expect(column('last_tx_id')?.getSQLType()).toBe('xid8');
    expect(column('last_tx_id')?.notNull).toBe(true);
    expect(column('last_event_id')?.notNull).toBe(true);
  });

  it('is not history-tracked', () => {
    expect(
      historyRegistry.some((entry) => entry.tableName === 'game_event_cursors'),
    ).toBe(false);
    expect(column('history_version')).toBeUndefined();
  });
});

describe('era_end_events', () => {
  const config = getTableConfig(eraEndEvents);
  const column = (name: string) => config.columns.find((c) => c.name === name);

  it('records each era at most once', () => {
    expect(column('era_id')?.notNull).toBe(true);
    expect(column('era_id')?.isUnique).toBe(true);
  });

  it('is history-tracked', () => {
    expect(
      historyRegistry.some((entry) => entry.tableName === 'era_end_events'),
    ).toBe(true);
  });
});
