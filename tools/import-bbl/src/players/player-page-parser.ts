import type {
  CharacteristicLine,
  PlayerLastingInjuries,
} from '@blood-bowl-tracker/api-contract';
import type {
  PlayerCharacteristic,
  PlayerSkillSource,
  PlayerStatus,
} from '@blood-bowl-tracker/domain-enums';
import { PLAYER_CHARACTERISTICS } from '@blood-bowl-tracker/domain-enums';
import { Injectable } from '@nestjs/common';
import type { CheerioAPI } from 'cheerio';

import type { BblSkillRef } from '../shared/skill-entry.service';
import { SkillEntryService } from '../shared/skill-entry.service';
import type { BblPage } from '../source/bbl-page.types';
import { NormalizeExtractedTextService } from '../source/normalize-extracted-text.service';
import { SustainedInjuriesParser } from './sustained-injuries.parser';

/** A parsed DOM node, in the type cheerio itself uses. */
type AnyNode = ReturnType<CheerioAPI['root']>[number]['children'][number];

/** The label cell that identifies the sustained-injuries row. */
const SUSTAINED_INJURIES_LABEL = 'Sustained Injuries:';

/** How many cells precede the Skills cell in the characteristics row. */
const SKILLS_CELL_INDEX = PLAYER_CHARACTERISTICS.length;

/** The inline colour BBL renders a skill GAINED via advancement in. */
const GAINED_SKILL_COLOUR = '#006020';

/** The inline colour BBL renders the pending "?" advancement marker in. */
const PENDING_MARKER_COLOUR = '#f02020';

/** The pending advancement marker's own, normalized text content. */
const PENDING_MARKER_TEXT = '?';

/**
 * The player's own header block: the name under the portrait, whose `<b>`
 * also holds the player's status icons. Icons elsewhere on the page (on links
 * to other players, or beside the team link) are not this player's status.
 */
const PLAYER_HEADER_SELECTOR = 'div[style*="padding-bottom:1px"] > b';

/** The header icon BBL shows for a dead player. */
const DEAD_ICON_SRC = 'gfx/cross.gif';

/** The header icon BBL shows for a retired player. */
const RETIRED_ICON_SRC = 'gfx/retired.gif';

/** The header icon BBL shows for a temporarily retired player. */
const TEMPORARILY_RETIRED_ICON_SRC =
  'https://bloodbowlleague.com/gfx/retire.png';

/**
 * BBL's Skills cell mixes real skill names with these five pseudo-entries,
 * rendered in the same "gained" colour as a real advancement skill. Each marks
 * one characteristic increase: it is not a skill, but it is an advancement, so
 * it takes its place in the same numbering as the gained skills.
 */
const CHARACTERISTIC_INCREASE_MARKERS: ReadonlyMap<
  string,
  PlayerCharacteristic
> = new Map([
  ['+MA', 'MA'],
  ['+ST', 'ST'],
  ['+AG', 'AG'],
  ['+PA', 'PA'],
  ['+AV', 'AV'],
]);

/** One characteristic increase from the Skills cell, at its place among the player's advancements. */
export interface BblCharacteristicIncrease {
  characteristic: PlayerCharacteristic;
  /** 1-based, one numbering with the gained skills, in page order: BBL's real sequence. */
  advancementOrder: number;
}

/** What the Skills cell says a player has. */
export interface BblPlayerAdvancements {
  skills: BblPlayerSkillRef[];
  characteristicIncreases: BblCharacteristicIncrease[];
}

/**
 * One skill from a player's own Skills cell.
 *
 * BBL distinguishes only plain text (a starting skill) from a coloured span (a
 * skill gained via advancement). It records nothing about HOW a gained skill
 * was gained, which is why every one of them is `advancement` here -- unlike
 * TP, which reports the roll outright. The server's closing SPP adjustment
 * sync later records a gained skill as `chosen` or `random` when the spend the
 * page reports allows only one.
 *
 * `advancementOrder` is 1-based and counts every paid advancement in the cell,
 * gained skills and characteristic increases alike: starting skills
 * interleaved in the same cell and a pending "?" slot do not consume a
 * position in the sequence. Page order is the order the player took them, so
 * the import sends it confirmed.
 */
export interface BblPlayerSkillRef extends BblSkillRef {
  source: Extract<PlayerSkillSource, 'starting' | 'advancement'>;
  advancementOrder?: number;
}

/**
 * A player read off a `p=pl` page. `pid` is the player's page id (from
 * `page.params.pid`); `name` is the `<h1>` text. `typId` is the player's
 * position id (the `p=pt&typID=<N>` link); `teamCode` is the player's team
 * page id (the `p=tm&t=<code>` link).
 */
