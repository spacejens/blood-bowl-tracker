import {
  TP_TEAMS_DIR,
  TpFilesReaderService,
} from '@blood-bowl-tracker/read-tp-files';
import { LenientPropertyService } from '@blood-bowl-tracker/review-harness';
import { Injectable } from '@nestjs/common';

import { RaceReviewConfigService } from '../config/review-race-config.service';

/**
 * The `teamRosterType` values marking a roster as one of the rules set's real
 * teams: `0` official and `1` legacy. Legacy is not "unofficial" — it is an
 * older, superseded generation of an official roster that leagues really
 * played (BB2020's Slann and Vampire are legacy) — so the importer takes both,
 * and both belong on the raw side of the comparison. Secret Bowl / unofficial
 * (3) and experimental (4) rosters are genuinely non-canonical and stay out,
 * apart from the experimental BB2025 Slann roster listed below.
 */
const IMPORTED_ROSTER_TYPES = new Set([0, 1]);

/** TP's `teamRosterType` value for an experimental roster. */
const EXPERIMENTAL_ROSTER_TYPE = 4;

/**
 * Team race codes the importer takes although TP flags their roster
 * experimental (4): BB2025 Slann. Kept in step with the importer's own list
 * (this tool never depends on packages/parse-tp).
 */
const IMPORTED_EXPERIMENTAL_TEAM_RACES = new Set(['Slann_BB2025']);

/**
 * TP's `positionTypes` bitmask, bit value -> the curated positional keyword
 * whose code that bit value IS: 1 Lineman, 2 Runner, 4 Blitzer, 8 Thrower,
 * 16 Catcher, 32 Blocker, 64 Special. One entry can carry several bits.
 * DB2021 also carries an additional bit (128) outside this table, which is
 * NOT an 8th positional role — see `DB2021_BIG_GUY_BIT` below, decoded
 * separately as its own source of the Big Guy keyword.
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

/** The five characteristics TP carries on every official-list entry. */
interface TpRawPositionCharacteristics {
  move: number;
  strength: number;
  agility: number;
  /** TP writes a literal 0 for a position with no passing ability. */
  passing: number;
  armour: number;
}

/**
 * One skill reference on an official-list entry. TP names the skill only by
 * `skillMasterId` here — the display name lives in roster files and is
 * resolved separately by `TpSkillMasterNamesService`. `attributeValue` is
 * TP's separately stored parenthetical ("4+" for Loner, "+1" for Mighty
 * Blow).
 */
export interface TpRawSkillRef {
  skillMasterId: number;
  attributeValue: string | undefined;
}

/** One entry on a race's official list, under one rules set. */
export interface TpRawOfficialPosition {
  name: string;
  /** True for a star-player entry. */
  isStar: boolean;
  /**
   * True when this entry came from an official (`teamRosterType === 0`)
   * roster rather than a legacy (`1`) one. Both kinds are read (see
   * `IMPORTED_ROSTER_TYPES`), and the two can carry DIFFERENT characteristics
   * for the same position under the same rules set, so consumers have to know
   * which is which to show the value the importer would keep — the official
   * one.
   */
  isOfficial: boolean;
  /** The `teams/<rulesSet>/` folder this entry was read from. */
  rulesSet: string;
  /** TP's own numeric id, when the official list carries one. */
  tpPositionId: number | undefined;
  characteristics: TpRawPositionCharacteristics;
  /** The entry's starting skills, by TP skill master id. */
  skills: TpRawSkillRef[];
  /**
   * The numeric keyword codes TP lists for this position, merged from all
   * three fields it spreads them over: `race` (species codes), the set bits
   * of `positionTypes` (positional codes) and `isBigGuy`. TP's name for the
   * `race` field is not the team's race — a code is shared across unrelated
   * team races. Species codes are BB2025-only in practice (no other rules
   * set's data carries a non-empty `race`), but positional codes and Big Guy
   * are not BB2025-exclusive: DB2021 publishes the full positional set and
   * BB2020 and DB2021 both publish `isBigGuy`, so this can be non-empty for
   * those rules sets too.
   */
  keywordCodes: number[];
  /**
   * TP's raw `positionTypes` value, shown beside the decoded codes so a
   * reviewer can check the decode without reading the JSON by hand.
   * Undefined when TP carries no numeric value — TP simply omits the field
   * rather than writing a literal `null`, both for a Big Guy entry (though
   * some BB2025 entries carry both a `positionTypes` bit and `isBigGuy` at
   * once, e.g. "Deathroller") and for every pre-BB2025 entry.
   */
  positionTypes: number | undefined;
  /** TP's raw `isBigGuy` flag; false when TP carries no boolean value. */
  isBigGuy: boolean;
  /**
   * A star entry's own exclusive skill, which TP publishes as a sibling of
   * the `skills` array rather than an entry inside it. Undefined for an
   * ordinary position.
   */
  specialRuleName: string | undefined;
}

