import type { CharacteristicLine } from '@blood-bowl-tracker/api-contract';
import { PLAYER_CHARACTERISTICS } from '@blood-bowl-tracker/domain-enums';
import { Injectable } from '@nestjs/common';
import type { CheerioAPI } from 'cheerio';

import type { BblSkillRef } from '../shared/skill-entry.service';
import { SkillEntryService } from '../shared/skill-entry.service';
import type { BblPage } from '../source/bbl-page.types';
import { NormalizeExtractedTextService } from '../source/normalize-extracted-text.service';

/** One race a position can play for: its numeric BBL id and display name. */
interface BblPositionRace {
  bblId: string;
  name: string;
}

/**
 * One position's raw characteristics line, exactly as the page shows it. This
 * is deliberately format-agnostic: a `-` in the Passing cell becomes `null`
 * here, and the decision between `null` and `0` is made later, per target
 * rules set, by BblPositionCharacteristicsImportService. An alias of the
 * shared `CharacteristicLine`, kept under this name because position-side
 * consumers already import it.
 */
export type BblPositionCharacteristics = CharacteristicLine;

/**
 * One skill reference parsed out of a position's Skills cell. An alias of
 * the shared `BblSkillRef`, kept under this name because position-side
 * consumers already import it.
 */
export type BblPositionSkillRef = BblSkillRef;

/**
 * A position ("player type") extracted from a `p=pt` page. `typId` is the
 * position's own numeric BBL id (the page's `typID` param); `name` is the
 * `<h1>` display name; `races` are the races listed under "Can play for:";
 * `isStarPlayer` indicates whether the skill-improvement-categories cell
 * contains the literal text "None (star player)"; `characteristics` is the
 * MA/ST/AG/PA/AV line from the characteristics table, if present.
 */
export interface BblPosition {
  typId: string;
  name: string;
  races: BblPositionRace[];
  isStarPlayer: boolean;
  characteristics: BblPositionCharacteristics | undefined;
  /**
   * The Skills column's comma-separated list, one ref per skill. A trailing
   * parenthetical (`Loner (4+)`, `Mighty Blow (+1)`) is split out into
   * `attributeValue`, separate from the skill's own bare `name`. Empty when
   * the cell is blank or the characteristics table is missing.
   */
  skills: BblPositionSkillRef[];
}

@Injectable()
export class PositionPageParser {
  constructor(
    private readonly normalizeText: NormalizeExtractedTextService,
    private readonly skillEntries: SkillEntryService,
  ) {}

  /**
   * Extract the position from a `p=pt` page. The name is the `<h1>` text; the
   * races are the "Can play for:" links, each `default.asp?p=tl#<raceId>` with
   * the race display name as its text (the same `p=tl#<id>` convention team
   * pages use for races). On a `pt` page those are the only `p=tl#` links, so
   * every such anchor is a listed race. Returns undefined when the page has no
   * `<h1>` name or the `typID` param is absent; returns an empty `races` array
   * when the position lists no race.
   */
  extractPosition(page: BblPage): BblPosition | undefined {
    const typId = page.params.typID ?? '';
    const $ = page.load();
    const name = this.normalizeText.normalize($('h1').first().text());
    if (!name || !typId) {
      return undefined;
    }

    const races: BblPositionRace[] = [];
    const seen = new Set<string>();
    $('a').each((_index, element) => {
      const href = $(element).attr('href') ?? '';
      const bblId = /[&?]p=tl#(\d+)/v.exec(href)?.[1];
      if (bblId === undefined) {
        return;
      }
      const raceName = this.normalizeText.normalize($(element).text());
      if (!raceName || seen.has(bblId)) {
        return;
      }
      seen.add(bblId);
      races.push({ bblId, name: raceName });
    });

    let isStarPlayer = false;
    $('td').each((_index, element) => {
      if (
        this.normalizeText.normalize($(element).text()) === 'None (star player)'
      ) {
        isStarPlayer = true;
        return false;
      }
      return undefined;
    });

    return {
      typId,
      name,
      races,
      isStarPlayer,
      characteristics: this.extractCharacteristics($),
      skills: this.extractSkills($),
    };
  }

