import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { expectUniqueConstraint } from '../../test-helpers/schema-assertions.test-helpers.js';
import { skillRulesSets } from './skill-rules-sets';

describe('skill_rules_sets', () => {
  const config = getTableConfig(skillRulesSets);

  it('is unique on (skill_id, rules_set_id)', () => {
    expectUniqueConstraint(skillRulesSets, {
      name: 'skill_rules_sets_skill_id_rules_set_id_unique',
      columns: ['skill_id', 'rules_set_id'],
    });
  });

  it('defaults is_elite to false and keeps it not null', () => {
    const column = config.columns.find((c) => c.name === 'is_elite');
    expect(column?.notNull).toBe(true);
    expect(column?.default).toBe(false);
  });
});