export interface BblPlayer {
  pid: string;
  name: string;
  typId: string;
  teamCode: string;
  /**
   * BBL's own displayed career SPP total — the parenthesized figure on the
   * "Unspent SPP" row (the middle cell is `reportedUnspentSpp`). `undefined`
   * when the row is absent or carries no parenthesized figure. Used only as an
   * input to computing `players.spp_adjustment`; it is never stored as
   * `players.spp_total`, because BBL's figure mixes award rates across eras —
   * its site recalculated pre-BB2020 totals at BB2020 rates, so the raw scraped
   * number isn't the era-correct total this repo wants `spp_total` to mean.
   */
  sppTotal: number | undefined;
  /**
   * BBL's own unspent SPP: the middle cell of the "Unspent SPP" row, signed
   * (BBL shows negative figures). `undefined` when the row is absent or the
   * cell holds no whole number. Sent to the server beside `sppTotal`, which
   * comes from the same row; the server decides whether to store it.
   */
  reportedUnspentSpp: number | undefined;
  /**
   * The MA/ST/AG/PA/AV line from the player's own characteristics table,
   * exactly as the page shows it. Non-nullable: a page whose line cannot be
   * read fails player extraction entirely, the same way a missing
   * name/position/team link does. Format-agnostic: a `-` in the Passing cell
   * becomes `null` here, and the decision between `null` and `0` is made
   * later, against the rules set of the player's era, by
   * BblPlayersImportService. Parsed independently of the position page's
   * line rather than sharing a helper, matching this package's per-entity
   * parser boundaries.
   */
  characteristics: CharacteristicLine;
  /**
   * The player's currently outstanding lasting injuries, from the page's
   * free-text "Sustained Injuries" row. Non-nullable, and a missing row is
   * NOT a parse failure the way a missing characteristics line is: "no
   * injuries" is an ordinary state that most pages are in, so an absent row
   * reads as all-clean.
   */
  lastingInjuries: PlayerLastingInjuries;
  /**
   * Every skill the player's Skills cell lists, starting and gained alike, in
   * the cell's own order. Empty when the cell is blank or absent -- a player
   * with no skills at all is an ordinary state, not a parse failure.
   */
  skills: BblPlayerSkillRef[];
  /**
   * The characteristic increases read from the `+MA`/`+ST`/`+AG`/`+PA`/`+AV`
   * markers in the Skills cell, in page order, each numbered among the gained
   * skills. Empty for a player with none.
   */
  characteristicIncreases: BblCharacteristicIncrease[];
  /**
   * The player's current status, from the icons in their header block:
   * `dead` for the cross, `retired` for the retired icon, `temporarily_retired`
   * for the temporary-retirement icon, and `active` when none is present (BBL
   * marks a player only once their status changes). When several icons are
   * present the precedence is dead, then retired, then temporarily retired. A
   * page without the header block fails player extraction entirely, like a
   * missing name/position/team link.
   */
  status: PlayerStatus;
}

@Injectable()
export class PlayerPageParser {
  constructor(
    private readonly normalizeText: NormalizeExtractedTextService,
    private readonly sustainedInjuries: SustainedInjuriesParser,
    private readonly skillEntries: SkillEntryService,
  ) {}

