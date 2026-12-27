import {
  TP_TEAMS_DIR,
  TpFilesReaderService,
} from '@blood-bowl-tracker/read-tp-files';
import { LenientPropertyService } from '@blood-bowl-tracker/review-harness';
import { Injectable } from '@nestjs/common';

import { StarPlayerReviewConfigService } from '../config/review-star-player-config.service';
import { StarPlayerNameMatcherService } from '../shared/star-player-name-matcher.service';

/**
 * The `teamRosterType` values marking a roster as one of the rules set's real
 * teams: `0` official and `1` legacy. Legacy is an older, superseded
 * generation of an official roster leagues really played, so both count when
 * deciding which races could hire a star. Unofficial (3) and experimental (4)
 * rosters are genuinely non-canonical and stay out, apart from the
 * experimental roster listed below.
 */
const CANONICAL_ROSTER_TYPES = new Set([0, 1]);

/** TP's `teamRosterType` value for an experimental roster. */
const EXPERIMENTAL_ROSTER_TYPE = 4;

/**
 * Team race codes counted as canonical although TP flags their roster
 * experimental (4): BB2025 Slann, which the importer takes too.
 */
const CANONICAL_EXPERIMENTAL_TEAM_RACES = new Set(['Slann_BB2025']);

/**
 * TP's `positionTypes` bitmask, bit value -> the curated positional keyword
 * whose code that bit value IS: 1 Lineman, 2 Runner, 4 Blitzer, 8 Thrower,
 * 16 Catcher, 32 Blocker, 64 Special. This is where a star's "Special"
 * keyword comes from -- TP never puts it in the `race` array. DB2021 also
 * carries an additional bit (128) outside this table, which is NOT an 8th
 * positional role — see `DB2021_BIG_GUY_BIT` below, decoded separately as
 * its own source of the Big Guy keyword.
 */
const POSITION_TYPE_CODES = [1, 2, 4, 8, 16, 32, 64] as const;

/**
 * The curated code of the "Big Guy" positional keyword, which TP normally
 * carries as the separate `isBigGuy` boolean rather than as a
 * `positionTypes` bit in the curated 1-64 table above.
 */
const BIG_GUY_KEYWORD_CODE = 134;

/**
 * DB2021's own Big Guy signal, distinct from the curated `POSITION_TYPE_CODES`
 * table: of DB2021's 12 `positionTypes: 128` entries, 11 also carry
 * `isBigGuy: true` (e.g. DB2021 uses bit 128 where BB2025 uses bit 32 for the
 * same position type, "Ogre Blocker"). The one exception ("College of
 * Death / Mummy") also lacks `isBigGuy` on its BB2020 twin entry, suggesting
 * TP simply omits the boolean there rather than a real rules distinction.
 * Treated as an independent, additional source of `BIG_GUY_KEYWORD_CODE`
 * alongside `isBigGuy`, not as an 8th positional role.
 */
const DB2021_BIG_GUY_BIT = 128;

/**
 * One skill reference on a star entry. TP names the skill only by
 * `skillMasterId` in the official team list; the display name lives in roster
 * files and is resolved separately by `TpSkillMasterNamesService`.
 */
export interface TpRawSkillRef {
  skillMasterId: number;
  attributeValue: string | undefined;
}

/** TP's five characteristics on a star entry. */
export interface TpRawStarPlayerCharacteristics {
  move: number;
  strength: number;
  agility: number;
  /** TP writes a literal 0 for a star with no passing ability. */
  passing: number;
  armour: number;
}

/** What one rules set's official list says about one star. */
export interface TpRawStarPlayerEntry {
  /** The `teams/<rulesSet>/` folder this entry was read from. */
  rulesSet: string;
  cost: number | undefined;
  specialRuleName: string | undefined;
  characteristics: TpRawStarPlayerCharacteristics | undefined;
  /** `teamRace` codes of the canonical rosters that may hire this star. */
  eligibleTeamRaces: string[];
  /**
   * The entry's starting skills; the star's own exclusive skill is
   * `specialRuleName`, not a member of this list.
   */
  skills: TpRawSkillRef[];
  /**
   * The numeric keyword codes TP lists for this star, merged from all three
   * fields it spreads them over: `race` (species codes -- TP's name for the
   * field is not the star's species alone, and a code is shared across
   * unrelated stars -- and BB2025-only in practice), the set bits of
   * `positionTypes` (positional codes -- also published by DB2021) and
   * `isBigGuy` (also published by BB2020 and DB2021).
   */
  keywordCodes: number[];
  /**
   * TP's raw `positionTypes` value, shown beside the decoded codes so a
   * reviewer can check the decode without reading the JSON by hand.
   * Undefined when TP carries no numeric value -- TP simply omits the field
   * rather than writing a literal `null`, both for a Big Guy entry (though some
   * BB2025 entries carry both a `positionTypes` bit and `isBigGuy` at once)
   * and for every pre-BB2025 entry.
   */
  positionTypes: number | undefined;
  /** TP's raw `isBigGuy` flag; false when TP carries no boolean value. */
  isBigGuy: boolean;
}

