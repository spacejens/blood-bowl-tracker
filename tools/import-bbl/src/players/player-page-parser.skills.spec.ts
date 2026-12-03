import { beforeEach, describe, expect, it } from 'vitest';

import type { PlayerPageParser } from './player-page-parser';
import {
  makeParser,
  playerHeader,
  playerPage,
} from './player-page-parser.test-helpers';

describe('PlayerPageParser skills cell', () => {
  let parser: PlayerPageParser;

  beforeEach(async () => {
    parser = await makeParser();
  });

  /** The header block and links every player page needs for extractPlayer to succeed. */
  const PLAYER_LINKS =
    playerHeader() +
    '<a href="default.asp?p=pt&typID=33">Goblin Linemen</a>' +
    '<a href="default.asp?p=tm&t=knu">Knights</a>';

  /**
   * A full player page whose characteristics row's sixth (Skills) cell holds
   * the given markup.
   */
  function parsePlayerWithSkillsCell(cellHtml: string) {
    const page = playerPage(
      '<h1>Griff Oberwald</h1>' +
        PLAYER_LINKS +
        '<table class="tblist">' +
        '<tr class="trlisthead">' +
        '<th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th>' +
        '</tr>' +
        '<tr>' +
        '<td>5</td><td>3</td><td>3+</td><td>4+</td><td>8+</td>' +
        `<td>${cellHtml}</td>` +
        '</tr>' +
        '</table>',
    );
    return parser.extractPlayer(page);
  }

  /**
   * A full player page whose characteristics row carries only the five
   * value cells, with no Skills cell at all.
   */
  function parsePlayerWithoutSkillsCell() {
    const page = playerPage(
      '<h1>Griff Oberwald</h1>' +
        PLAYER_LINKS +
        '<table class="tblist">' +
        '<tr class="trlisthead">' +
        '<th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th>' +
        '</tr>' +
        '<tr>' +
        '<td>5</td><td>3</td><td>3+</td><td>4+</td><td>8+</td>' +
        '</tr>' +
        '</table>',
    );
    return parser.extractPlayer(page);
  }

  it('reads plain entries as starting skills with no advancement order', () => {
    const player = parsePlayerWithSkillsCell('Stunty, Right Stuff, Dodge');

    expect(player?.skills).toEqual([
      { name: 'Stunty', source: 'starting' },
      { name: 'Right Stuff', source: 'starting' },
      { name: 'Dodge', source: 'starting' },
    ]);
  });

  it('reads a coloured entry as an advancement, numbered among gained skills only', () => {
    const player = parsePlayerWithSkillsCell(
      "Stunty, <span style='color:#006020'>Dauntless</span>, Dodge, " +
        "<span style='color:#006020'>Block</span>",
    );

    expect(player?.skills).toEqual([
      { name: 'Stunty', source: 'starting' },
      { name: 'Dauntless', source: 'advancement', advancementOrder: 1 },
      { name: 'Dodge', source: 'starting' },
      { name: 'Block', source: 'advancement', advancementOrder: 2 },
    ]);
  });

  it('splits a parenthetical on a gained skill into its attribute value', () => {
    const player = parsePlayerWithSkillsCell(
      "<span style='color:#006020'>Mighty Blow (+1)</span>",
    );

    expect(player?.skills).toEqual([
      {
        name: 'Mighty Blow',
        attributeValue: '+1',
        source: 'advancement',
        advancementOrder: 1,
      },
    ]);
  });

  it('skips a pending advancement slot without numbering it', () => {
    const player = parsePlayerWithSkillsCell(
      "Dodge, <span style='color:#006020'>Dauntless</span>, " +
        "<span style='color:#006020'> <span style='color:#f02020'>?</span></span>",
    );

    expect(player?.skills).toEqual([
      { name: 'Dodge', source: 'starting' },
      { name: 'Dauntless', source: 'advancement', advancementOrder: 1 },
    ]);
  });

  it('skips a pending slot recognised by its "?" text alone, without the red colour', () => {
    const player = parsePlayerWithSkillsCell(
      "Dodge, <span style='color:#006020'> <span>?</span></span>",
    );

    expect(player?.skills).toEqual([{ name: 'Dodge', source: 'starting' }]);
  });

  it('keeps a nested span inside a gained skill when it is not the pending marker', () => {
    const player = parsePlayerWithSkillsCell(
      "<span style='color:#006020'>Mighty <span>Blow</span></span>",
    );

    expect(player?.skills).toEqual([
      { name: 'Mighty Blow', source: 'advancement', advancementOrder: 1 },
    ]);
  });

  it('reads an empty skills cell as no skills', () => {
    expect(parsePlayerWithSkillsCell('')?.skills).toEqual([]);
  });

  it('reads a page whose characteristics row has no skills cell as no skills', () => {
    expect(parsePlayerWithoutSkillsCell()?.skills).toEqual([]);
  });

  it('reads skills only from the table whose headers are exactly MA/ST/AG/PA/AV', () => {
    const page = playerPage(
      '<h1>Griff Oberwald</h1>' +
        PLAYER_LINKS +
        '<table class="tblist">' +
        '<tr class="trlisthead">' +
        '<th>ST</th><th>MA</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th>' +
        '</tr>' +
        '<tr><td>3</td><td>5</td><td>3+</td><td>4+</td><td>8+</td><td>Decoy</td></tr>' +
        '</table>' +
        '<table class="tblist">' +
        '<tr class="trlisthead">' +
        '<th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th>' +
        '</tr>' +
        '<tr><td>5</td><td>3</td><td>3+</td><td>4+</td><td>8+</td><td>Sure Hands</td></tr>' +
        '</table>',
    );

    expect(parser.extractPlayer(page)?.skills).toEqual([
      { name: 'Sure Hands', source: 'starting' },
    ]);
  });

  it('gives a player with no markers no characteristic increases', () => {
    expect(
      parsePlayerWithSkillsCell('Stunty, Dodge')?.characteristicIncreases,
    ).toEqual([]);
  });

  it('numbers an increase among the gained skills, shifting later skills by one', () => {
    const player = parsePlayerWithSkillsCell(
      "Block, Dauntless, <span style='color:#006020'>Dodge</span>, " +
        "<span style='color:#006020'> +MA</span>, " +
        "<span style='color:#006020'> Sprint</span>",
    );
    expect(player?.skills).toEqual([
      { name: 'Block', source: 'starting' },
      { name: 'Dauntless', source: 'starting' },
      { name: 'Dodge', source: 'advancement', advancementOrder: 1 },
      { name: 'Sprint', source: 'advancement', advancementOrder: 3 },
    ]);
    expect(player?.characteristicIncreases).toEqual([
      { characteristic: 'MA', advancementOrder: 2 },
    ]);
  });

  it('records the same marker twice when it appears twice', () => {
    const player = parsePlayerWithSkillsCell(
      "<span style='color:#006020'> +AG</span>, " +
        "<span style='color:#006020'>Dodge</span>, " +
        "<span style='color:#006020'> +AG</span>",
    );
    expect(player?.skills).toEqual([
      { name: 'Dodge', source: 'advancement', advancementOrder: 2 },
    ]);
    expect(player?.characteristicIncreases).toEqual([
      { characteristic: 'AG', advancementOrder: 1 },
      { characteristic: 'AG', advancementOrder: 3 },
    ]);
  });

  it('reads each of the five markers', () => {
    const player = parsePlayerWithSkillsCell(
      ['+MA', '+ST', '+AG', '+PA', '+AV']
        .map((marker) => `<span style='color:#006020'> ${marker}</span>`)
        .join(', '),
    );
    expect(
      player?.characteristicIncreases.map(
        (increase) => increase.characteristic,
      ),
    ).toEqual(['MA', 'ST', 'AG', 'PA', 'AV']);
  });

  it('does not number a pending slot', () => {
    const player = parsePlayerWithSkillsCell(
      "<span style='color:#006020'> +ST</span>, " +
        "<span style='color:#006020'> <span style='color:#f02020'>?</span></span>",
    );
    expect(player?.characteristicIncreases).toEqual([
      { characteristic: 'ST', advancementOrder: 1 },
    ]);
  });

  it('reads a page with no skills cell as no increases', () => {
    expect(parsePlayerWithoutSkillsCell()?.characteristicIncreases).toEqual([]);
  });

  it('treats a skill literally named "constructor" as an ordinary starting skill, not a characteristic-increase marker', () => {
    const player = parsePlayerWithSkillsCell('constructor, Dodge');

    expect(player?.skills).toEqual([
      { name: 'constructor', source: 'starting' },
      { name: 'Dodge', source: 'starting' },
    ]);
    expect(player?.characteristicIncreases).toEqual([]);
  });
});