  /**
   * Extract player data from a player page. Reads `pid` from the page params,
   * `name` from the `<h1>` element, and `typId`/`teamCode` from position/team
   * links. A player page links its position (`default.asp?p=pt&typID=<digits>`)
   * and its team (`default.asp?p=tm&t=<code>`). The first of each is used.
   * Returns undefined when the pid, position link, team link, readable
   * characteristics line, or player header block is absent, or when the page
   * has no `<h1>` element at all. An `<h1>` that is present but empty is
   * accepted as a valid, empty name (`''`) — some BBL players legitimately
   * have no name.
   */
  extractPlayer(page: BblPage): BblPlayer | undefined {
    const $ = page.load();
    const pid = page.params.pid;
    const name = this.normalizeText.normalize($('h1').first().text());
    let typId: string | undefined;
    let teamCode: string | undefined;

    $('a').each((_index, element) => {
      const href = $(element).attr('href') ?? '';
      if (!typId) {
        const typMatch = /[?&]p=pt&typID=(\d+)/.exec(href);
        if (typMatch) {
          typId = typMatch[1];
        }
      }
      if (!teamCode) {
        // Team codes can contain non-ASCII letters (e.g. "gås", "häl"), so
        // match everything up to the next query param or fragment rather than
        // an ASCII-only character class.
        const teamMatch = /[?&]p=tm&t=([^&#]+)/.exec(href);
        if (teamMatch) {
          teamCode = teamMatch[1];
        }
      }
    });

    if (!pid || $('h1').length === 0 || !typId || !teamCode) {
      return undefined;
    }
    const characteristics = this.extractCharacteristics($);
    if (!characteristics) {
      return undefined;
    }
    const status = this.extractStatus($);
    if (status === undefined) {
      return undefined;
    }
    const { skills, characteristicIncreases } = this.extractSkills($);
    return {
      pid,
      name,
      typId,
      teamCode,
      ...this.extractSppFigures($),
      characteristics,
      lastingInjuries: this.extractLastingInjuries($),
      skills,
      characteristicIncreases,
      status,
    };
  }

  /**
   * The player's status, from the image sources inside their header `<b>`.
   * Matched on the exact `src`, so the retired-team icon
   * (`gfx/retiredteam.gif`) and the bounty icon never count. Precedence when
   * several are present: dead, retired, temporarily retired, active. Returns
   * undefined when the page has no header block at all.
   */
  private extractStatus($: CheerioAPI): PlayerStatus | undefined {
    const header = $(PLAYER_HEADER_SELECTOR).first();
    if (header.length === 0) {
      return undefined;
    }
    const sources = header
      .find('img')
      .toArray()
      .map((image) => $(image).attr('src') ?? '');
    if (sources.includes(DEAD_ICON_SRC)) {
      return 'dead';
    }
    if (sources.includes(RETIRED_ICON_SRC)) {
      return 'retired';
    }
    if (sources.includes(TEMPORARILY_RETIRED_ICON_SRC)) {
      return 'temporarily_retired';
    }
    return 'active';
  }

  /**
   * Both figures of the "Unspent SPP" row: find the label cell, then read
   * the cell next to it as the unspent figure and the first parenthesized
   * integer in the row as the career total. A missing row, or a cell with no
   * usable number, is not an error: that figure is undefined.
   */
  private extractSppFigures($: ReturnType<BblPage['load']>): {
    sppTotal: number | undefined;
    reportedUnspentSpp: number | undefined;
  } {
    for (const element of $('td').toArray()) {
      if (this.normalizeText.normalize($(element).text()) !== 'Unspent SPP:') {
        continue;
      }
      const rowText = this.normalizeText.normalize($(element).parent().text());
      const total = /\((\d+)\)/.exec(rowText);
      const unspent = this.normalizeText.normalize(
        $(element).next('td').text(),
      );
      return {
        sppTotal: total ? Number(total[1]) : undefined,
        reportedUnspentSpp: /^-?\d+$/.test(unspent)
          ? Number(unspent)
          : undefined,
      };
    }
    return { sppTotal: undefined, reportedUnspentSpp: undefined };
  }

  /**
   * The sustained-injuries cell, located the same way the SPP figures are: find
   * the label cell by its exact text, then read the cell next to it. Cheerio
   * flattens the label's anchor, so the comparison is against plain text.
   *
   * `<br>` is replaced with a space before flattening: `.text()` drops it with
   * no separator, which would glue the miss-next-game sentence onto whatever
   * preceded it ("1 niggling inj.Must miss..."). The parser tolerates that
   * anyway, but keeping the words apart makes the extracted text readable in
   * a debugger and in any future raw rendering of it.
   *
   * A page with no such row yields the all-clean value, not undefined — see
   * `BblPlayer.lastingInjuries`.
   */
  private extractLastingInjuries($: CheerioAPI): PlayerLastingInjuries {
    for (const element of $('td').toArray()) {
      if (
        this.normalizeText.normalize($(element).text()) !==
        SUSTAINED_INJURIES_LABEL
      ) {
        continue;
      }
      const valueCell = $(element).next('td');
      if (valueCell.length === 0) {
        // The label WAS found, so this is a malformed/truncated page, not the
        // ordinary "no injury row at all" case handled below. Defaulting to
        // the same clean result here could silently overwrite a genuinely
        // injured player's data if the page ever fails to load completely.
        throw new Error('Invalid sustained-injuries row: missing value cell');
      }
      const html = (valueCell.html() ?? '').replace(/<br\s*\/?>/gi, ' ');
      return this.sustainedInjuries.parse(
        this.normalizeText.normalize($(`<td>${html}</td>`).text()),
      );
    }
    return this.sustainedInjuries.parse('');
  }

  /**
   * The MA/ST/AG/PA/AV values from the player's characteristics table: the row
   * whose first five cells are exactly those headers, and the `td`s of the row
   * immediately after it. A `pl` page carries several `trlisthead` rows, so the
   * table is found by its header *text*, not by its class. Returns undefined
   * when no such table is found, a required (non-Passing) value is unreadable,
   * or the Passing cell holds something other than a genuine `-` or a readable
   * number.
   */
  private extractCharacteristics(
    $: CheerioAPI,
  ): CharacteristicLine | undefined {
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
      // whole line, rather than being silently accepted as if it were a `-`.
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
   * One characteristics cell: parses a plain or `+`-suffixed number (the
   * trailing `+` is display formatting the database does not store),
   * returning undefined for anything unparseable. Matches the whole cell text
   * against the expected shape first — `Number.parseInt` alone would accept
   * a numeric prefix followed by garbage (e.g. `parseInt('6x', 10) === 6`).
   * A missing cell counts as unparseable.
   */
  private parseCharacteristic(text: string | undefined): number | undefined {
    if (text === undefined || !/^\d+\+?$/.test(text)) {
      return undefined;
    }
    return Number.parseInt(text, 10);
  }

  /**
   * The Skills cell of the player's characteristics table: the sixth cell of
   * the row after the MA/ST/AG/PA/AV header row. Returns no skills and no
   * increases when there is no such table, no sixth cell,
   * or the cell is blank.
   */
  private extractSkills($: CheerioAPI): BblPlayerAdvancements {
    for (const row of $('tr').toArray()) {
      const headers = $(row)
        .children('th, td')
        .toArray()
        .map((cell) => this.normalizeText.normalize($(cell).text()));
      if (PLAYER_CHARACTERISTICS.some((header, i) => headers[i] !== header)) {
        continue;
      }
      const cells = $(row).next('tr').children('td').toArray();
      const skillsCell = cells.at(SKILLS_CELL_INDEX);
      if (skillsCell === undefined) {
        return { skills: [], characteristicIncreases: [] };
      }
      return this.readSkillsCell($, skillsCell);
    }
    return { skills: [], characteristicIncreases: [] };
  }

  /**
   * Split one Skills cell into refs, walking its child nodes rather than its
   * flattened text: the starting-vs-gained distinction is carried ONLY by the
   * inline colour of a wrapping span, which `.text()` throws away.
   *
   * Commas live in the cell's plain text nodes and never inside a coloured
   * span, so an entry is built by accumulating text until the next comma; a
   * coloured span encountered while accumulating marks the entry in progress
   * as gained.
   *
   * A coloured span whose only content is the red "?" marker is a pending,
   * unresolved advancement roll -- an ordinary mid-advancement state with no
   * skill to record yet -- so it contributes no text and its entry is dropped.
   *
   * A resolved ref whose name is exactly one of the five characteristic-
   * increase markers (`+MA`/`+ST`/`+AG`/`+PA`/`+AV`) is not a skill: it is
   * returned as a characteristic increase instead, taking the next
   * `advancementOrder` number alongside the gained skills. The same marker can
   * appear more than once for one player. Starting skills and a pending "?"
   * take no number.
   */
  private readSkillsCell($: CheerioAPI, cell: AnyNode): BblPlayerAdvancements {
    const refs: BblPlayerSkillRef[] = [];
    const characteristicIncreases: BblCharacteristicIncrease[] = [];
    let advancementCount = 0;
    let text = '';
    let gained = false;

    const flush = (): void => {
      const entry = this.normalizeText.normalize(text);
      text = '';
      const wasGained = gained;
      gained = false;
      if (entry.length === 0) {
        return;
      }
      for (const ref of this.skillEntries.resolveSkillRefs(entry)) {
        const characteristic = CHARACTERISTIC_INCREASE_MARKERS.get(ref.name);
        if (characteristic !== undefined) {
          advancementCount += 1;
          characteristicIncreases.push({
            characteristic,
            advancementOrder: advancementCount,
          });
          continue;
        }
        if (!wasGained) {
          refs.push({ ...ref, source: 'starting' });
          continue;
        }
        advancementCount += 1;
        refs.push({
          ...ref,
          source: 'advancement',
          advancementOrder: advancementCount,
        });
      }
    };

    for (const node of $(cell).contents().toArray()) {
      const element = $(node);
      const colour = element.attr('style') ?? '';
      if (colour.includes(GAINED_SKILL_COLOUR)) {
        // A nested red "?" is the pending marker; removing ONLY that specific
        // nested span (matched by its own colour or its exact "?" text)
        // leaves an empty span, which flush() then drops as the empty entry
        // it is. Scoped this narrowly rather than removing every nested span
        // unconditionally, so a real skill's text nested inside a gained
        // span for some other reason is not silently dropped alongside it.
        const inner = element.clone();
        inner.find('span').each((_index, span) => {
          const spanElement = $(span);
          const spanColour = spanElement.attr('style') ?? '';
          const spanText = this.normalizeText.normalize(spanElement.text());
          if (
            spanColour.includes(PENDING_MARKER_COLOUR) ||
            spanText === PENDING_MARKER_TEXT
          ) {
            spanElement.remove();
          }
        });
        const value = this.normalizeText.normalize(inner.text());
        if (value.length > 0) {
          text += value;
          gained = true;
        }
        continue;
      }
      for (const [index, part] of element.text().split(',').entries()) {
        if (index > 0) {
          flush();
        }
        text += part;
      }
    }
    flush();
    return { skills: refs, characteristicIncreases };
  }
}
