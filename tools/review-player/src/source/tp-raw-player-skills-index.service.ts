import type { PlayerCharacteristicCounts } from '@blood-bowl-tracker/domain-enums';
import {
  TpFileNameService,
  TpFilesReaderService,
} from '@blood-bowl-tracker/read-tp-files';
import { LenientPropertyService } from '@blood-bowl-tracker/review-harness';
import { Injectable } from '@nestjs/common';

import { ReviewPlayerConfigService } from '../config/review-player-config.service';
import type { RawCharacteristicIncreases } from './bbl-player-skills-cell.service';
import { TpAttributeModifiersReaderService } from './tp-attribute-modifiers-reader.service';
import { TpSkillMasterNamesService } from './tp-skill-master-names.service';

/** One skill on a TP roster entry or its position template. */
export interface TpRawPlayerSkill {
  skillMasterId: number;
  /**
   * From the entry's own embedded `skillMaster`; undefined when it carried
   * none.
   */
  name: string | undefined;
  attributeValue: string | undefined;
  /**
   * OR of the entry's own embedded `skillMaster.isElite` and
   * `TpSkillMasterNamesService`'s scanned master index. The local embedding
   * at this path is a partial record that essentially never carries
   * `isElite: true`, even for skills that genuinely are elite — the master
   * index, built by scanning every embedding of the same id across every
   * roster file, is the reliable source. NOT the per-pick `isElite` field
   * some skill entries also carry — that field essentially never agrees with
   * the master's across real data.
   */
  isElite: boolean;
}

/** One skill the player gained. */
export interface TpRawGainedSkill extends TpRawPlayerSkill {
  /**
   * TP's own record of whether the advancement was randomly rolled rather
   * than freely chosen. Undefined when the entry carried no such field, which
   * is not the same as "chosen" and is never guessed at.
   */
  isRandom: boolean | undefined;
  /**
   * TP's `isExtra` flag: true on a skill granted on top of the player's
   * advancements (such as Hatred). Absent when the entry carried no boolean.
   */
  isExtra?: boolean;
}

/** Everything TP's roster files say about one player's advancements. */
export interface TpRawPlayerAdvancements {
  startingSkills: TpRawPlayerSkill[];
  gainedSkills: TpRawGainedSkill[];
  /**
   * Per-characteristic improvement against the position template: current
   * minus template for MA/ST/AV, template minus current for AG/PA (a roll
   * target improves downwards), clamped at zero.
   *
   * DERIVED, not reported. A reduction (injury) and an advancement on the
   * same characteristic cancel out here. It is shown for orientation, only
   * when the roster does not state its players' modifiers
   * (`reportedImprovements` is undefined), and never compared against the
   * stored characteristic increase rows.
   */
  characteristicDiffs: RawCharacteristicIncreases;
  /**
   * TP's own count of improvements per characteristic, or undefined when
   * the roster file states no modifiers for any player.
   */
  reportedImprovements: PlayerCharacteristicCounts | undefined;
  /** False when the roster entry carried no position template at all. */
  hasTemplate: boolean;
}

/**
 * The SPP fields of the roster entry the advancements came from, verbatim.
 * Each is undefined when the entry carried no numeric value — never coerced
 * to 0. What `starPlayerPoints` means is documented in
 * `docs/import-tp/file-format-rosters.md`.
 */
export interface TpRawSppFigures {
  totalStarPlayerPoints: number | undefined;
  starPlayerPoints: number | undefined;
  pendingImprovements: number | undefined;
}

/** One indexed line-up: its tie-break key and what the index serves. */
interface IndexedLineUp {
  totalStarPlayerPoints: number;
  advancements: TpRawPlayerAdvancements;
  sppFigures: TpRawSppFigures;
}