/** One star as TP carries it, across every rules set. */
export interface TpRawStarPlayer {
  name: string;
  /** One entry per rules set, in rules-set name order. */
  entries: TpRawStarPlayerEntry[];
}

/** One rules set's file, reduced to what the index needs. */
interface FileSource {
  rulesSet: string;
  stars: unknown[];
  rosters: unknown[];
}

/**
 * TP's star player catalog — the `starplayerMasters[]` of each
 * `teams/<rulesSet>/*.json` — read on this tool's own terms. The whole mirror
 * is scanned exactly once per process; re-scanning per sampled star would
 * re-parse the same files repeatedly.
 *
 * Which races may hire a star is TP's two parallel bitmasks: BB2025 carries
 * the regional `leagues` a star is open to, while BB2020 (and a handful of
 * BB2025 stars) carries `availableTeamSpecialRules`. A roster qualifies when
 * either mask overlaps its own, including the `selectable*` halves — a rule a
 * race may CHOOSE still makes the star hireable by it. A star's `race[]` is
 * NOT consulted: that is the star's own species.
 *
 * Every shape check is defensive: this reads unvalidated JSON straight off
 * disk, and a raw panel that throws is strictly worse for a reviewer than one
 * that shows a gap. Deliberately does not use packages/parse-tp — that
 * parser's reading of these files is code under review, and a bug in it must
 * not agree with itself against the raw display.
 *
 * `starFor` tries an exact name match first, then falls back to
 * `StarPlayerNameMatcherService.normalize()` — BBL and TP disagree routinely
 * on apostrophes, quote style and a duo star's parenthesised partner, and a
 * lookup keyed on exact text alone would report "no data" for a star that
 * really is there under a different spelling.
 */
@Injectable()
export class TpRawStarPlayerIndexService {
  private index: Promise<Map<string, TpRawStarPlayer>> | undefined;
  private normalizedIndex: Promise<Map<string, TpRawStarPlayer>> | undefined;

  constructor(
    private readonly config: StarPlayerReviewConfigService,
    private readonly names: StarPlayerNameMatcherService,
    private readonly tpFiles: TpFilesReaderService,
    private readonly properties: LenientPropertyService,
  ) {}

  async starFor(name: string): Promise<TpRawStarPlayer | undefined> {
    this.index ??= this.buildIndex();
    const exact = (await this.index).get(name);
    if (exact !== undefined) {
      return exact;
    }
    this.normalizedIndex ??= this.buildNormalizedIndex();
    return (await this.normalizedIndex).get(this.names.normalize(name));
  }

  private async buildNormalizedIndex(): Promise<Map<string, TpRawStarPlayer>> {
    const index = new Map<string, TpRawStarPlayer>();
    for (const [name, star] of await (this.index ??= this.buildIndex())) {
      const key = this.names.normalize(name);
      if (!index.has(key)) {
        index.set(key, star);
      }
    }
    return index;
  }

  /** Every star name TP carries, in the order they were indexed. */
  async allNames(): Promise<string[]> {
    this.index ??= this.buildIndex();
    return (await this.index).keys().toArray();
  }

  private async buildIndex(): Promise<Map<string, TpRawStarPlayer>> {
    const stars = new Map<string, TpRawStarPlayer>();
    const dataDir = this.config.getDataDir('tp');
    for (const rulesSet of await this.tpFiles.listTeamsRulesSets(dataDir)) {
      for (const name of await this.tpFiles.listTeamsFiles(dataDir, rulesSet)) {
        const file = await this.readOrUndefined(dataDir, [
          TP_TEAMS_DIR,
          rulesSet,
          name,
        ]);
        this.absorb(stars, {
          rulesSet,
          stars: this.arrayProperty(file, 'starplayerMasters'),
          rosters: this.arrayProperty(file, 'rosterMasters'),
        });
      }
    }
    return stars;
  }

  private absorb(
    stars: Map<string, TpRawStarPlayer>,
    source: FileSource,
  ): void {
    const canonical = source.rosters.filter((roster) => {
      const rosterType = this.mask(roster, 'teamRosterType');
      return (
        CANONICAL_ROSTER_TYPES.has(rosterType) ||
        (rosterType === EXPERIMENTAL_ROSTER_TYPE &&
          CANONICAL_EXPERIMENTAL_TEAM_RACES.has(
            String(this.properties.property(roster, 'teamRace')),
          ))
      );
    });
    for (const raw of source.stars) {
      const name = this.properties.property(raw, 'position');
      if (typeof name !== 'string' || name === '') {
        continue;
      }
      const star = stars.get(name) ?? { name, entries: [] };
      star.entries.push({
        rulesSet: source.rulesSet,
        cost: this.number(raw, 'cost'),
        specialRuleName: this.string(raw, 'specialRuleName'),
        characteristics: this.characteristics(raw),
        eligibleTeamRaces: this.eligibleTeamRaces(raw, canonical),
        skills: this.skillRefs(raw),
        keywordCodes: this.keywordCodes(raw),
        positionTypes: this.number(raw, 'positionTypes'),
        isBigGuy: this.properties.property(raw, 'isBigGuy') === true,
      });
      stars.set(name, star);
    }
  }

