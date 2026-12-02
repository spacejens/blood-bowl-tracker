import { describe, it } from 'vitest';

import { expectUniqueConstraint } from '../../test-helpers/schema-assertions.test-helpers.js';
import { positionRulesSetSkills } from './position-rules-set-skills';

describe('position_rules_set_skills', () => {
  it('is unique on (position_rules_set_id, skill_id)', () => {
    expectUniqueConstraint(positionRulesSetSkills, {
      name: 'position_rules_set_skills_position_rules_set_id_skill_id_unique',
      columns: ['position_rules_set_id', 'skill_id'],
    });
  });
});
