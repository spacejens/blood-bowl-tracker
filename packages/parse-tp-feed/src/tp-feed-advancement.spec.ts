import type {
  PlayerCharacteristic,
  PlayerSkillSource,
  SkillAccess,
} from '@blood-bowl-tracker/domain-enums';
import { describe, expectTypeOf, it } from 'vitest';

import type {
  TpFeedAdvancementCategory,
  TpFeedAdvancementSelection,
  TpFeedCharacteristic,
} from './tp-feed-advancement';

describe('TP feed advancement types', () => {
  it('names a characteristic exactly as domain-enums does', () => {
    expectTypeOf<TpFeedCharacteristic>().toEqualTypeOf<PlayerCharacteristic>();
  });

  it('takes its selection from the player skill sources', () => {
    expectTypeOf<TpFeedAdvancementSelection>().toEqualTypeOf<
      Extract<PlayerSkillSource, 'random' | 'chosen'>
    >();
    expectTypeOf<TpFeedAdvancementSelection>().toEqualTypeOf<
      'random' | 'chosen'
    >();
  });

  it('adds only the feed-only characteristics category to the skill access levels', () => {
    expectTypeOf<TpFeedAdvancementCategory>().toEqualTypeOf<
      SkillAccess | 'characteristics'
    >();
  });
});
