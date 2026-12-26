import { defined } from '@blood-bowl-tracker/test-support';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import {
  checkSql,
  expectUniqueConstraint,
} from '../../test-helpers/schema-assertions.test-helpers.js';
import { historyRegistry } from '../history';
import { GAME_EVENT_SUBSCRIBER_NAME_MAX_LENGTH } from './game-event-cursors';
import {
  gameEventGiveUpResolutionEnum,
  gameEventGiveUps,
} from './game-event-give-ups';

describe('game_event_give_ups', () => {
  const config = getTableConfig(gameEventGiveUps);
  const column = (name: string) => config.columns.find((c) => c.name === name);

  it('is named game_event_give_ups in the game_events schema', () => {
    expect(config.schema).toBe('game_events');
    expect(config.name).toBe('game_event_give_ups');
  });

  it('stores the subscriber, event, attempts, last error and give-up time', () => {
    expect(column('subscriber')?.notNull).toBe(true);
    expect(column('subscriber')?.getSQLType()).toBe(
      `varchar(${GAME_EVENT_SUBSCRIBER_NAME_MAX_LENGTH})`,
    );
    expect(column('event_id')?.notNull).toBe(true);
    expect(column('attempts')?.notNull).toBe(true);
    expect(column('last_error')?.getSQLType()).toBe('text');
    expect(column('last_error')?.notNull).toBe(true);
    expect(column('given_up_at')?.notNull).toBe(true);
    expect(column('given_up_at')?.hasDefault).toBe(true);
  });

  it('leaves the resolution columns empty until resolved', () => {
    expect(column('resolved_at')?.notNull).toBe(false);
    expect(column('resolution')?.notNull).toBe(false);
  });

  it('references its event and restricts deleting it', () => {
    expect(config.foreignKeys).toHaveLength(1);
    const foreignKey = defined(config.foreignKeys[0]);
    const reference = foreignKey.reference();
    expect(reference.columns.map((c) => c.name)).toEqual(['event_id']);
    expect(getTableConfig(reference.foreignTable).name).toBe('game_events');
    expect(reference.foreignColumns.map((c) => c.name)).toEqual(['id']);
    expect(foreignKey.onDelete).toBe('restrict');
  });

  it('holds one give-up per subscriber and event', () => {
    expectUniqueConstraint(gameEventGiveUps, {
      name: 'game_event_give_ups_subscriber_event_id_unique',
      columns: ['subscriber', 'event_id'],
    });
  });

  it('indexes event_id, for event lookups and the foreign key check on delete', () => {
    expect(config.indexes).toHaveLength(1);
    const eventIndex = defined(config.indexes[0]);
    expect(eventIndex.config.name).toBe('game_event_give_ups_event_id_index');
    expect(
      eventIndex.config.columns.map((c) => (c as { name: string }).name),
    ).toEqual(['event_id']);
  });

  it('sets resolved_at and resolution together', () => {
    expect(
      checkSql(gameEventGiveUps, 'game_event_give_ups_resolved_together'),
    ).toBe('("resolved_at" IS NULL) = ("resolution" IS NULL)');
  });

  it('is not history-tracked', () => {
    expect(
      historyRegistry.some(
        (entry) => entry.tableName === 'game_event_give_ups',
      ),
    ).toBe(false);
    expect(column('history_version')).toBeUndefined();
  });

  it('builds its resolution enum from domain-enums, in the game_events schema', () => {
    expect(gameEventGiveUpResolutionEnum.schema).toBe('game_events');
    expect(gameEventGiveUpResolutionEnum.enumValues).toEqual([
      'retried',
      'dismissed',
    ]);
  });
});
