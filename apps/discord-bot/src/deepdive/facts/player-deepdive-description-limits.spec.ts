import type {
  PlayerHonor,
  PlayerKillEntry,
} from '@blood-bowl-tracker/game-data-queries';
import { defined } from '@blood-bowl-tracker/test-support';
import { describe, expect, it } from 'vitest';

import {
  MAX_DESCRIPTION_LENGTH,
  OVERFLOW_NOTE_BUDGET,
} from '../../description-limits';
import {
  entityComponentsMock,
  stubEntityEmoji,
} from '../../entity-components-mock.test-helpers';
import { PLAYER_BUTTON_CUSTOM_ID_PREFIX } from '../button-custom-ids';
import {
  gougedEye,
  griff,
  makeDeepdiveCounts,
  makePlayerDeath,
  makePlayers,
  makePositionRulesSets,
  makeService,
  makeTrophyAwards,
} from './player-deepdive.test-helpers';

/**
 * `PlayerDeepdiveService`'s length budgets: how much room the Trophies and
 * Kills sections get, and the last-resort truncation of the whole
 * description. The room is probed at its exact edge by padding one counter
 * label, whose length shifts every other line's budget one for one.
 */

const honor: PlayerHonor = {
  trophyId: 1,
  trophyName: 'MVP',
  competitionId: 1,
  competitionName: 'Major Season 24',
  competitionStartDate: '2024-01-15',
};

const VICTIM_NAME = 'Griff Oberwald';
const victim: PlayerKillEntry = {
  kind: 'player',
  playerId: 88,
  playerName: VICTIM_NAME,
  positionId: 60,
  positionName: 'Blitzer',
  isStarPlayer: false,
  ...gougedEye,
  viaFoul: false,
};

interface RenderOptions {
  /** Length of the one counter label, padding the lines the sections follow. */
  labelLength: number;
  honors?: PlayerHonor[];
  kills?: PlayerKillEntry[];
}

/** The embed description for a player with one padded counter line. */
async function render({
  labelLength,
  honors = [],
  kills = [],
}: RenderOptions): Promise<string> {
  const { service } = await makeService({
    players: makePlayers({ player: griff }),
    deepdiveCounts: makeDeepdiveCounts({
      simple: [{ label: 'Z'.repeat(labelLength), count: 1 }],
    }),
    trophyAwards: makeTrophyAwards(honors),
    playerDeath: makePlayerDeath(undefined, kills),
  });
  const result = (await service.resolve(1)) as {
    embeds: { description: string }[];
  };
  return defined(result.embeds[0]).description;
}

const NEWLINE_BEFORE_FIRST_ROW = 1;

/**
 * The counter label length at which the other lines of the description (what
 * a section's budget is measured against) are exactly `otherLength` long.
 */
function lengthOfRowStartingWith(description: string, start: string): number {
  const row = description.split('\n').find((line) => line.startsWith(start));
  if (row === undefined) {
    throw new Error(`expected a row starting with "${start}"`);
  }
  return row.length;
}

async function labelLengthForOtherLines(otherLength: number): Promise<number> {
  const baseline = await render({ labelLength: 1 });
  return 1 + otherLength - baseline.length;
}

describe('PlayerDeepdiveService description limits', () => {
  it('titles the embed with the player emoji and name', async () => {
    const { service } = await makeService({
      players: makePlayers({ player: griff }),
    });

    const result = (await service.resolve(1)) as {
      embeds: { title: string }[];
    };

    expect(result.embeds[0]?.title).toBe(
      `${stubEntityEmoji(PLAYER_BUTTON_CUSTOM_ID_PREFIX)} Griff Oberwald`,
    );
  });

  it('puts a blank line between the header and the condition lines', async () => {
    const { service } = await makeService({
      players: makePlayers({ player: { ...griff, missNextGame: true } }),
      positionRulesSets: makePositionRulesSets({
        rulesSetId: 2,
        moveFormat: 'bare',
        strengthFormat: 'bare',
        agilityFormat: 'plus',
        passingFormat: 'plus_zero_legal',
        armourFormat: 'plus',
        baseline: undefined,
      }),
    });

    const result = (await service.resolve(1)) as {
      embeds: { description: string }[];
    };
    const lines = defined(result.embeds[0]).description.split('\n');

    expect(lines[4]).toBe('Status: Unknown');
    expect(lines[5]).toBe('');
    expect(defined(lines[6])).not.toBe('');
  });

  it('appends the entity components overflow note after everything else', async () => {
    const entityComponents = entityComponentsMock();
    entityComponents.buildEntityComponents.mockResolvedValue({
      components: [],
      overflowNote: '…and 3 more without a link.',
    });
    const { service } = await makeService({
      players: makePlayers({ player: griff }),
      entityComponents,
    });

    const result = (await service.resolve(1)) as {
      embeds: { description: string }[];
    };

    expect(result.embeds[0]?.description.split('\n').pop()).toBe(
      '…and 3 more without a link.',
    );
  });

  it('keeps a description of exactly the embed cap and truncates one a character longer', async () => {
    const exactFit = await labelLengthForOtherLines(MAX_DESCRIPTION_LENGTH);

    const atCap = await render({ labelLength: exactFit });
    const overCap = await render({ labelLength: exactFit + 1 });

    expect(atCap).toHaveLength(MAX_DESCRIPTION_LENGTH);
    expect(atCap.endsWith('…')).toBe(false);
    expect(overCap).toHaveLength(MAX_DESCRIPTION_LENGTH);
    expect(overCap.endsWith('…')).toBe(true);
  });

  it('keeps a trophy row that exactly fills its budget and drops one a character over', async () => {
    const withRoom = await render({ labelLength: 1, honors: [honor] });
    const rowLength = lengthOfRowStartingWith(withRoom, honor.competitionName);
    // Reserved ahead of the row: the "\nTrophies:" heading, the newline
    // before the row, and the overflow note budget.
    const reserved =
      '\nTrophies:'.length + NEWLINE_BEFORE_FIRST_ROW + OVERFLOW_NOTE_BUDGET;
    const exactFit = await labelLengthForOtherLines(
      MAX_DESCRIPTION_LENGTH - reserved - (rowLength + 1),
    );

    const atBudget = await render({ labelLength: exactFit, honors: [honor] });
    const overBudget = await render({
      labelLength: exactFit + 1,
      honors: [honor],
    });

    expect(atBudget).toContain(honor.competitionName);
    expect(overBudget).toContain('Trophies:');
    expect(overBudget).not.toContain(honor.competitionName);
    expect(overBudget).toContain('…and 1 more not shown.');
  });

  it('keeps a kill row that exactly fills its budget and drops one a character over', async () => {
    const withRoom = await render({ labelLength: 1, kills: [victim] });
    const rowLength = lengthOfRowStartingWith(withRoom, VICTIM_NAME);
    const reserved =
      '\nKills:'.length + NEWLINE_BEFORE_FIRST_ROW + OVERFLOW_NOTE_BUDGET;
    const exactFit = await labelLengthForOtherLines(
      MAX_DESCRIPTION_LENGTH - reserved - (rowLength + 1),
    );

    const atBudget = await render({ labelLength: exactFit, kills: [victim] });
    const overBudget = await render({
      labelLength: exactFit + 1,
      kills: [victim],
    });

    expect(atBudget).toContain(VICTIM_NAME);
    expect(overBudget).toContain('Kills:');
    expect(overBudget).not.toContain(VICTIM_NAME);
    expect(overBudget).toContain('…and 1 more not shown.');
  });
});
