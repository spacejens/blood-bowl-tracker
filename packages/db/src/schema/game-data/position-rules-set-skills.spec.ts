import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { positionRulesSetSkills } from './position-rules-set-skills';

describe('position_rules_set_skills', () => {
  it('is unique on (position_rules_set_id, skill_id)', () => {
    const config = getTableConfig(positionRulesSetSkills);
    expect(config.uniqueConstraints).toHaveLength(1);
    const constraint = config.uniqueConstraints[0];
    expect(constraint.name).toBe(
      'position_rules_set_skills_position_rules_set_id_skill_id_unique',
    );
    expect(constraint.columns.map((c) => c.name)).toEqual([
      'position_rules_set_id',
      'skill_id',
    ]);
  });
});
