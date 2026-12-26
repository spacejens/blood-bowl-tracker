import { defined } from '@blood-bowl-tracker/test-support';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { checkSql } from '../../test-helpers/schema-assertions.test-helpers.js';
import { matchEvents } from './match-events';

describe('match_events', () => {
  it('requires exactly an event type, or an action and/or consequence type', () => {
    const config = getTableConfig(matchEvents);
    expect(config.checks).toHaveLength(1);
    const check = defined(config.checks[0]);
    expect(check.name).toBe('match_events_action_or_consequence');
    expect(checkSql(matchEvents, check.name)).toBe(
      '("event_type" IS NOT NULL AND "action_type" IS NULL AND "consequence_type" IS NULL) OR ("event_type" IS NULL AND ("action_type" IS NOT NULL OR "consequence_type" IS NOT NULL))',
    );
  });
});
