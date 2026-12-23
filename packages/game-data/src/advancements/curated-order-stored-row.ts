import type {
  PlayerCharacteristic,
  PlayerSkillSource,
} from '@blood-bowl-tracker/domain-enums';

/** One stored advancement row of a player, as matching a curated order reads it. */
export interface CuratedOrderStoredRow {
  id: number;
  skillId: number | null;
  characteristic: PlayerCharacteristic | null;
  attributeValue: string | null;
  source: PlayerSkillSource;
  isFreeExtra: boolean;
  removed: boolean;
}
