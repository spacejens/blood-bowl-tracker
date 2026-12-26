import { Injectable } from '@nestjs/common';

import type { SkillNameRow } from './fill-plan.types';
import type { TpSkillIdRow } from './snapshot-fill.types';

export interface SnapshotSkill {
  skillId: number;
  /** The skill's stored name; undefined when it has no single canonical Name id. */
  skillName: string | undefined;
  /**
   * Its one Name id, or when it has several the one equal to its stored name;
   * undefined when there is no such single id.
   */
  nameId: string | undefined;
  /** Whether some player or position holds it with a variant. */
  attributed: boolean;
}

export interface ResolveSnapshotSkillsInput {
  /** The snapshot's skillMasterIds. */
  masterIds: readonly number[];
  tpSkillIds: readonly TpSkillIdRow[];
  skillNames: readonly SkillNameRow[];
  attributedSkillIds: ReadonlySet<number>;
}

/**
 * Resolves a roster snapshot's skillMasterIds the way import-tp-server's
 * TpSkillIdLookupService does: each id names the one stored skill carrying
 * it as a `tourplay.net` external id. An id no skill carries, or several
 * do, leaves the whole player unresolved. Each skill comes with its Name id
 * when it has exactly one, or else the one equal to its stored name (spelling
 * variants are aliases of it), and with whether it is held with a variant
 * anywhere, which a snapshot cannot show.
 *
 * Pure decision logic, with no I/O and no dependencies.
 */
@Injectable()
export class SnapshotSkillResolverService {
  resolve(input: ResolveSnapshotSkillsInput): SnapshotSkill[] | undefined {
    const skills: SnapshotSkill[] = [];
    for (const masterId of input.masterIds) {
      const skillIds = new Set(
        input.tpSkillIds
          .filter((row) => row.masterId === String(masterId))
          .map((row) => row.skillId),
      );
      const skillId = [...skillIds].at(0);
      if (skillId === undefined || skillIds.size > 1) {
        return undefined;
      }
      skills.push(this.named(skillId, input));
    }
    return skills;
  }

  private named(
    skillId: number,
    input: ResolveSnapshotSkillsInput,
  ): SnapshotSkill {
    const names = input.skillNames.filter((row) => row.skillId === skillId);
    const ids = new Set(names.map((row) => row.nameId));
    const canonical =
      ids.size === 1
        ? names[0]
        : names.find((row) => row.nameId === row.skillName);
    return {
      skillId,
      skillName: canonical?.skillName,
      nameId: canonical?.nameId,
      attributed: input.attributedSkillIds.has(skillId),
    };
  }
}
