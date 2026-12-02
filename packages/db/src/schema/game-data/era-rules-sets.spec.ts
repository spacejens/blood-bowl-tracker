import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { eraRulesSets } from './era-rules-sets';

describe('era_rules_sets', () => {
  it('is unique on (era_id, rules_set_id)', () => {
    const config = getTableConfig(eraRulesSets);
    expect(config.uniqueConstraints).toHaveLength(1);
    const constraint = config.uniqueConstraints[0];
    expect(constraint.name).toBe('era_rules_sets_era_id_rules_set_id_unique');
    expect(constraint.columns.map((c) => c.name)).toEqual([
      'era_id',
      'rules_set_id',
    ]);
  });
});