/**
 * A roster-file-only index of every player's skills, keyed by TP line-up id.
 *
 * TP puts a player's starting skills on the entry's nested `lineUpMaster`
 * (the position template) and their gained skills on the entry's own
 * `skills[]`, each with an embedded `skillMaster` carrying the display name
 * and, on BB2025 skills, TP's `isElite` marker. Only `rosters_<id>.json`
 * files carry any of this — the `lineUps[]` snapshots inside match files do
 * not — so this scans those files only, which is also why it is a separate
 * index from `TpRawPlayerIndexService` rather than more fields on it.
 *
 * A line-up id can appear in several roster files with disagreeing values —
 * the same team's roster file can carry the identical number across two
 * unrelated competitions (TP appears to number these per team, not per
 * upload), so the filename cannot be trusted as a recency signal at all.
 * Instead, ties are broken by each entry's own `totalStarPlayerPoints`: it
 * only ever grows over a player's career, so the higher value is always the
 * more complete, more recent snapshot.
 *
 * At the exact same `totalStarPlayerPoints`, a snapshot from a file that
 * states modifiers, the current TP data format, goes before one without.
 * Otherwise two snapshots that disagree are an anomaly TP gives no further
 * signal to resolve — the sorted file listings make which one wins
 * at least reproducible across runs and platforms, but it is still an
 * arbitrary pick, not a verified "more recent" one. This tool surfaces
 * disagreements between the raw and imported sides; it does not also try to
 * arbitrate between two raw sources that disagree with each other.
 *
 * It also keeps that snapshot's SPP fields, served by `sppFiguresFor`, so the
 * unspent figure a reviewer reads comes from the same entry as the gained
 * skills beside it.
 *
 * Every shape check is defensive: this reads unvalidated JSON straight off
 * disk, and a raw panel that throws is strictly worse for a reviewer than one
 * that shows a gap. Deliberately does not use `packages/parse-tp` — that
 * parser's reading of these files is code under review.
 */
@Injectable()
export class TpRawPlayerSkillsIndexService {
  private index: Promise<Map<number, IndexedLineUp>> | undefined;

  constructor(
    private readonly config: ReviewPlayerConfigService,
    private readonly skillMasterNames: TpSkillMasterNamesService,
    private readonly tpFiles: TpFilesReaderService,
    private readonly names: TpFileNameService,
    private readonly properties: LenientPropertyService,
    private readonly modifiers: TpAttributeModifiersReaderService,
  ) {}

  async advancementsFor(
    externalId: string,
  ): Promise<TpRawPlayerAdvancements | undefined> {
    const lineUpId = Number(externalId);
    if (!Number.isInteger(lineUpId)) {
      return undefined;
    }
    this.index ??= this.buildIndex();
    return (await this.index).get(lineUpId)?.advancements;
  }

  async sppFiguresFor(
    externalId: string,
  ): Promise<TpRawSppFigures | undefined> {
    const lineUpId = Number(externalId);
    if (!Number.isInteger(lineUpId)) {
      return undefined;
    }
    this.index ??= this.buildIndex();
    return (await this.index).get(lineUpId)?.sppFigures;
  }

  private async buildIndex(): Promise<Map<number, IndexedLineUp>> {
    const players = new Map<number, IndexedLineUp>();
    const dataDir = this.config.getDataDir('tp');
    // Listings are sorted, so which of two equal snapshots wins is reproducible.
    for (const era of await this.tpFiles.listEras(dataDir)) {
      for (const competition of await this.tpFiles.listCompetitions(
        dataDir,
        era,
      )) {
        for (const name of await this.tpFiles.listFiles(
          dataDir,
          era,
          competition,
        )) {
          if (this.names.classify(name).kind === 'rosters') {
            const body = await this.readOrUndefined(dataDir, [
              era,
              competition,
              name,
            ]);
            await this.absorb(players, body);
          }
        }
      }
    }
    return players;
  }

  private async absorb(
    players: Map<number, IndexedLineUp>,
    file: unknown,
  ): Promise<void> {
    const lineUps = this.arrayProperty(file, 'lineUps');
    const statesModifiers = this.modifiers.statedBy(lineUps);
    for (const entry of lineUps) {
      const id = this.properties.property(entry, 'id');
      if (typeof id !== 'number') {
        continue;
      }
      const totalStarPlayerPoints =
        this.numberProperty(entry, 'totalStarPlayerPoints') ?? 0;
      const existing = players.get(id);
      if (
        existing !== undefined &&
        (existing.totalStarPlayerPoints > totalStarPlayerPoints ||
          (existing.totalStarPlayerPoints === totalStarPlayerPoints &&
            (existing.advancements.reportedImprovements !== undefined ||
              !statesModifiers)))
      ) {
        continue;
      }
      players.set(id, {
        totalStarPlayerPoints,
        advancements: await this.advancements(entry, statesModifiers),
        sppFigures: {
          totalStarPlayerPoints: this.numberProperty(
            entry,
            'totalStarPlayerPoints',
          ),
          starPlayerPoints: this.numberProperty(entry, 'starPlayerPoints'),
          pendingImprovements: this.numberProperty(
            entry,
            'pendingImprovements',
          ),
        },
      });
    }
  }