/** What TP's own official team list says about one race code. */
export interface TpRawOfficialRace {
  teamRaceCode: string;
  /** The official list's display name for this race. */
  raceName: string | undefined;
  /** Rules sets whose official list carries this code, in folder order. */
  rulesSets: string[];
  /**
   * Positions, deduplicated by (rules set, name) with an official entry
   * winning over a legacy one carrying the same key.
   */
  positions: TpRawOfficialPosition[];
}

/** One rules set's file, reduced to what a race's raw picture needs. */
interface AbsorbSource {
  rulesSet: string;
  stars: unknown[];
  roster: unknown;
}

/** One batch of entries to absorb, all from the same roster. */
interface EntrySource {
  rulesSet: string;
  entries: unknown[];
  isStar: boolean;
  isOfficial: boolean;
}

/**
 * TP's official team list — one `teams/<rulesSet>/*.json` per rules set — read
 * on this tool's own terms. The whole mirror is scanned exactly once per
 * process, because the alternative — re-scanning per sampled race — would
 * re-parse the same files repeatedly.
 *
 * Every shape check is defensive: this reads unvalidated JSON straight off
 * disk, and a raw panel that throws is strictly worse for a reviewer than one
 * that shows a gap. Deliberately does not use packages/parse-tp's
 * OfficialTeamsParserService — that parser's reading of these files is code
 * under review, and a bug in it must not agree with itself against the raw
 * display.
 */
@Injectable()
export class TpRawOfficialTeamsIndexService {
  private index: Promise<Map<string, TpRawOfficialRace>> | undefined;

  constructor(
    private readonly config: RaceReviewConfigService,
    private readonly tpFiles: TpFilesReaderService,
    private readonly properties: LenientPropertyService,
  ) {}

  async raceFor(teamRaceCode: string): Promise<TpRawOfficialRace | undefined> {
    this.index ??= this.buildIndex();
    return (await this.index).get(teamRaceCode);
  }

  private async buildIndex(): Promise<Map<string, TpRawOfficialRace>> {
    const races = new Map<string, TpRawOfficialRace>();
    const dataDir = this.config.getDataDir('tp');
    for (const rulesSet of await this.tpFiles.listTeamsRulesSets(dataDir)) {
      for (const name of await this.tpFiles.listTeamsFiles(dataDir, rulesSet)) {
        const file = await this.readOrUndefined(dataDir, [
          TP_TEAMS_DIR,
          rulesSet,
          name,
        ]);
        this.absorbFile(races, file, rulesSet);
      }
    }
    return races;
  }

  private absorbFile(
    races: Map<string, TpRawOfficialRace>,
    file: unknown,
    rulesSet: string,
  ): void {
    const stars = this.arrayProperty(file, 'starplayerMasters');
    for (const roster of this.arrayProperty(file, 'rosterMasters')) {
      this.absorb(races, { rulesSet, stars, roster });
    }
  }

  /**
   * One `rosterMasters[]` entry. Non-canonical rosters are dropped here, so a
   * Secret Bowl or experimental roster never reaches the report — the importer
   * drops exactly the same ones, and keeps exactly the same legacy ones.
   */
  private absorb(
    races: Map<string, TpRawOfficialRace>,
    source: AbsorbSource,
  ): void {
    const { roster, rulesSet } = source;
    const teamRaceCode = this.properties.property(roster, 'teamRace');
    const rosterType = this.properties.property(roster, 'teamRosterType');
    if (
      typeof rosterType !== 'number' ||
      typeof teamRaceCode !== 'string' ||
      teamRaceCode === '' ||
      !(
        IMPORTED_ROSTER_TYPES.has(rosterType) ||
        (rosterType === EXPERIMENTAL_ROSTER_TYPE &&
          IMPORTED_EXPERIMENTAL_TEAM_RACES.has(teamRaceCode))
      )
    ) {
      return;
    }
    const raceName = this.properties.property(roster, 'name');
    const race: TpRawOfficialRace = races.get(teamRaceCode) ?? {
      teamRaceCode,
      raceName: typeof raceName === 'string' ? raceName : undefined,
      rulesSets: [],
      positions: [],
    };
    if (!race.rulesSets.includes(rulesSet)) {
      race.rulesSets.push(rulesSet);
    }
    const isOfficial = rosterType === 0;
    const seen = new Map(
      race.positions.map((entry) => [
        this.key(entry.rulesSet, entry.name),
        entry,
      ]),
    );
    this.absorbEntries(race, seen, {
      rulesSet,
      entries: this.arrayProperty(roster, 'lineUpMasters'),
      isStar: false,
      isOfficial,
    });
    this.absorbEntries(race, seen, {
      rulesSet,
      entries: source.stars.filter((star) => this.isAvailableTo(star, roster)),
      isStar: true,
      isOfficial,
    });
    races.set(teamRaceCode, race);
  }

