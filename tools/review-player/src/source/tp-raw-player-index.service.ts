import type { PlayerCharacteristicCounts } from '@blood-bowl-tracker/domain-enums';
import {
  TpFileNameService,
  TpFilesReaderService,
} from '@blood-bowl-tracker/read-tp-files';
import { LenientPropertyService } from '@blood-bowl-tracker/review-harness';
import { Injectable } from '@nestjs/common';

import { ReviewPlayerConfigService } from '../config/review-player-config.service';
import { TpAttributeModifiersReaderService } from './tp-attribute-modifiers-reader.service';
import type {
  TpLatestSnapshot,
  TpMatchStamp,
} from './tp-match-recency.service';
import { TpMatchRecencyService } from './tp-match-recency.service';

/** The two rosters a TP `match_<id>.json` embeds its line-ups under. */
const INSCRIPTION_KEYS = ['inscriptionLocal', 'inscriptionVisitor'] as const;

/**
 * TP's `positionTypes` bitmask on a position template, bit value -> the
 * curated positional keyword whose code that bit value IS: 1 Lineman,
 * 2 Runner, 4 Blitzer, 8 Thrower, 16 Catcher, 32 Blocker, 64 Special.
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

/** One lineUps[] entry's raw status fields, verbatim, and the file they came from. */
export interface TpRawStatusEntry {
  /** The file name the entry was read from, e.g. `rosters_500.json` or `match_12.json`. */
  file: string;
  /**
   * `lineUps[].state`, an undocumented bitmask, verbatim; undefined when
   * absent.
   */
  state: number | undefined;
  /** `lineUps[].isActive`, verbatim; undefined when absent. */
  isActive: boolean | undefined;
}

/** Everything the raw side knows about one TP player, from the files alone. */
export interface TpRawPlayerAggregate {
  lineUpId: number;
  name: string;
  position: string;
  /**
   * `lineUps[].totalStarPlayerPoints` from the latest match seen (see
   * TpMatchRecencyService).
   */
  totalStarPlayerPoints: number | undefined;
  /** Sum of `matchEvents[].starPoints` attributed to this line-up id. */
  starPointsFromEvents: number;
  /** `matchEventType` code -> number of events attributed to this player. */
  eventCounts: Map<number, number>;
  /** How many match files the player appears in. */
  matchCount: number;
  /**
   * The player's own MA/ST/AG/PA/AV, from the roster file that carries their
   * line-up id. Undefined when no downloaded roster file does — TP publishes a
   * player's characteristics only in `rosters_<id>.json`; the `lineUps[]`
   * snapshots embedded in a match file carry none. A `passing` of 0 is a real
   * "structurally cannot pass" value (every rules set TP covers has a
   * Passing characteristic), not an absence marker.
   */
  move: number | undefined;
  strength: number | undefined;
  agility: number | undefined;
  passing: number | undefined;
  armour: number | undefined;
  /**
   * The player's live lasting-injury state and the characteristics of the
   * position template they were recruited from, both from the roster file
   * that carries their line-up id. Undefined when no downloaded roster file
   * does — TP publishes all of this only in `rosters_<id>.json`.
   *
   * (See `templateKeywordCodes` below for how `isBigGuy` there is decoded.)
   *
   * In a roster that states no modifiers, the template is what makes a stat
   * reduction visible at all: the review panel shows the current value next
   * to its template so a reviewer can see the gap the importer claims to have
   * read — without this tool re-deriving the importer's own conclusion.
   */
  nigglingInjuries: number | undefined;
  canPlayNextGame: boolean | undefined;
  templateMove: number | undefined;
  templateStrength: number | undefined;
  templateAgility: number | undefined;
  templatePassing: number | undefined;
  templateArmour: number | undefined;
  /**
   * TP's own count of reductions per characteristic, from the same roster
   * entry. Undefined when that roster file states no modifiers for any player,
   * or when no downloaded roster file carries the player.
   */
  reportedReductions: PlayerCharacteristicCounts | undefined;
  /**
   * The keyword codes of the position template this player was recruited
   * from, merged from all three fields TP spreads them over on
   * `lineUps[].lineUpMaster`: `race` (species codes, BB2025-only in
   * practice), the set bits of `positionTypes` (positional codes -- also
   * published by DB2021) and `isBigGuy` (also published by BB2020 and
   * DB2021), decoded unconditionally (see `templateKeywordCodes` below).
   * Undefined when no downloaded roster file carries the player's line-up id,
   * or when the template that does carries none of the three -- the same
   * absence the template characteristics beside it already report.
   */
  templateKeywordCodes: number[] | undefined;
  /**
   * The template's raw `positionTypes` and `isBigGuy` values, shown beside the
   * decoded codes so a reviewer can check the decode without reading the
   * downloaded JSON by hand. `positionTypes` is undefined whenever TP carries
   * no numeric value -- TP simply omits the field rather than writing a literal
   * null, both for a Big Guy template (though some BB2025 templates carry both
   * a `positionTypes` bit and `isBigGuy` at once) and for a template from a
   * rules set that does not publish the field at all (e.g. BB2020);
   * `templateIsBigGuy` is undefined when the template carries none of the three
   * keyword fields -- the same overall absence `templateKeywordCodes` reports
   * -- and otherwise the RAW unfiltered flag, false when the template carries
   * no flag of its own.
   */
  templatePositionTypes: number | undefined;
  templateIsBigGuy: boolean | undefined;
  /**
   * `state` / `isActive` from the roster file entry that supplied this
   * player's characteristics: the status of the roster snapshot already chosen
   * for the characteristics, by that snapshot's own selection rule. Other
   * roster files that disagree are not shown. Undefined when no roster file
   * carries the player, or the entry carries neither field.
   */
  rosterStatus: TpRawStatusEntry | undefined;
  /**
   * `state` / `isActive` from the latest match file (see
   * TpMatchRecencyService) whose embedded line-up entry for this player
   * carries either field. Match snapshots
   * describe the player as of the download, not as of the match. Undefined when
   * no match file's entry carries either field.
   */
  matchStatus: TpRawStatusEntry | undefined;
}

