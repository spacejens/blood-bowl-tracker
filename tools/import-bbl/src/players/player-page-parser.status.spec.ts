import { beforeEach, describe, expect, it } from 'vitest';

import type { PlayerPageParser } from './player-page-parser';
import {
  makeParser,
  playerHeader,
  playerPage,
} from './player-page-parser.test-helpers';

describe('PlayerPageParser status', () => {
  let parser: PlayerPageParser;

  beforeEach(async () => {
    parser = await makeParser();
  });

  /** The position and team links every player page needs. */
  const LINKS =
    '<a href="default.asp?p=pt&typID=33">Goblin Linemen</a>' +
    '<a href="default.asp?p=tm&t=knu">Knights</a>';

  /** A characteristics table that always parses. */
  const CHARACTERISTICS =
    '<table class="tblist">' +
    '<tr class="trlisthead">' +
    '<th>MA</th><th>ST</th><th>AG</th><th>PA</th><th>AV</th><th>Skills</th>' +
    '</tr>' +
    '<tr><td>5</td><td>3</td><td>3+</td><td>4+</td><td>8+</td><td></td></tr>' +
    '</table>';

  const DEAD_ICON = "<img src='gfx/cross.gif' align='absmiddle' alt='dead'>";
  const RETIRED_ICON =
    "<img src='gfx/retired.gif' align='absmiddle' alt='retired'>";
  const TEMPORARILY_RETIRED_ICON =
    "<img src='https://bloodbowlleague.com/gfx/retire.png' align='absmiddle' " +
    "alt='Temporarily retired' title='Temporarily retired'>";
  const BOUNTY_ICON =
    "<img src='gfx/bounty.gif' align='absmiddle' alt='Bounty of 50 kgp'>";

  /** A full player page whose header carries the given icons, plus extra markup. */
  function parseWithHeader(icons: string, extra = '') {
    return parser.extractPlayer(
      playerPage(
        '<h1>Griff Oberwald</h1>' +
          playerHeader(icons) +
          LINKS +
          extra +
          CHARACTERISTICS,
      ),
    );
  }

  it('reads a header with no icon as active', () => {
    expect(parseWithHeader('')?.status).toBe('active');
  });

  it('reads the cross icon as dead', () => {
    expect(parseWithHeader(DEAD_ICON)?.status).toBe('dead');
  });

  it('reads the retired icon as retired', () => {
    expect(parseWithHeader(RETIRED_ICON)?.status).toBe('retired');
  });

  it('reads dead when both the retired and the cross icon are present, whatever their order', () => {
    expect(parseWithHeader(RETIRED_ICON + DEAD_ICON)?.status).toBe('dead');
    expect(parseWithHeader(DEAD_ICON + RETIRED_ICON)?.status).toBe('dead');
  });

  it('does not treat a bounty icon as a status', () => {
    expect(parseWithHeader(BOUNTY_ICON)?.status).toBe('active');
  });

  it('reads the status next to a bounty icon', () => {
    expect(parseWithHeader(BOUNTY_ICON + DEAD_ICON)?.status).toBe('dead');
    expect(parseWithHeader(BOUNTY_ICON + RETIRED_ICON)?.status).toBe('retired');
  });

  it('ignores a cross icon on a link to another player elsewhere on the page', () => {
    const killerLink =
      "<a href='default.asp?p=pl&pid=718'>Tarrakh" +
      "<img src='gfx/cross.gif' border='0' align='absmiddle' title='dead'></a>";

    expect(parseWithHeader('', killerLink)?.status).toBe('active');
    expect(parseWithHeader(RETIRED_ICON, killerLink)?.status).toBe('retired');
  });

  it('ignores the retired-team icon beside the team link', () => {
    const retiredTeam =
      "<img src='gfx/retiredteam.gif' align='absmiddle' alt='team retired'>";

    expect(parseWithHeader('', retiredTeam)?.status).toBe('active');
  });

  it('reads the temporarily-retired icon as temporarily_retired', () => {
    expect(parseWithHeader(TEMPORARILY_RETIRED_ICON)?.status).toBe(
      'temporarily_retired',
    );
  });

  it('reads dead or retired over the temporarily-retired icon, whatever their order', () => {
    expect(parseWithHeader(TEMPORARILY_RETIRED_ICON + DEAD_ICON)?.status).toBe(
      'dead',
    );
    expect(parseWithHeader(DEAD_ICON + TEMPORARILY_RETIRED_ICON)?.status).toBe(
      'dead',
    );
    expect(
      parseWithHeader(TEMPORARILY_RETIRED_ICON + RETIRED_ICON)?.status,
    ).toBe('retired');
    expect(
      parseWithHeader(RETIRED_ICON + TEMPORARILY_RETIRED_ICON)?.status,
    ).toBe('retired');
  });

  it('returns undefined when the page has no player header block', () => {
    const page = playerPage(
      '<h1>Griff Oberwald</h1>' + LINKS + CHARACTERISTICS,
    );

    expect(parser.extractPlayer(page)).toBeUndefined();
  });
});
