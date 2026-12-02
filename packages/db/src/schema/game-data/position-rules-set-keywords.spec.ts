import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { positionRulesSetKeywords } from './position-rules-set-keywords';

describe('position_rules_set_keywords', () => {
  it('is unique on (position_rules_set_id, keyword_id)', () => {
    const config = getTableConfig(positionRulesSetKeywords);
    expect(config.uniqueConstraints).toHaveLength(1);
    const constraint = config.uniqueConstraints[0];
    expect(constraint.name).toBe(
      'position_rules_set_keywords_position_rules_set_id_keyword_id',
    );
    expect(constraint.columns.map((c) => c.name)).toEqual([
      'position_rules_set_id',
      'keyword_id',
    ]);
  });
});
