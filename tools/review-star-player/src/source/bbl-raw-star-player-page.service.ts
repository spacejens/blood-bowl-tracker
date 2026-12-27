import { PLAYER_CHARACTERISTICS } from '@blood-bowl-tracker/domain-enums';
import { Injectable } from '@nestjs/common';
import * as cheerio from 'cheerio';

import { StarPlayerNameMatcherService } from '../shared/star-player-name-matcher.service';
import { BblMirrorReaderService } from './bbl-mirror-reader.service';
import type { BblRawSkillRef } from './bbl-skill-entry.service';
import { BblSkillEntryService } from './bbl-skill-entry.service';

/** BBL's own position ids are always plain numbers (the `typID` param). */
const NUMERIC_TYP_ID = /^\d+$/v;

/** The marker cell every star player's page carries. */
const STAR_MARKER = 'None (star player)';

/** `inducement price: 230 000 gp`, as the page writes a star's cost. */
const INDUCEMENT_PRICE = /inducement price:\s*([\d\s.,]+gp)/iv;

/** One star's raw characteristics line, exactly as the page shows it. */
export interface BblRawCharacteristics {
  move: string;
  strength: string;
  agility: string;
  /** undefined when the page shows a literal `-`. */
  passing: string | undefined;
  armour: string;
}

/** What BBL's own `p=pt` page says about one star player. */
/**
 * Exact and normalized spellings are separate maps, so an exact-name page is
 * never shadowed by an earlier page that merely normalizes to the same name.
 */
interface NameIndex {
  readonly exact: Map<string, BblRawStarPlayer>;
  readonly normalized: Map<string, BblRawStarPlayer>;
}

export interface BblRawStarPlayer {
  typId: string;
  name: string;
  /** The inducement price line verbatim, e.g. `230 000 gp`. */
  cost: string | undefined;
  /** The "Can play for:" cell's text, e.g. `Any team with Elven Kingdoms League`. */
  canPlayFor: string | undefined;
  /** The skills cell verbatim; shown but never compared. */
  skills: string | undefined;
  /**
   * The same skills cell, split into refs. The verbatim `skills` string above
   * stays as-is for display; these refs are what the starting-skills panel
   * formats and compares.
   */
  skillRefs: BblRawSkillRef[];
  characteristics: BblRawCharacteristics | undefined;
}

/**
 * Reads BBL's own position pages and keeps the star-player ones. Parsed here
 * with cheerio, never through tools/import-bbl's PositionPageParser — the
 * importer's reading of these pages is what the report exists to check.
 *
 * Two lookups, because a star's DB row does not always carry a BBL typID: the
 * importer registers `"<typId>-<raceBblId>"` ids only for the races the page
 * listed, so a star whose page lists none has a `Name` id and nothing else.
 * `starFor` addresses a page directly; `starForName` falls back to a one-time
 * sweep of every `default.asp?p=pt&typID=<n>` file (about 216 of them in this
 * repo's mirror, so the sweep is cheap), indexed by typID and by name.
 *
 * The name index is keyed both by an exact fold and by
 * `StarPlayerNameMatcherService.normalize()`, so a lookup tries an exact
 * match first and falls back to the normalized form — BBL and TP disagree
 * routinely on apostrophes, quote style and a duo star's parenthesised
 * partner, and a raw source lookup keyed on exact text alone would report
 * "no data" for a star that really is there under a different spelling.
 */
@Injectable()
export class BblRawStarPlayerPageService {
  private readonly byTypId = new Map<string, BblRawStarPlayer | undefined>();
  private sweep: Promise<NameIndex> | undefined;

  constructor(
    private readonly reader: BblMirrorReaderService,
    private readonly names: StarPlayerNameMatcherService,
    private readonly skillEntries: BblSkillEntryService,
  ) {}

  async starFor(typId: string): Promise<BblRawStarPlayer | undefined> {
    if (!NUMERIC_TYP_ID.test(typId)) {
      return undefined;
    }
    if (this.byTypId.has(typId)) {
      return this.byTypId.get(typId);
    }
    const page = await this.reader.readPage(`default.asp?p=pt&typID=${typId}`);
    const parsed = page === undefined ? undefined : this.parse(typId, page);
    this.byTypId.set(typId, parsed);
    return parsed;
  }

  /**
   * The star page whose `<h1>` names this star: an exact fold match first,
   * then a fall back to `StarPlayerNameMatcherService.normalize()`.
   */
  async starForName(name: string): Promise<BblRawStarPlayer | undefined> {
    this.sweep ??= this.buildNameIndex();
    const index = await this.sweep;
    return (
      index.exact.get(this.key(name)) ??
      index.normalized.get(this.names.normalize(name))
    );
  }

