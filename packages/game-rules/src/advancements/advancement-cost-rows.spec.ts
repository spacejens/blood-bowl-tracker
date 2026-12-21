import type {
  AdvancementKind,
  PlayerSkillSource,
} from '@blood-bowl-tracker/domain-enums';
import { describe, expectTypeOf, it } from 'vitest';

import type {
  AdvancementRow,
  ApplicableAdvancementCost,
  PricingCostRow,
  StoredAdvancementCost,
} from '../index';

describe('advancement cost rows', () => {
  it('prices from an applicable cost plus the league it belongs to', () => {
    expectTypeOf<PricingCostRow>().toEqualTypeOf<
      ApplicableAdvancementCost & { leagueId: number | null }
    >();
  });

  it('stores a pricing row under its rules set', () => {
    interface Stored {
      rulesSetId: number;
      leagueId: number | null;
      advancementNumber: number;
      advancementKind: AdvancementKind;
      skillId: number | null;
      sppCost: number;
    }
    expectTypeOf<StoredAdvancementCost>().toExtend<Stored>();
    expectTypeOf<Stored>().toExtend<StoredAdvancementCost>();
  });

  it('names one advancement row of a player', () => {
    interface Row {
      id: number;
      skillId: number | null;
      source: PlayerSkillSource;
      isFreeExtra: boolean;
      advancementOrder: number | null;
      orderConfirmed: boolean;
    }
    expectTypeOf<AdvancementRow>().toExtend<Row>();
    expectTypeOf<Row>().toExtend<AdvancementRow>();
  });
});
