import type { PlayerKillEntry } from '@blood-bowl-tracker/game-data-queries';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  MAX_DESCRIPTION_LENGTH,
  OVERFLOW_NOTE_BUDGET,
} from '../../description-limits';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import {
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
} from '../button-custom-ids';
import { PlayerRowButtonService } from '../player-row-button.service';
import { PlayerKillerInfoFormatterService } from './player-killer-info-formatter.service';
import { PlayerKillsSectionService } from './player-kills-section.service';

const gougedEye = {
  teamId: 12,
  teamName: 'Gouged Eye',
  raceId: 5,
  raceName: 'Orc',
  coachId: 22,
  coachName: 'Grimly',
};
const championsOfDeath = {
  teamId: 13,
  teamName: 'Champions of Death',
  raceId: 6,
  raceName: 'Undead',
  coachId: 23,
  coachName: 'Mortis',
};
const chaosAllStars = {
  teamId: 14,
  teamName: 'Chaos All-Stars',
  raceId: 7,
  raceName: 'Chaos',
  coachId: 24,
  coachName: 'Nurgle',
};

const namedVictim: PlayerKillEntry = {
  kind: 'player',
  playerId: 88,
  playerName: 'Griff Oberwald',
  positionId: 60,
  positionName: 'Blitzer',
  isStarPlayer: false,
  ...gougedEye,
  viaFoul: false,
};