/** What a match's line-up entry says about the player's name and total. */
interface LineUpSnapshot {
  name: string;
  position: string;
  totalStarPlayerPoints: number | undefined;
}

/**
 * Mutable accumulator, plus the latest match snapshots its latest values are
 * taken from once the scan is done.
 */
interface Accumulator extends TpRawPlayerAggregate {
  /** The latest name, position and reported total. */
  latestLineUp: TpLatestSnapshot<LineUpSnapshot> | undefined;
  /**
   * The latest match status; undefined while no match entry has carried one.
   */
  latestStatus: TpLatestSnapshot<TpRawStatusEntry> | undefined;
}

/**
 * One roster line-up entry's five characteristic values, plus the entry's own
 * `totalStarPlayerPoints` — needed to decide which of two disagreeing roster
 * snapshots wins (see `absorbRoster`).
 */
interface RawCharacteristics {
  totalStarPlayerPoints: number;
  move: number | undefined;
  strength: number | undefined;
  agility: number | undefined;
  passing: number | undefined;
  armour: number | undefined;
  nigglingInjuries: number | undefined;
  canPlayNextGame: boolean | undefined;
  templateMove: number | undefined;
  templateStrength: number | undefined;
  templateAgility: number | undefined;
  templatePassing: number | undefined;
  templateArmour: number | undefined;
  reportedReductions: PlayerCharacteristicCounts | undefined;
  templateKeywordCodes: number[] | undefined;
  templatePositionTypes: number | undefined;
  templateIsBigGuy: boolean | undefined;
  status: TpRawStatusEntry | undefined;
}

/** Which match file a line-up entry was read from, and when it was played. */
interface MatchSource extends TpMatchStamp {
  fileName: string;
}

