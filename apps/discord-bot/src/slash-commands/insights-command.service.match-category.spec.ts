import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  INSIGHTS_CATEGORY_UNSUPPORTED_FOR_MATCH_CATEGORY_MESSAGE,
  INSIGHTS_SCOPE_CONFLICT_MESSAGE,
} from '../error-messages';
import type { MakeServiceResult } from './insights-command.service.test-helpers';
import {
  asLeaf,
  asNode,
  chatInput,
  makeService,
  stubLeafCategory,
  toplistReply,
} from './insights-command.service.test-helpers';

describe('InsightsCommandService — match category scoping', () => {
  let harness: MakeServiceResult;

  beforeEach(async () => {
    harness = await makeService();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects a request that supplies both a league and a match category', async () => {
    const { service, leagues } = harness;
    const result = await service.execute(
      chatInput('team.toplist.touchdowns.scored', {
        league: '9',
        matchCategory: 'season_final',
      }),
    );
    expect(result).toBe(INSIGHTS_SCOPE_CONFLICT_MESSAGE);
    expect(leagues.findById).not.toHaveBeenCalled();
  });

  it('rejects a request that supplies both an era and a match category', async () => {
    const { service, eras } = harness;
    const result = await service.execute(
      chatInput('team.toplist.touchdowns.scored', {
        era: '20',
        matchCategory: 'season_final',
      }),
    );
    expect(result).toBe(INSIGHTS_SCOPE_CONFLICT_MESSAGE);
    expect(eras.findById).not.toHaveBeenCalled();
  });

  it('rejects a request that supplies both a competition and a match category', async () => {
    const { service, competitions } = harness;
    const result = await service.execute(
      chatInput('team.toplist.touchdowns.scored', {
        competition: '30',
        matchCategory: 'season_final',
      }),
    );
    expect(result).toBe(INSIGHTS_SCOPE_CONFLICT_MESSAGE);
    expect(competitions.findById).not.toHaveBeenCalled();
  });

  it('rejects a request that supplies all four scope options', async () => {
    const { service } = harness;
    const result = await service.execute(
      chatInput('team.toplist.touchdowns.scored', {
        league: '9',
        era: '20',
        competition: '30',
        matchCategory: 'season_final',
      }),
    );
    expect(result).toBe(INSIGHTS_SCOPE_CONFLICT_MESSAGE);
  });

  it('scopes an in-scope category to the match category and names it in the title', async () => {
    const { service, factTreeDeps, factTreeNavigation, tree } = harness;
    stubLeafCategory(
      factTreeNavigation,
      asLeaf(tree.team?.toplist?.touchdowns?.scored),
    );
    const result = await service.execute(
      chatInput('team.toplist.touchdowns.scored', {
        matchCategory: 'season_final',
      }),
    );
    expect(
      factTreeDeps.teamToplist.resolveTouchdownsScored,
    ).toHaveBeenCalledWith({
      leagueId: undefined,
      eraId: undefined,
      competitionId: undefined,
      category: 'season_final',
    });
    expect(result).toEqual(
      toplistReply(
        tree.team?.toplist?.touchdowns?.scored,
        'in Label for season_final matches',
        '1. 40 grinders — 15',
      ),
    );
  });

  it('scopes a coach toplist that supports no competition but does support a match category', async () => {
    const { service, factTreeDeps, factTreeNavigation, tree } = harness;
    stubLeafCategory(
      factTreeNavigation,
      asLeaf(tree.coach?.toplist?.matches?.played),
    );
    await service.execute(
      chatInput('coach.toplist.matches.played', {
        matchCategory: 'cup_final',
      }),
    );
    expect(factTreeDeps.coachToplist.resolveMatchesPlayed).toHaveBeenCalledWith(
      {
        leagueId: undefined,
        eraId: undefined,
        competitionId: undefined,
        category: 'cup_final',
      },
    );
  });

  it('rejects a match category on a category that does not support it (coach.toplist.teams)', async () => {
    const { service, factTreeDeps, factTreeNavigation, tree } = harness;
    stubLeafCategory(factTreeNavigation, asLeaf(tree.coach?.toplist?.teams));
    const result = await service.execute(
      chatInput('coach.toplist.teams', { matchCategory: 'season_final' }),
    );
    expect(result).toBe(
      INSIGHTS_CATEGORY_UNSUPPORTED_FOR_MATCH_CATEGORY_MESSAGE,
    );
    expect(factTreeDeps.coachToplist.resolveTeams).not.toHaveBeenCalled();
  });

  it('rejects a match category on stats', async () => {
    const { service, factTreeDeps, factTreeNavigation, tree } = harness;
    stubLeafCategory(factTreeNavigation, asLeaf(tree.stats));
    const result = await service.execute(
      chatInput('stats', { matchCategory: 'season_final' }),
    );
    expect(result).toBe(
      INSIGHTS_CATEGORY_UNSUPPORTED_FOR_MATCH_CATEGORY_MESSAGE,
    );
    expect(factTreeDeps.statsSummary.resolve).not.toHaveBeenCalled();
  });

  it('picks only match-category-capable leaves from a branch path', async () => {
    const { service, factTreeDeps, factTreeNavigation, tree } = harness;
    factTreeNavigation.resolvePath.mockReturnValue(asNode(tree.coach?.toplist));
    factTreeNavigation.collectLeaves.mockReturnValue([
      asLeaf(tree.coach?.toplist?.teams),
      asLeaf(tree.coach?.toplist?.eras?.active),
      asLeaf(tree.coach?.toplist?.matches?.played),
    ]);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await service.execute(
      chatInput('coach.toplist', { matchCategory: 'season_final' }),
    );
    expect(factTreeDeps.coachToplist.resolveTeams).not.toHaveBeenCalled();
    expect(factTreeDeps.coachToplist.resolveErasActive).not.toHaveBeenCalled();
    expect(factTreeDeps.coachToplist.resolveMatchesPlayed).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'season_final' }),
    );
  });

  it('restricts a random fact to match-category-capable leaves', async () => {
    const { service, factTreeDeps, factTreeNavigation, tree } = harness;
    factTreeNavigation.collectLeaves.mockReturnValue([
      asLeaf(tree.eras?.list),
      asLeaf(tree.stats),
      asLeaf(tree.race?.toplist?.teams?.descending),
      asLeaf(tree.coach?.toplist?.matches?.played),
    ]);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await service.execute(chatInput(null, { matchCategory: 'cup_final' }));
    expect(factTreeDeps.erasList.resolve).not.toHaveBeenCalled();
    expect(factTreeDeps.statsSummary.resolve).not.toHaveBeenCalled();
    expect(
      factTreeDeps.raceToplist.resolveTeamsDescending,
    ).not.toHaveBeenCalled();
    expect(factTreeDeps.coachToplist.resolveMatchesPlayed).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'cup_final' }),
    );
  });

  it('treats an unrecognised match-category value as no match-category scope', async () => {
    const { service, factTreeDeps, factTreeNavigation, tree } = harness;
    stubLeafCategory(factTreeNavigation, asLeaf(tree.stats));
    const result = await service.execute(
      chatInput('stats', { matchCategory: 'not_a_category' }),
    );
    expect(factTreeDeps.statsSummary.resolve).toHaveBeenCalledWith({
      leagueId: undefined,
      eraId: undefined,
      competitionId: undefined,
      category: undefined,
    });
    expect(result).toEqual({
      embeds: [
        { title: 'Stats summary — All leagues', description: 'sample stats' },
      ],
      components: [],
    });
  });
});