describe('PlayerKillsSectionService', () => {
  let service: PlayerKillsSectionService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      // The whole chain is a pure chain (no I/O, no external state), so every
      // link is passed real, as CLAUDE.md's pure-chain carve-out describes.
      providers: [
        PlayerKillsSectionService,
        PlayerKillerInfoFormatterService,
        PlayerRowButtonService,
        NumberFormatterService,
      ],
    }).compile();
    service = moduleRef.get(PlayerKillsSectionService);
  });

  /** The section for the given kills, with a roomy budget. */
  function build(kills: PlayerKillEntry[], killsTotal = kills.length) {
    return service.build({ kills, killsTotal, otherLines: ['Team: Reavers'] });
  }

  it('renders nothing at all when the player has killed nobody', () => {
    expect(build([])).toEqual({ lines: [], entries: [] });
  });

  it('renders a heading and one row per kill', () => {
    expect(build([namedVictim]).lines).toEqual([
      '',
      'Kills:',
      'Griff Oberwald (Blitzer, Gouged Eye, Orc, Grimly)',
    ]);
  });

  it('names the team when the victim is unidentified', () => {
    const kill: PlayerKillEntry = {
      kind: 'team',
      ...gougedEye,
      viaFoul: false,
    };

    expect(build([kill]).lines[2]).toBe(
      'An unidentified player from Gouged Eye (Orc, Grimly)',
    );
  });

  it('joins two candidate teams with "or"', () => {
    const kill: PlayerKillEntry = {
      kind: 'ambiguousTeams',
      teams: [gougedEye, championsOfDeath],
      viaFoul: false,
    };

    expect(build([kill]).lines[2]).toBe(
      'An unidentified player from Gouged Eye (Orc, Grimly) or Champions of Death (Undead, Mortis)',
    );
  });

  it('uses an Oxford comma for three or more candidate teams', () => {
    const kill: PlayerKillEntry = {
      kind: 'ambiguousTeams',
      teams: [gougedEye, championsOfDeath, chaosAllStars],
      viaFoul: false,
    };

    expect(build([kill]).lines[2]).toBe(
      'An unidentified player from Gouged Eye (Orc, Grimly), Champions of Death (Undead, Mortis), or Chaos All-Stars (Chaos, Nurgle)',
    );
  });

  it('falls back to mysterious circumstances when nothing is known', () => {
    const kill: PlayerKillEntry = { kind: 'unknown', viaFoul: false };

    expect(build([kill]).lines[2]).toBe(
      'An opponent, in mysterious circumstances',
    );
  });

  it('notes a kill inflicted by a foul', () => {
    expect(build([{ ...namedVictim, viaFoul: true }]).lines[2]).toBe(
      'Griff Oberwald (Blitzer, Gouged Eye, Orc, Grimly) (via a foul)',
    );
  });

  it('describes a death prevented by an apothecary', () => {
    const kill: PlayerKillEntry = {
      kind: 'prevented',
      ...gougedEye,
      avoidedBy: 'apothecary',
      viaFoul: false,
    };

    expect(build([kill]).lines[2]).toBe(
      'An unidentified player from Gouged Eye (Orc, Grimly), saved by an apothecary',
    );
  });

  it('describes a death prevented by regeneration', () => {
    const kill: PlayerKillEntry = {
      kind: 'prevented',
      ...gougedEye,
      avoidedBy: 'regeneration',
      viaFoul: false,
    };

    expect(build([kill]).lines[2]).toBe(
      'An unidentified player from Gouged Eye (Orc, Grimly), saved by regeneration',
    );
  });

  it('notes a foul-caused prevented death', () => {
    const kill: PlayerKillEntry = {
      kind: 'prevented',
      ...gougedEye,
      avoidedBy: 'apothecary',
      viaFoul: true,
    };

    expect(build([kill]).lines[2]).toBe(
      'An unidentified player from Gouged Eye (Orc, Grimly), saved by an apothecary (via a foul)',
    );
  });

  it('offers a player button for an identified victim', () => {
    expect(build([namedVictim]).entries).toEqual([
      {
        customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '88',
        label: 'Griff Oberwald',
      },
    ]);
  });

  it('offers the star player deepdive for a star victim', () => {
    const starVictim: PlayerKillEntry = {
      kind: 'player',
      playerId: 99,
      playerName: 'Morg N Thorg',
      positionId: 61,
      positionName: 'Morg N Thorg',
      isStarPlayer: true,
      ...gougedEye,
      viaFoul: false,
    };

    expect(build([starVictim]).entries).toEqual([
      {
        customIdPrefix: STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '61',
        label: 'Morg N Thorg',
      },
    ]);
  });

  it('never offers a player button when the victim is only a team', () => {
    const { entries } = build([{ kind: 'team', ...gougedEye, viaFoul: false }]);

    expect(
      entries.filter(
        (entry) =>
          entry.customIdPrefix === PLAYER_BUTTON_CUSTOM_ID_PREFIX ||
          entry.customIdPrefix === STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
      ),
    ).toEqual([]);
  });

  it('offers a team button when only the victim side is known', () => {
    const kill: PlayerKillEntry = {
      kind: 'team',
      ...gougedEye,
      viaFoul: false,
    };

    expect(build([kill]).entries).toEqual([
      {
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '12',
        label: 'Gouged Eye',
      },
    ]);
  });

  it('offers one team button per candidate when the victim side is ambiguous', () => {
    const kill: PlayerKillEntry = {
      kind: 'ambiguousTeams',
      teams: [gougedEye, championsOfDeath],
      viaFoul: false,
    };

    expect(build([kill]).entries).toHaveLength(2);
  });

  it('offers no button at all for a fully unknown victim', () => {
    expect(build([{ kind: 'unknown', viaFoul: false }]).entries).toEqual([]);
  });

  it('offers a team button for a prevented death', () => {
    const kill: PlayerKillEntry = {
      kind: 'prevented',
      ...gougedEye,
      avoidedBy: 'apothecary',
      viaFoul: false,
    };

    expect(build([kill]).entries).toEqual([
      {
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '12',
        label: 'Gouged Eye',
      },
    ]);
  });

  it('adds an exact overflow note for kills beyond the fetched rows', () => {
    const section = build([namedVictim], 34);

    expect(section.lines[section.lines.length - 1]).toBe(
      '…and 33 more not shown.',
    );
  });

  it('groups a kills remainder of a thousand or more', () => {
    const section = build([namedVictim], 1235);

    expect(section.lines[section.lines.length - 1]).toBe(
      '…and 1,234 more not shown.',
    );
  });

  it('trims rows that do not fit the remaining description budget, and counts them in the note', () => {
    // A near-full description leaves room for no kill rows at all; the section
    // must still say how many kills there were rather than reading as none.
    const section = service.build({
      kills: [namedVictim, namedVictim],
      killsTotal: 2,
      otherLines: ['x'.repeat(4050)],
    });

    expect(section.lines).toEqual(['', 'Kills:', '…and 2 more not shown.']);
    expect(section.entries).toEqual([]);
  });

  it('offers buttons only for the rows that survived trimming', () => {
    const section = service.build({
      kills: [namedVictim, namedVictim],
      killsTotal: 2,
      otherLines: ['x'.repeat(3958)],
    });

    expect(section.entries).toHaveLength(1);
    expect(section.lines[section.lines.length - 1]).toBe(
      '…and 1 more not shown.',
    );
  });

  describe('the exact budget boundary', () => {
    // The kills section keeps a row only when the other lines, the heading,
    // the row and its joining newline, and the overflow reserve all still fit.
    // The other lines are several lines joined by newlines, so their length
    // counts those separators.
    const HEADING_LENGTH = '\nKills:'.length;
    const NEWLINE_BEFORE_FIRST_ROW = 1;

    function shownRows(otherLength: number): number {
      const filler = otherLength - 2 * '\n'.length;
      return service.build({
        kills: [namedVictim],
        killsTotal: 1,
        otherLines: ['x'.repeat(filler - 2), 'y', 'z'],
      }).entries.length;
    }

    it('keeps a row that exactly fills the budget and drops one that is a character over', () => {
      const rowLength = defined(build([namedVictim]).lines[2]).length;
      const largestOtherLength =
        MAX_DESCRIPTION_LENGTH -
        HEADING_LENGTH -
        NEWLINE_BEFORE_FIRST_ROW -
        OVERFLOW_NOTE_BUDGET -
        (rowLength + 1);

      expect(shownRows(largestOtherLength)).toBe(1);
      expect(shownRows(largestOtherLength + 1)).toBe(0);
    });
  });
});