/**
 * TP publishes no per-player file, so a player's raw picture has to be
 * assembled from every `match_<id>.json` they appear in: their line-up entry
 * (name, position, TP's own reported total) and every match event attributed
 * to their `lineUpId`.
 *
 * The whole mirror is scanned exactly once per process — both the
 * `match_<id>.json` files and the `rosters_<id>.json` files, which are where
 * TP publishes a player's own MA/ST/AG/PA/AV (a match file's embedded
 * `lineUps[]` entries carry none) — into an index keyed by line-up id,
 * because the alternative — re-scanning per sampled player — would re-parse
 * ~96 MB of JSON per player. The scan is the tool's slowest step by far; that
 * is the price of not reusing tools/import-tp's reader, which is the code
 * under review.
 *
 * Every shape check is defensive: this reads unvalidated JSON straight off
 * disk, and a raw panel that throws is strictly worse for a reviewer than one
 * that shows a gap. A malformed or unreadable file is skipped rather than
 * failing the run.
 *
 * Each line-up entry's raw `state` and `isActive` are kept too, from the
 * winning roster snapshot and from the latest match snapshot carrying them,
 * so the status panel can show both origins side by side.
 */
@Injectable()
export class TpRawPlayerIndexService {
  private index: Promise<Map<number, Accumulator>> | undefined;

  constructor(
    private readonly config: ReviewPlayerConfigService,
    private readonly tpFiles: TpFilesReaderService,
    private readonly names: TpFileNameService,
    private readonly recency: TpMatchRecencyService,
    private readonly properties: LenientPropertyService,
    private readonly modifiers: TpAttributeModifiersReaderService,
  ) {}

  async aggregateFor(
    externalId: string,
  ): Promise<TpRawPlayerAggregate | undefined> {
    const lineUpId = Number(externalId);
    if (!Number.isInteger(lineUpId)) {
      return undefined;
    }
    this.index ??= this.buildIndex();
    return (await this.index).get(lineUpId);
  }