  /**
   * One entry's keyword codes: its `race` array (species codes) in TP's own
   * order, then the set bits of `positionTypes` ascending (positional codes,
   * where the bit value IS the curated code), then `BIG_GUY_KEYWORD_CODE`
   * whenever `isBigGuy` is set or `positionTypes` carries `DB2021_BIG_GUY_BIT`.
   * `isBigGuy` is not BB2025-only — BB2020 carries it with neither `race` nor
   * `positionTypes` (39 entries); DB2021 carries it alongside `positionTypes`
   * but never `race` (12 entries) — and Big Guy is a genuine positional
   * keyword under those rules sets too, so it is decoded unconditionally.
   * Deduplicated, first occurrence winning, so an entry with both `isBigGuy`
   * and bit 128 still only gets the code once.
   *
   * Decoded here rather than reused from packages/parse-tp: that parser's
   * reading of these files is the code under review, and a bug in it must not
   * agree with itself against the raw display.
   */
  private keywordCodes(entry: unknown): number[] {
    const species = this.arrayProperty(entry, 'race').filter(
      (value): value is number => typeof value === 'number',
    );
    const mask = this.number(entry, 'positionTypes') ?? 0;
    const positionalCodes = POSITION_TYPE_CODES.filter(
      (code) => (mask & code) !== 0,
    );
    const isBigGuy =
      this.properties.property(entry, 'isBigGuy') === true ||
      (mask & DB2021_BIG_GUY_BIT) !== 0;
    return [
      ...new Set([
        ...species,
        ...positionalCodes,
        ...(isBigGuy ? [BIG_GUY_KEYWORD_CODE] : []),
      ]),
    ];
  }

  private skillRefs(entry: unknown): TpRawSkillRef[] {
    return this.arrayProperty(entry, 'skills').flatMap((skill) => {
      const skillMasterId = this.properties.property(skill, 'skillMasterId');
      if (typeof skillMasterId !== 'number') {
        return [];
      }
      const value = this.properties.property(
        this.properties.property(skill, 'skillAttributeMaster'),
        'value',
      );
      return [
        {
          skillMasterId,
          attributeValue: typeof value === 'string' ? value : undefined,
        },
      ];
    });
  }

  private eligibleTeamRaces(star: unknown, rosters: unknown[]): string[] {
    const codes: string[] = [];
    for (const roster of rosters) {
      const code = this.properties.property(roster, 'teamRace');
      if (
        typeof code !== 'string' ||
        code === '' ||
        codes.includes(code) ||
        !this.isAvailableTo(star, roster)
      ) {
        continue;
      }
      codes.push(code);
    }
    return codes;
  }

  private isAvailableTo(star: unknown, roster: unknown): boolean {
    const byLeague =
      this.mask(star, 'availableLeagues') &
      (this.mask(roster, 'leagues') | this.mask(roster, 'selectableLeagues'));
    const bySpecialRule =
      this.mask(star, 'availableTeamSpecialRules') &
      (this.mask(roster, 'teamSpecialRules') |
        this.mask(roster, 'selectableTeamSpecialRules'));
    return byLeague !== 0 || bySpecialRule !== 0;
  }

  private characteristics(
    star: unknown,
  ): TpRawStarPlayerCharacteristics | undefined {
    const move = this.number(star, 'ma');
    const strength = this.number(star, 'st');
    const agility = this.number(star, 'ag');
    const passing = this.number(star, 'pa');
    const armour = this.number(star, 'av');
    if (
      move === undefined ||
      strength === undefined ||
      agility === undefined ||
      passing === undefined ||
      armour === undefined
    ) {
      return undefined;
    }
    return { move, strength, agility, passing, armour };
  }

  /** A bitmask field, treating anything non-numeric as no bits set. */
  private mask(value: unknown, key: string): number {
    const property = this.properties.property(value, key);
    return typeof property === 'number' ? property : 0;
  }

  private number(value: unknown, key: string): number | undefined {
    const property = this.properties.property(value, key);
    return typeof property === 'number' ? property : undefined;
  }

  private string(value: unknown, key: string): string | undefined {
    const property = this.properties.property(value, key);
    return typeof property === 'string' && property !== ''
      ? property
      : undefined;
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
