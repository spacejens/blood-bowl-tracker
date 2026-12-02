import { describe, it } from 'vitest';

import { expectUniqueConstraint } from '../../test-helpers/schema-assertions.test-helpers.js';
import { eraRulesSets } from './era-rules-sets';

describe('era_rules_sets', () => {
  it('is unique on (era_id, rules_set_id)', () => {
    expectUniqueConstraint(eraRulesSets, {
      name: 'era_rules_sets_era_id_rules_set_id_unique',
      columns: ['era_id', 'rules_set_id'],
    });
  });
});
