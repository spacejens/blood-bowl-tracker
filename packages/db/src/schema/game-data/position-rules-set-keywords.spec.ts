import { describe, it } from 'vitest';

import { expectUniqueConstraint } from '../../test-helpers/schema-assertions.test-helpers.js';
import { positionRulesSetKeywords } from './position-rules-set-keywords';

describe('position_rules_set_keywords', () => {
  it('is unique on (position_rules_set_id, keyword_id)', () => {
    expectUniqueConstraint(positionRulesSetKeywords, {
      name: 'position_rules_set_keywords_position_rules_set_id_keyword_id',
      columns: ['position_rules_set_id', 'keyword_id'],
    });
  });
});