  private async advancements(
    entry: unknown,
    statesModifiers: boolean,
  ): Promise<TpRawPlayerAdvancements> {
    const template = this.properties.property(entry, 'lineUpMaster');
    const hasTemplate = typeof template === 'object' && template !== null;
    const startingSkills = (
      await Promise.all(
        this.arrayProperty(template, 'skills').map((skill) =>
          this.skill(skill),
        ),
      )
    ).flat();
    const gainedSkills = (
      await Promise.all(
        this.arrayProperty(entry, 'skills').map(async (skill) => {
          const base = (await this.skill(skill)).at(0);
          if (base === undefined) {
            return [];
          }
          const isRandom = this.properties.property(skill, 'isRandom');
          const isExtra = this.properties.property(skill, 'isExtra');
          return [
            {
              ...base,
              isRandom: typeof isRandom === 'boolean' ? isRandom : undefined,
              ...(typeof isExtra === 'boolean' ? { isExtra } : {}),
            },
          ];
        }),
      )
    ).flat();
    return {
      startingSkills,
      gainedSkills,
      characteristicDiffs: this.diffs(entry, template, hasTemplate),
      reportedImprovements: statesModifiers
        ? this.modifiers.countsOf(entry).improvements
        : undefined,
      hasTemplate,
    };
  }

  /** One skill ref, or nothing when the entry has no usable id. */
  private async skill(skill: unknown): Promise<TpRawPlayerSkill[]> {
    const skillMasterId = this.properties.property(skill, 'skillMasterId');
    if (typeof skillMasterId !== 'number') {
      return [];
    }
    const skillMaster = this.properties.property(skill, 'skillMaster');
    const name = this.properties.property(skillMaster, 'name');
    const value = this.properties.property(
      this.properties.property(skill, 'skillAttributeMaster'),
      'value',
    );
    const localIsElite =
      this.properties.property(skillMaster, 'isElite') === true;
    const master = await this.skillMasterNames.masterFor(skillMasterId);
    return [
      {
        skillMasterId,
        name: typeof name === 'string' && name !== '' ? name : undefined,
        attributeValue: typeof value === 'string' ? value : undefined,
        isElite: localIsElite || (master?.isElite ?? false),
      },
    ];
  }

  /**
   * Current minus template per characteristic, clamped at zero. AG and PA are
   * roll targets under every rules set TP covers, so an improvement LOWERS
   * the number and the subtraction runs the other way.
   *
   * A characteristic missing (or non-numeric) on either side is reported as
   * no improvement rather than coerced to zero: subtracting a fabricated zero
   * would report a false increase for whichever side actually had a real
   * value, e.g. a current AV of 10 against a missing template AV would
   * otherwise look like a 10-point increase.
   */
  private diffs(
    entry: unknown,
    template: unknown,
    hasTemplate: boolean,
  ): RawCharacteristicIncreases {
    const zero = {
      move: 0,
      strength: 0,
      agility: 0,
      passing: 0,
      armour: 0,
    };
    if (!hasTemplate) {
      return zero;
    }
    const difference = (key: string, improvesDownward: boolean): number => {
      const current = this.numberProperty(entry, key);
      const initial = this.numberProperty(template, key);
      if (current === undefined || initial === undefined) {
        return 0;
      }
      return Math.max(
        0,
        improvesDownward ? initial - current : current - initial,
      );
    };
    return {
      move: difference('ma', false),
      strength: difference('st', false),
      agility: difference('ag', true),
      passing: difference('pa', true),
      armour: difference('av', false),
    };
  }

  private numberProperty(value: unknown, key: string): number | undefined {
    const property = this.properties.property(value, key);
    return typeof property === 'number' ? property : undefined;
  }

  private arrayProperty(value: unknown, key: string): unknown[] {
    const property = this.properties.property(value, key);
    return Array.isArray(property) ? property : [];
  }

  /** One file's JSON, or undefined when it is missing or unparseable. */
  private async readOrUndefined(
    dataDir: string,
    segments: readonly string[],
  ): Promise<unknown> {
    try {
      return (
        (await this.tpFiles.readJson(dataDir, segments))?.content ?? undefined
      );
    } catch {
      return undefined;
    }
  }
}
