import { beforeEach, describe, expect, it } from 'vitest';

import type { ResolvedScope } from './insights-command.service';
import type { MakeServiceResult } from './insights-command.service.test-helpers';
import {
  asLeaf,
  makeService,
  stubLeafCategory,
} from './insights-command.service.test-helpers';

const PATH = 'team.toplist.touchdowns.scored';
const DATED = {
  id: 20,
  name: 'BB2020',
  startDate: '2020-01-01',
  endDate: null,
};

describe('InsightsCommandService — toplist headings', () => {
  let harness: MakeServiceResult;

  beforeEach(async () => {
    harness = await makeService();
    harness.dateRangeFormatter.formatNamed.mockReturnValue(
      'BB2020 (2020-01-01 – present)',
    );
    stubLeafCategory(
      harness.factTreeNavigation,
      asLeaf(harness.tree.team?.toplist?.touchdowns?.scored),
    );
  });

  it.each<{ name: string; scope: ResolvedScope; phrase: string }>([
    {
      name: 'a league',
      scope: { league: { id: 9, name: 'GBBL' } },
      phrase: 'in GBBL',
    },
    { name: 'no scope', scope: {}, phrase: 'across all leagues' },
    {
      name: 'an explicit all leagues',
      scope: { allLeagues: true },
      phrase: 'across all leagues',
    },
    {
      name: 'an era',
      scope: { era: DATED },
      phrase: 'in BB2020 (2020-01-01 – present)',
    },
    {
      name: 'a competition',
      scope: { competition: DATED },
      phrase: 'in BB2020 (2020-01-01 – present)',
    },
    {
      name: 'a match category',
      scope: {
        matchCategory: { value: 'season_final', label: 'Season Final' },
      },
      phrase: 'in Season Final matches',
    },
  ])(
    'ends the headline with the phrase for $name',
    async ({ scope, phrase }) => {
      await expect(
        harness.service.resolveCategory(PATH, scope),
      ).resolves.toEqual({
        embeds: [
          {
            title: `Cheerleaders' union favourites ${phrase}`,
            description:
              'Teams ranked by touchdowns scored.\n\n1. 40 grinders — 15',
          },
        ],
        components: [],
      });
    },
  );

  it('keeps the heading and sentence above a no-data message', async () => {
    harness.factTreeDeps.teamToplist.resolveTouchdownsScored.mockResolvedValue({
      embeds: [{ description: 'Nothing yet.' }],
    });
    await expect(harness.service.resolveCategory(PATH, {})).resolves.toEqual({
      embeds: [
        {
          title: "Cheerleaders' union favourites across all leagues",
          description: 'Teams ranked by touchdowns scored.\n\nNothing yet.',
        },
      ],
    });
  });

  it('returns a timeout message as a plain string', async () => {
    harness.factTreeDeps.teamToplist.resolveTouchdownsScored.mockResolvedValue(
      'timed out',
    );
    await expect(harness.service.resolveCategory(PATH, {})).resolves.toBe(
      'timed out',
    );
  });

  it.each<{ name: string; scope: ResolvedScope }>([
    { name: 'no scope', scope: {} },
    {
      name: 'the default league',
      scope: { league: { id: 7, name: 'tLoEG' }, leagueIsDefault: true },
    },
  ])(
    'shows the bare headline of a toplist that takes no filter, under $name',
    async ({ scope }) => {
      stubLeafCategory(
        harness.factTreeNavigation,
        asLeaf(harness.tree.coach?.toplist?.eras?.active),
      );
      await expect(
        harness.service.resolveCategory('coach.toplist.eras.active', scope),
      ).resolves.toMatchObject({
        embeds: [{ title: 'Older than the rulebook' }],
      });
    },
  );

  it('puts the heading on a randomly picked toplist too', async () => {
    await expect(harness.service.resolveRandomFact({})).resolves.toMatchObject({
      embeds: [{ title: "Cheerleaders' union favourites across all leagues" }],
    });
  });
});