  private async buildIndex(): Promise<Map<number, Accumulator>> {
    const players = new Map<number, Accumulator>();
    const characteristics = new Map<number, RawCharacteristics>();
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
          await this.absorbFile({
            dataDir,
            players,
            characteristics,
            file: { era, competition, name },
          });
        }
      }
    }
    this.applyLatestMatches(players);
    this.applyCharacteristics(players, characteristics);
    return players;
  }

  /**
   * Take each player's name, position and reported total from their latest
   * match, and their match status from their latest match carrying a status.
   * Each is chosen separately, over its own set of matches, by the rule in
   * TpMatchRecencyService, so the two can come from different matches.
   */
  private applyLatestMatches(players: Map<number, Accumulator>): void {
    for (const player of players.values()) {
      if (player.latestLineUp !== undefined) {
        Object.assign(player, this.recency.latestValue(player.latestLineUp));
      }
      if (player.latestStatus !== undefined) {
        player.matchStatus = this.recency.latestValue(player.latestStatus);
      }
    }
  }

  /** One directory entry: a match file, a roster file, or neither. */
  private async absorbFile(input: {
    dataDir: string;
    players: Map<number, Accumulator>;
    characteristics: Map<number, RawCharacteristics>;
    file: { era: string; competition: string; name: string };
  }): Promise<void> {
    const { dataDir, players, characteristics, file } = input;
    const kind = this.names.classify(file.name);
    if (kind.kind !== 'match' && kind.kind !== 'rosters') {
      return;
    }
    const body = await this.readOrUndefined(dataDir, [
      file.era,
      file.competition,
      file.name,
    ]);
    if (body === undefined) {
      return;
    }
    if (kind.kind === 'match') {
      this.absorb(players, body, {
        matchId: kind.matchId,
        playedAt: this.recency.playedAt(body),
        fileName: file.name,
      });
    } else {
      this.absorbRoster(characteristics, body, file.name);
    }
  }

  /**
   * Copy each roster's characteristics onto the player it belongs to. A
   * line-up id present only in a roster file is dropped: this index's unit is
   * a player seen in a match, and the rest of the aggregate would be empty.
   */
  private applyCharacteristics(
    players: Map<number, Accumulator>,
    characteristics: Map<number, RawCharacteristics>,
  ): void {
    for (const [lineUpId, line] of characteristics) {
      const player = players.get(lineUpId);
      if (player !== undefined) {
        player.move = line.move;
        player.strength = line.strength;
        player.agility = line.agility;
        player.passing = line.passing;
        player.armour = line.armour;
        player.nigglingInjuries = line.nigglingInjuries;
        player.canPlayNextGame = line.canPlayNextGame;
        player.templateMove = line.templateMove;
        player.templateStrength = line.templateStrength;
        player.templateAgility = line.templateAgility;
        player.templatePassing = line.templatePassing;
        player.templateArmour = line.templateArmour;
        player.reportedReductions = line.reportedReductions;
        player.templateKeywordCodes = line.templateKeywordCodes;
        player.templatePositionTypes = line.templatePositionTypes;
        player.templateIsBigGuy = line.templateIsBigGuy;
        player.rosterStatus = line.status;
      }
    }
  }

  /** Fold one match file's line-ups and events into the index. */
  private absorb(
    players: Map<number, Accumulator>,
    file: unknown,
    source: MatchSource,
  ): void {
    for (const key of INSCRIPTION_KEYS) {
      for (const entry of this.lineUpsOf(file, key)) {
        this.absorbLineUp(players, entry, source);
      }
    }
    for (const event of this.arrayProperty(file, 'matchEvents')) {
      const lineUpId = this.properties.property(event, 'lineUpId');
      const player =
        typeof lineUpId === 'number' ? players.get(lineUpId) : undefined;
      if (player !== undefined) {
        this.absorbEvent(player, event);
      }
    }
  }

  private absorbLineUp(
    players: Map<number, Accumulator>,
    entry: unknown,
    source: MatchSource,
  ): void {
    const { matchId, playedAt, fileName } = source;
    const stamp: TpMatchStamp = { matchId, playedAt };
    const id = this.properties.property(entry, 'id');
    const name = this.properties.property(entry, 'name');
    if (typeof id !== 'number' || typeof name !== 'string') {
      return;
    }
    const position = this.properties.property(entry, 'position');
    const total = this.properties.property(entry, 'totalStarPlayerPoints');
    const existing = players.get(id);
    const player: Accumulator = existing ?? {
      lineUpId: id,
      name,
      position: typeof position === 'string' ? position : 'unknown',
      totalStarPlayerPoints: undefined,
      starPointsFromEvents: 0,
      eventCounts: new Map(),
      matchCount: 0,
      latestLineUp: undefined,
      move: undefined,
      strength: undefined,
      agility: undefined,
      passing: undefined,
      armour: undefined,
      nigglingInjuries: undefined,
      canPlayNextGame: undefined,
      templateMove: undefined,
      templateStrength: undefined,
      templateAgility: undefined,
      templatePassing: undefined,
      templateArmour: undefined,
      reportedReductions: undefined,
      templateKeywordCodes: undefined,
      templatePositionTypes: undefined,
      templateIsBigGuy: undefined,
      rosterStatus: undefined,
      matchStatus: undefined,
      latestStatus: undefined,
    };
    player.matchCount += 1;
    // Which match is the latest is decided once the scan is done, over all
    // of them; see applyLatestMatches.
    player.latestLineUp = this.recency.offer(player.latestLineUp, {
      stamp,
      value: {
        name,
        position: typeof position === 'string' ? position : 'unknown',
        totalStarPlayerPoints: typeof total === 'number' ? total : undefined,
      },
    });
    const status = this.statusOf(entry, fileName);
    if (status !== undefined) {
      player.latestStatus = this.recency.offer(player.latestStatus, {
        stamp,
        value: status,
      });
    }
    players.set(id, player);
  }

  private absorbEvent(player: Accumulator, event: unknown): void {
    const type = this.properties.property(event, 'matchEventType');
    if (typeof type === 'number') {
      player.eventCounts.set(type, (player.eventCounts.get(type) ?? 0) + 1);
    }
    const starPoints = this.properties.property(event, 'starPoints');
    if (typeof starPoints === 'number') {
      player.starPointsFromEvents += starPoints;
    }
  }

  /**
   * A team's roster file: every line-up entry's own current characteristics,
   * keyed by the same line-up id the match files use. An entry with no
   * readable `ma` is skipped — that is the shape of a roster entry which
   * carries no characteristics line at all.
   *
   * A line-up id can appear in more than one downloaded `rosters_<id>.json`
   * file with disagreeing values — the same team's roster file can carry the
   * identical number across two unrelated competitions (TP appears to number
   * these per team, not per upload), so the filename cannot be trusted as a
   * recency signal at all. Ties are instead broken the same way
   * `absorbLineUp` breaks them for match data's `totalStarPlayerPoints`: it
   * only ever grows over a player's career, so the higher value on the entry
   * itself is always the more complete, more recent snapshot.
   *
   * At the exact same `totalStarPlayerPoints`, a snapshot from a file that
   * states modifiers, the current TP data format, goes before one without.
   * Otherwise two snapshots that disagree are an anomaly TP gives no further
   * signal to resolve — the sorted file listings make which one wins
   * at least reproducible across runs and platforms, but it is still an
   * arbitrary pick, not a verified "more recent" one. This tool surfaces
   * disagreements between the raw and imported sides; it does not also try to
   * arbitrate between two raw sources that disagree with each other.
   */
  private absorbRoster(
    characteristics: Map<number, RawCharacteristics>,
    file: unknown,
    fileName: string,
  ): void {
    const lineUps = this.arrayProperty(file, 'lineUps');
    const statesModifiers = this.modifiers.statedBy(lineUps);
    for (const entry of lineUps) {
      const id = this.properties.property(entry, 'id');
      const move = this.numberProperty(entry, 'ma');
      if (typeof id !== 'number' || move === undefined) {
        continue;
      }
      const totalStarPlayerPoints =
        this.numberProperty(entry, 'totalStarPlayerPoints') ?? 0;
      const existing = characteristics.get(id);
      if (
        existing !== undefined &&
        (existing.totalStarPlayerPoints > totalStarPlayerPoints ||
          (existing.totalStarPlayerPoints === totalStarPlayerPoints &&
            (existing.reportedReductions !== undefined || !statesModifiers)))
      ) {
        continue;
      }
      characteristics.set(id, {
        totalStarPlayerPoints,
        move,
        strength: this.numberProperty(entry, 'st'),
        agility: this.numberProperty(entry, 'ag'),
        // A raw pa of 0 is a real "structurally cannot pass" value (every
        // rules set TP covers has a Passing characteristic), not an absence
        // marker, so it is passed through unchanged like the other four.
        passing: this.numberProperty(entry, 'pa'),
        armour: this.numberProperty(entry, 'av'),
        nigglingInjuries: this.numberProperty(entry, 'nigglingInjuries'),
        canPlayNextGame: this.booleanProperty(entry, 'canPlayNextGame'),
        templateMove: this.numberProperty(
          this.properties.property(entry, 'lineUpMaster'),
          'ma',
        ),
        templateStrength: this.numberProperty(
          this.properties.property(entry, 'lineUpMaster'),
          'st',
        ),
        templateAgility: this.numberProperty(
          this.properties.property(entry, 'lineUpMaster'),
          'ag',
        ),
        templatePassing: this.numberProperty(
          this.properties.property(entry, 'lineUpMaster'),
          'pa',
        ),
        templateArmour: this.numberProperty(
          this.properties.property(entry, 'lineUpMaster'),
          'av',
        ),
        reportedReductions: statesModifiers
          ? this.modifiers.countsOf(entry).reductions
          : undefined,
        templateKeywordCodes: this.templateKeywordCodes(
          this.properties.property(entry, 'lineUpMaster'),
        ),
        templatePositionTypes: this.numberProperty(
          this.properties.property(entry, 'lineUpMaster'),
          'positionTypes',
        ),
        templateIsBigGuy: this.templateIsBigGuy(
          this.properties.property(entry, 'lineUpMaster'),
        ),
        status: this.statusOf(entry, fileName),
      });
    }
  }

  /**
   * One template's keyword codes: its `race` array (species codes) in TP's own
   * order, then the set bits of `positionTypes` ascending (positional codes,
   * where the bit value IS the curated code), then `BIG_GUY_KEYWORD_CODE`
   * whenever `isBigGuy` is set or `positionTypes` carries
   * `DB2021_BIG_GUY_BIT`. `isBigGuy` is not BB2025-only — BB2020 carries it
   * with neither `race` nor `positionTypes` (39 entries); DB2021 carries it
   * alongside `positionTypes` but never `race` (12 entries) — and Big Guy is
   * a genuine positional keyword under those rules sets too, so it is
   * decoded unconditionally. Deduplicated, first occurrence winning, so a
   * template with both `isBigGuy` and bit 128 still only gets the code once.
   * Undefined when the template carries none of the three fields at all, which
   * is how "TP publishes nothing here" is reported to the panel (distinct from
   * carrying `isBigGuy` alone, which reports as `[134]`).
   *
   * Decoded here rather than reused from packages/parse-tp: that parser's
   * reading of these files is the code under review, and a bug in it must not
   * agree with itself against the raw display.
   */
  private templateKeywordCodes(master: unknown): number[] | undefined {
    const species = this.numberArrayProperty(master, 'race');
    const mask = this.numberProperty(master, 'positionTypes');
    const rawIsBigGuy = this.booleanProperty(master, 'isBigGuy');
    const isBigGuy =
      rawIsBigGuy === true || ((mask ?? 0) & DB2021_BIG_GUY_BIT) !== 0;
    if (
      species === undefined &&
      mask === undefined &&
      rawIsBigGuy === undefined
    ) {
      return undefined;
    }
    const positionalCodes = POSITION_TYPE_CODES.filter(
      (code) => ((mask ?? 0) & code) !== 0,
    );
    return [
      ...new Set([
        ...(species ?? []),
        ...positionalCodes,
        ...(isBigGuy ? [BIG_GUY_KEYWORD_CODE] : []),
      ]),
    ];
  }

  /**
   * The template's raw `isBigGuy` flag: whatever value TP carries -- true or
   * an explicit false -- for a template that carries at least one of the
   * three keyword fields, and undefined only when the template carries none of
   * them at all -- the same overall absence `templateKeywordCodes` reports.
   * The presence check uses the raw flag's own absence, not its truthiness,
   * so an explicit `isBigGuy: false` with no other field is reported as
   * `false` rather than folded into the "nothing here" undefined case.
   */
  private templateIsBigGuy(master: unknown): boolean | undefined {
    const species = this.numberArrayProperty(master, 'race');
    const mask = this.numberProperty(master, 'positionTypes');
    const isBigGuy = this.booleanProperty(master, 'isBigGuy');
    if (species === undefined && mask === undefined && isBigGuy === undefined) {
      return undefined;
    }
    return isBigGuy === true;
  }

  /**
   * A line-up entry's `state` and `isActive`, verbatim — no bit is decoded
   * here, since what the bits mean is the importer's judgement under review.
   * Undefined when the entry carries neither.
   */
  private statusOf(entry: unknown, file: string): TpRawStatusEntry | undefined {
    const state = this.numberProperty(entry, 'state');
    const isActive = this.booleanProperty(entry, 'isActive');
    return state === undefined && isActive === undefined
      ? undefined
      : { file, state, isActive };
  }

  private numberProperty(value: unknown, key: string): number | undefined {
    const property = this.properties.property(value, key);
    return typeof property === 'number' ? property : undefined;
  }

  /**
   * A key's array-of-numbers value: `undefined` when the key is absent, `[]`
   * when present but not an array of numbers (a malformed value degrades to "no
   * codes" rather than failing the run), and otherwise the numbers themselves,
   * non-numeric entries dropped.
   */
  private numberArrayProperty(
    value: unknown,
    key: string,
  ): number[] | undefined {
    const property = this.properties.property(value, key);
    if (property === undefined) {
      return undefined;
    }
    if (!Array.isArray(property)) {
      return [];
    }
    return property.filter(
      (entry): entry is number => typeof entry === 'number',
    );
  }

  private booleanProperty(value: unknown, key: string): boolean | undefined {
    const property = this.properties.property(value, key);
    return typeof property === 'boolean' ? property : undefined;
  }

  private lineUpsOf(file: unknown, key: string): unknown[] {
    const roster = this.properties.property(
      this.properties.property(file, key),
      'roster',
    );
    return this.arrayProperty(roster, 'lineUps');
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