  private async buildNameIndex(): Promise<NameIndex> {
    const exact = new Map<string, BblRawStarPlayer>();
    const normalized = new Map<string, BblRawStarPlayer>();
    for (const filename of await this.reader.listPositionPageFilenames()) {
      const typId = filename.slice(filename.lastIndexOf('=') + 1);
      const star = await this.starFor(typId);
      if (star === undefined) {
        continue;
      }
      this.addFirst(exact, this.key(star.name), star);
      this.addFirst(normalized, this.names.normalize(star.name), star);
    }
    return { exact, normalized };
  }

  private addFirst(
    index: Map<string, BblRawStarPlayer>,
    key: string,
    star: BblRawStarPlayer,
  ): void {
    if (!index.has(key)) {
      index.set(key, star);
    }
  }

  private key(name: string): string {
    return name.trim().replace(/\s+/gv, ' ').toLowerCase();
  }

  /** A page is a star player's exactly when it carries the marker cell. */
  private parse(typId: string, page: string): BblRawStarPlayer | undefined {
    const $ = cheerio.load(page);
    const name = this.text($('h1').first().text());
    if (name === '' || !this.isStarPlayer($)) {
      return undefined;
    }
    const row = this.characteristicsRow($);
    const characteristics =
      row === undefined ? undefined : this.characteristics($, row);
    const skills =
      row === undefined || characteristics === undefined
        ? undefined
        : this.skills($, row);
    return {
      typId,
      name,
      cost: this.cost($),
      canPlayFor: this.canPlayFor($),
      skills,
      skillRefs: this.skillEntries.parseCell(skills ?? ''),
      characteristics,
    };
  }

  private isStarPlayer($: cheerio.CheerioAPI): boolean {
    return $('td')
      .toArray()
      .some((cell) => this.text($(cell).text()) === STAR_MARKER);
  }

  private cost($: cheerio.CheerioAPI): string | undefined {
    const match = INDUCEMENT_PRICE.exec(this.text($('body').text()));
    return match === null ? undefined : this.text(match.at(1) ?? '');
  }

  /**
   * The "Can play for:" table's single data cell. BBL writes either nothing
   * (a star with no recorded eligibility line) or
   * `Any team with <special rule>`; both are shown verbatim, because deciding
   * what that phrase implies is exactly the reviewer's job.
   */
  private canPlayFor($: cheerio.CheerioAPI): string | undefined {
    for (const row of $('tr').toArray()) {
      const header = this.text($(row).children('th').first().text());
      if (header !== 'Can play for:') {
        continue;
      }
      const cell = this.text($(row).next('tr').children('td').first().text());
      return cell === '' ? undefined : cell;
    }
    return undefined;
  }

  private skills(
    $: cheerio.CheerioAPI,
    row: NonNullable<ReturnType<typeof this.characteristicsRow>>,
  ): string | undefined {
    const cells = row.children('td').toArray();
    const skills = cells.at(PLAYER_CHARACTERISTICS.length);
    const text = skills === undefined ? '' : this.text($(skills).text());
    return text === '' ? undefined : text;
  }

  private characteristics(
    $: cheerio.CheerioAPI,
    row: NonNullable<ReturnType<typeof this.characteristicsRow>>,
  ): BblRawCharacteristics | undefined {
    const cells = row.children('td').toArray();
    if (cells.length < PLAYER_CHARACTERISTICS.length) {
      return undefined;
    }
    const texts = cells
      .slice(0, PLAYER_CHARACTERISTICS.length)
      .map((cell) => this.text($(cell).text()));
    return this.characteristicsFrom(texts);
  }

  /** The `<tr>` directly under the `MA ST AG PA AV` header row. */
  private characteristicsRow($: cheerio.CheerioAPI) {
    for (const row of $('tr').toArray()) {
      const headers = $(row)
        .children('th, td')
        .toArray()
        .map((cell) => this.text($(cell).text()));
      if (PLAYER_CHARACTERISTICS.every((header, i) => headers[i] === header)) {
        const next = $(row).next('tr');
        return next.length > 0 ? next : undefined;
      }
    }
    return undefined;
  }

  private characteristicsFrom(
    texts: string[],
  ): BblRawCharacteristics | undefined {
    const [moveText, strengthText, agilityText, passingText, armourText] =
      texts;
    const move = this.value(moveText);
    const strength = this.value(strengthText);
    const agility = this.value(agilityText);
    const armour = this.value(armourText);
    const passing = passingText === '-' ? undefined : this.value(passingText);
    if (
      move === undefined ||
      strength === undefined ||
      agility === undefined ||
      armour === undefined ||
      (passingText !== '-' && passing === undefined)
    ) {
      return undefined;
    }
    return { move, strength, agility, passing, armour };
  }

  /** A plain or `+`-suffixed number as scraped; anything else is unreadable. */
  private value(text: string | undefined): string | undefined {
    return text !== undefined && /^\d+\+?$/v.test(text) ? text : undefined;
  }

  private text(raw: string): string {
    return raw.replace(/\xA0/gv, ' ').trim().replace(/\s+/gv, ' ');
  }
}