  /**
   * Absorb one roster's entries, first-seen winning EXCEPT that an official
   * entry replaces a legacy one already holding the same (rules set, name):
   * the two can disagree on characteristics, and the official value is the one
   * the importer keeps, so it is the one the raw panel must show. Order-
   * independent — a legacy entry never displaces an official one.
   */
  private absorbEntries(
    race: TpRawOfficialRace,
    seen: Map<string, TpRawOfficialPosition>,
    source: EntrySource,
  ): void {
    for (const entry of source.entries) {
      const position = this.position(entry, source);
      if (position === undefined) {
        continue;
      }
      const key = this.key(source.rulesSet, position.name);
      const existing = seen.get(key);
      if (existing === undefined) {
        seen.set(key, position);
        race.positions.push(position);
        continue;
      }
      if (!existing.isOfficial && position.isOfficial) {
        seen.set(key, position);
        race.positions.splice(race.positions.indexOf(existing), 1, position);
      }
    }
  }

  /**
   * Whether a race may hire a star. TP expresses this as two parallel
   * bitmasks: BB2025 carries the regional `leagues` a star is open to, while
   * BB2020 (and the handful of BB2025 stars whose availability is still a team
   * special rule) carries `availableTeamSpecialRules`. A race qualifies when
   * either mask overlaps its own — including the `selectable*` halves, since a
   * rule a race may CHOOSE still makes the star hireable by it.
   *
   * A star's `race[]` is NOT consulted: it is the star's own species, the same
   * id space `lineUpMasters[].race` uses. Nor is `availableRaces`, a literal 0
   * on every star that carries it.
   */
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

  /** A bitmask field, treating anything non-numeric as no bits set. */
  private mask(value: unknown, key: string): number {
    const property = this.properties.property(value, key);
    return typeof property === 'number' ? property : 0;
  }

  private key(rulesSet: string, name: string): string {
    return `${rulesSet} ${name}`;
  }

  private position(
    entry: unknown,
    source: EntrySource,
  ): TpRawOfficialPosition | undefined {
    const id = this.properties.property(entry, 'id');
    const name = this.properties.property(entry, 'position');
    const move = this.properties.property(entry, 'ma');
    const strength = this.properties.property(entry, 'st');
    const agility = this.properties.property(entry, 'ag');
    const passing = this.properties.property(entry, 'pa');
    const armour = this.properties.property(entry, 'av');
    if (
      typeof name !== 'string' ||
      typeof move !== 'number' ||
      typeof strength !== 'number' ||
      typeof agility !== 'number' ||
      typeof passing !== 'number' ||
      typeof armour !== 'number'
    ) {
      return undefined;
    }
    return {
      name,
      isStar: source.isStar,
      isOfficial: source.isOfficial,
      rulesSet: source.rulesSet,
      tpPositionId: typeof id === 'number' ? id : undefined,
      characteristics: { move, strength, agility, passing, armour },
      skills: this.skillRefs(entry),
      keywordCodes: this.keywordCodes(entry),
      positionTypes: this.numberProperty(entry, 'positionTypes'),
      isBigGuy: this.properties.property(entry, 'isBigGuy') === true,
      specialRuleName: this.stringProperty(entry, 'specialRuleName'),
    };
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
    const mask = this.numberProperty(entry, 'positionTypes') ?? 0;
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

  /** One entry's `skills[]`, defensively shaped. */
  private skillRefs(entry: unknown): TpRawSkillRef[] {
    return this.arrayProperty(entry, 'skills').flatMap((skill) => {
      const skillMasterId = this.properties.property(skill, 'skillMasterId');
      if (typeof skillMasterId !== 'number') {
        return [];
      }
      const attribute = this.properties.property(skill, 'skillAttributeMaster');
      const value = this.properties.property(attribute, 'value');
      return [
        {
          skillMasterId,
          attributeValue: typeof value === 'string' ? value : undefined,
        },
      ];
    });
  }

  private stringProperty(value: unknown, key: string): string | undefined {
    const property = this.properties.property(value, key);
    return typeof property === 'string' && property !== ''
      ? property
      : undefined;
  }

  private numberProperty(value: unknown, key: string): number | undefined {
    const property = this.properties.property(value, key);
    return typeof property === 'number' ? property : undefined;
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

  private arrayProperty(value: unknown, key: string): unknown[] {
    const property = this.properties.property(value, key);
    return Array.isArray(property) ? property : [];
  }
}