  /**
   * The MA/ST/AG/PA/AV values from the characteristics table: the row whose
   * first five cells are exactly those headers, and the `td`s of the row
   * immediately after it. A `pt` page carries several `trlisthead` rows, so the
   * table is found by its header *text*, not by its class. Returns undefined
   * when no such table is found, a required (non-Passing) value is unreadable,
   * or the Passing cell holds something other than a genuine `-` or a readable
   * number — an anomaly on real BBL data, guarded defensively rather than
   * expected.
   */
  private extractCharacteristics(
    $: CheerioAPI,
  ): BblPositionCharacteristics | undefined {
    for (const row of $('tr').toArray()) {
      const headers = $(row)
        .children('th, td')
        .toArray()
        .map((cell) => this.normalizeText.normalize($(cell).text()));
      if (PLAYER_CHARACTERISTICS.some((header, i) => headers[i] !== header)) {
        continue;
      }
      const cells = $(row).next('tr').children('td').toArray();
      if (cells.length < PLAYER_CHARACTERISTICS.length) {
        return undefined;
      }
      const texts = cells
        .slice(0, PLAYER_CHARACTERISTICS.length)
        .map((cell) => this.normalizeText.normalize($(cell).text()));
      const [moveText, strengthText, agilityText, passingText, armourText] =
        texts;
      const move = this.parseCharacteristic(moveText);
      const strength = this.parseCharacteristic(strengthText);
      const agility = this.parseCharacteristic(agilityText);
      const armour = this.parseCharacteristic(armourText);
      // Passing is the only column where `-` is a legitimate value; anything
      // else that fails to parse (garbage text, an empty cell) rejects the
      // whole line, same as an unreadable Move/Strength/Agility/Armour cell,
      // rather than being silently accepted as if it were a genuine `-`.
      const passing =
        passingText === '-' ? null : this.parseCharacteristic(passingText);
      if (
        move === undefined ||
        strength === undefined ||
        agility === undefined ||
        armour === undefined ||
        passing === undefined
      ) {
        return undefined;
      }
      return { move, strength, agility, passing, armour };
    }
    return undefined;
  }

  /**
   * The Skills cell of the characteristics table: the sixth cell of the row
   * after the MA/ST/AG/PA/AV header row, split on top-level commas only, then
   * each comma-split entry resolved into a skill ref (see `resolveSkillRefs`).
   * Returns an empty list when there is no such table, no sixth cell, or the
   * cell is blank — a position with no starting skills is the common case,
   * not an anomaly.
   */
  private extractSkills($: CheerioAPI): BblPositionSkillRef[] {
    for (const row of $('tr').toArray()) {
      const headers = $(row)
        .children('th, td')
        .toArray()
        .map((cell) => this.normalizeText.normalize($(cell).text()));
      if (PLAYER_CHARACTERISTICS.some((header, i) => headers[i] !== header)) {
        continue;
      }
      const cells = $(row).next('tr').children('td').toArray();
      const skillsCell = cells.at(PLAYER_CHARACTERISTICS.length);
      if (skillsCell === undefined) {
        return [];
      }
      const entries = this.normalizeText
        .normalize($(skillsCell).text())
        .split(',')
        .map((skill) => this.normalizeText.normalize(skill))
        .filter((skill) => skill.length > 0);
      return entries.flatMap((entry) =>
        this.skillEntries.resolveSkillRefs(entry),
      );
    }
    return [];
  }

  /**
   * One characteristics cell: parses a plain or `+`-suffixed number (the
   * trailing `+` is display formatting the database does not store),
   * returning undefined for anything unparseable. Matches the whole cell text
   * against the expected shape first — `Number.parseInt` alone would accept
   * a numeric prefix followed by garbage (e.g. `parseInt('6x', 10) === 6`).
   * A missing cell counts as unparseable.
   */
  private parseCharacteristic(text: string | undefined): number | undefined {
    if (text === undefined || !/^\d+\+?$/v.test(text)) {
      return undefined;
    }
    return Number.parseInt(text, 10);
  }
}
