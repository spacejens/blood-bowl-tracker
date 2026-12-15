import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  INSIGHTS_CATEGORY_UNSUPPORTED_FOR_ERA_MESSAGE,
  INSIGHTS_UNMATCHED_CATEGORY_MESSAGE,
} from '../error-messages';
import type { MakeServiceResult } from './insights-command.service.test-helpers';
import {
  asLeaf,
  asNode,
  chatInput,
  makeService,
  stubLeafCategory,
} from './insights-command.service.test-helpers';

describe('InsightsCommandService — fact-path resolution', () => {
  let harness: MakeServiceResult;

  beforeEach(async () => {
    harness = await makeService();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolves an exact leaf path to that fact, suffixed with "All leagues" when no era is given', async () => {
    const { service, factTreeDeps, factTreeNavigation, tree, factTree } =
      harness;
    const leaf = asLeaf(tree.coach.toplist.matches.played);
    stubLeafCategory(factTreeNavigation, leaf);
    const result = await service.execute(
      chatInput('coach.toplist.matches.played'),
    );
    expect(factTreeNavigation.resolvePath).toHaveBeenCalledWith(
      factTree,
      'coach.toplist.matches.played',
    );
    expect(factTreeNavigation.collectLeaves).toHaveBeenCalledWith(leaf);
    expect(factTreeDeps.coachToplist.resolveMatchesPlayed).toHaveBeenCalledWith(
      { leagueId: undefined, eraId: undefined, competitionId: undefined },
    );
    expect(result).toEqual({
      embeds: [
        {
          title: 'Coaches by matches played — All leagues',
          description: '1. Roze Madder — 9',
        },
      ],
      components: [],
    });
  });

  it('suffixes eras.list with the league scope when no league is explicitly given', async () => {
    const { service, factTreeDeps, factTreeNavigation, tree } = harness;
    stubLeafCategory(factTreeNavigation, asLeaf(tree.eras.list));
    const result = await service.execute(chatInput('eras.list'));
    expect(factTreeDeps.erasList.resolve).toHaveBeenCalledWith({
      leagueId: undefined,
      eraId: undefined,
      competitionId: undefined,
    });
    expect(result).toEqual({
      embeds: [
        {
          title: 'Eras — All leagues',
          description: expect.any(String) as unknown,
        },
      ],
    });
  });

  it('returns the apothecary fallback for an unknown path', async () => {
    const { service, factTreeNavigation } = harness;
    factTreeNavigation.resolvePath.mockReturnValue(undefined);
    const result = await service.execute(chatInput('coach.nope'));
    expect(result).toBe(INSIGHTS_UNMATCHED_CATEGORY_MESSAGE);
    expect(factTreeNavigation.collectLeaves).not.toHaveBeenCalled();
  });

  it('resolves player.toplist.mvps with no era, suffixed with "All leagues"', async () => {
    const { service, factTreeDeps, factTreeNavigation, tree } = harness;
    stubLeafCategory(factTreeNavigation, asLeaf(tree.player.toplist.mvps));
    const result = await service.execute(chatInput('player.toplist.mvps'));
    expect(factTreeDeps.playerToplist.resolveMvps).toHaveBeenCalledWith({
      leagueId: undefined,
      eraId: undefined,
      competitionId: undefined,
    });
    expect(result).toEqual({
      embeds: [
        {
          title: 'Players by MVP awards — All leagues',
          description: '1. Griff Oberwald — 7',
        },
      ],
      components: [],
    });
  });

  it('passes a string reply through unchanged (e.g. a timeout fallback message from the resolved fact)', async () => {
    const { service, factTreeDeps, eras, factTreeNavigation, tree } = harness;
    stubLeafCategory(
      factTreeNavigation,
      asLeaf(tree.coach.toplist.matches.played),
    );
    eras.findById.mockResolvedValue({
      id: 20,
      name: 'BB2020',
      startDate: '2020-01-01',
      endDate: null,
    });
    const TIMEOUT_STAND_IN = 'The commentators fell asleep mid-sentence.';
    factTreeDeps.coachToplist.resolveMatchesPlayed.mockResolvedValue(
      TIMEOUT_STAND_IN,
    );

    const result = await service.execute(
      chatInput('coach.toplist.matches.played', { era: '20' }),
    );

    // A string reply (as a real fact service returns on its own timeout
    // fallback) is passed through verbatim, never wrapped/suffixed.
    expect(result).toBe(TIMEOUT_STAND_IN);
  });

  it('passes a reply with an empty embeds array through unchanged', () => {
    const { service } = harness;
    const reply = { embeds: [] };

    const result = (
      service as unknown as {
        applyTitleSuffix: (reply: unknown, suffix: string) => unknown;
      }
    ).applyTitleSuffix(reply, 'BB2020');

    expect(result).toBe(reply);
  });

  it('leaves the title of a fact that supports no scope without a scope suffix', async () => {
    const { service, factTreeNavigation, tree } = harness;
    stubLeafCategory(factTreeNavigation, asLeaf(tree.starPlayers.list));
    const result = await service.execute(chatInput('starPlayers.list'));
    expect(result).toEqual({
      embeds: [{ title: 'Star players', description: 'sample star players' }],
      components: [],
    });
  });

  it('suffixes only the first embed, and only when it has a title', () => {
    const { service } = harness;
    const applyTitleSuffix = (reply: unknown): unknown =>
      (
        service as unknown as {
          applyTitleSuffix: (reply: unknown, suffix: string) => unknown;
        }
      ).applyTitleSuffix(reply, 'BB2020');

    expect(
      applyTitleSuffix({
        embeds: [
          { title: 'First', description: 'a' },
          { title: 'Second', description: 'b' },
        ],
      }),
    ).toEqual({
      embeds: [
        { title: 'First — BB2020', description: 'a' },
        { title: 'Second', description: 'b' },
      ],
    });
    expect(
      applyTitleSuffix({ embeds: [{ description: 'a' }, { title: 'Second' }] }),
    ).toEqual({ embeds: [{ description: 'a' }, { title: 'Second' }] });
  });

  it('resolves player.toplist.completions with no era, suffixed with "All leagues"', async () => {
    const { service, factTreeDeps, factTreeNavigation, tree } = harness;
    stubLeafCategory(
      factTreeNavigation,
      asLeaf(tree.player.toplist.completions),
    );
    const result = await service.execute(
      chatInput('player.toplist.completions'),
    );
    expect(factTreeDeps.playerToplist.resolveCompletions).toHaveBeenCalledWith({
      leagueId: undefined,
      eraId: undefined,
      competitionId: undefined,
    });
    expect(result).toEqual({
      embeds: [
        {
          title: 'Players by completions — All leagues',
          description: '1. Griff Oberwald — 6',
        },
      ],
      components: [],
    });
  });

  it('resolves team.toplist.deflections with no era, suffixed with "All leagues"', async () => {
    const { service, factTreeDeps, factTreeNavigation, tree } = harness;
    stubLeafCategory(factTreeNavigation, asLeaf(tree.team.toplist.deflections));
    const result = await service.execute(chatInput('team.toplist.deflections'));
    expect(factTreeDeps.teamToplist.resolveDeflections).toHaveBeenCalledWith({
      leagueId: undefined,
      eraId: undefined,
      competitionId: undefined,
    });
    expect(result).toEqual({
      embeds: [
        {
          title: 'Teams by deflections — All leagues',
          description: '1. 40 grinders — 4',
        },
      ],
      components: [],
    });
  });

  it('resolves player.toplist.sent_off with no era, suffixed with "All leagues"', async () => {
    const { service, factTreeDeps, factTreeNavigation, tree } = harness;
    stubLeafCategory(factTreeNavigation, asLeaf(tree.player.toplist.sent_off));
    const result = await service.execute(chatInput('player.toplist.sent_off'));
    expect(factTreeDeps.playerToplist.resolveTimesSentOff).toHaveBeenCalledWith(
      { leagueId: undefined, eraId: undefined, competitionId: undefined },
    );
    expect(result).toEqual({
      embeds: [
        {
          title: 'Players by times sent off — All leagues',
          description: '1. Morg n Thorg — 5',
        },
      ],
      components: [],
    });
  });

  it('resolves team.toplist.deaths.suffered with no era, suffixed with "All leagues"', async () => {
    const { service, factTreeDeps, factTreeNavigation, tree } = harness;
    stubLeafCategory(
      factTreeNavigation,
      asLeaf(tree.team.toplist.deaths.suffered),
    );
    const result = await service.execute(
      chatInput('team.toplist.deaths.suffered'),
    );
    expect(factTreeDeps.teamToplist.resolveDeathsSuffered).toHaveBeenCalledWith(
      { leagueId: undefined, eraId: undefined, competitionId: undefined },
    );
    expect(result).toEqual({
      embeds: [
        {
          title: 'Teams by deaths suffered — All leagues',
          description: '1. 40 grinders — 2',
        },
      ],
      components: [],
    });
  });

  it('resolveCategory resolves a path without an interaction', async () => {
    const { service, factTreeDeps, factTreeNavigation, tree } = harness;
    stubLeafCategory(factTreeNavigation, asLeaf(tree.stats));
    const result = await service.resolveCategory('stats', {});
    expect(factTreeDeps.statsSummary.resolve).toHaveBeenCalledWith({
      leagueId: undefined,
      eraId: undefined,
      competitionId: undefined,
      category: undefined,
    });
    expect(result).toMatchObject({
      embeds: [{ title: expect.stringContaining('All leagues') as unknown }],
    });
  });

  it('resolveCategory returns the apothecary fallback for an unknown path', async () => {
    const { service, factTreeNavigation } = harness;
    factTreeNavigation.resolvePath.mockReturnValue(undefined);
    expect(await service.resolveCategory('nope.nope', {})).toBe(
      INSIGHTS_UNMATCHED_CATEGORY_MESSAGE,
    );
  });

  it('resolveCategory reports a category that does not support an era scope', async () => {
    const { service, factTreeNavigation, tree } = harness;
    stubLeafCategory(factTreeNavigation, asLeaf(tree.eras.list));
    const result = await service.resolveCategory('eras.list', {
      era: {
        id: 20,
        name: 'BB2020',
        startDate: '2020-01-01',
        endDate: null,
      },
    });
    expect(result).toBe(INSIGHTS_CATEGORY_UNSUPPORTED_FOR_ERA_MESSAGE);
  });

  it('picks among the leaves of a branch path', async () => {
    const { service, factTreeDeps, factTreeNavigation, tree } = harness;
    factTreeNavigation.resolvePath.mockReturnValue(asNode(tree.coach));
    factTreeNavigation.collectLeaves.mockReturnValue([
      asLeaf(tree.coach.toplist.matches.won),
      asLeaf(tree.coach.toplist.matches.played),
    ]);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await service.execute(chatInput('coach'));
    expect(factTreeNavigation.collectLeaves).toHaveBeenCalledWith(
      asNode(tree.coach),
    );
    expect(factTreeDeps.coachToplist.resolveMatchesWon).toHaveBeenCalled();
  });
});
