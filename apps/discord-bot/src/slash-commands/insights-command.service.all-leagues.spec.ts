import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { INSIGHTS_SCOPE_CONFLICT_MESSAGE } from '../error-messages';
import {
  ALL_LEAGUES_CHOICE_VALUE,
  ALL_LEAGUES_LABEL,
} from './insights-command.service';
import type { MakeServiceResult } from './insights-command.service.test-helpers';
import {
  asLeaf,
  autocompleteInteraction,
  chatInput,
  makeService,
  stubLeafCategory,
} from './insights-command.service.test-helpers';

describe('InsightsCommandService — the All leagues choice', () => {
  let harness: MakeServiceResult;

  beforeEach(async () => {
    harness = await makeService();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reserves a non-numeric value, so it can never be a league id', () => {
    expect(ALL_LEAGUES_CHOICE_VALUE).toBe('all');
    expect(ALL_LEAGUES_LABEL).toBe('All leagues');
  });

  it.each(['', 'a', 'ALL L', 'all leagues'])(
    'lists All leagues first when %j is typed',
    async (typed) => {
      const { service, leagues } = harness;
      leagues.searchByNamePrefix.mockResolvedValue([{ id: 5, name: 'Alpha' }]);
      const choices = await service.autocomplete(
        autocompleteInteraction('league', typed),
      );
      expect(choices).toEqual([
        { name: 'All leagues', value: 'all' },
        { name: 'Alpha', value: '5' },
      ]);
      // One slot of Discord's 25 goes to All leagues.
      expect(leagues.searchByNamePrefix).toHaveBeenCalledWith(typed, 24);
    },
  );

  it('leaves All leagues out when the typed text does not match it', async () => {
    const { service, leagues } = harness;
    leagues.searchByNamePrefix.mockResolvedValue([{ id: 5, name: 'GBBL' }]);
    const choices = await service.autocomplete(
      autocompleteInteraction('league', 'GB'),
    );
    expect(choices).toEqual([{ name: 'GBBL', value: '5' }]);
    expect(leagues.searchByNamePrefix).toHaveBeenCalledWith('GB', 25);
  });

  it('resolves the All leagues choice to an explicit all-leagues scope without a lookup', async () => {
    const { service, leagues } = harness;
    await expect(
      service.resolveScopeOptions(chatInput(null, { league: 'all' })),
    ).resolves.toEqual({ kind: 'ok', resolved: { allLeagues: true } });
    expect(leagues.findById).not.toHaveBeenCalled();
  });

  it('counts All leagues as a league choice for the conflict rule', async () => {
    const { service } = harness;
    const result = await service.execute(
      chatInput('coach.toplist.matches.played', { league: 'all', era: '1' }),
    );
    expect(result).toBe(INSIGHTS_SCOPE_CONFLICT_MESSAGE);
  });

  it('runs the fact unfiltered, marks the scope, and titles it All leagues', async () => {
    const { service, factTreeDeps, factTreeNavigation, tree } = harness;
    stubLeafCategory(
      factTreeNavigation,
      asLeaf(tree.coach.toplist.matches.played),
    );
    const result = await service.execute(
      chatInput('coach.toplist.matches.played', { league: 'all' }),
    );
    expect(factTreeDeps.coachToplist.resolveMatchesPlayed).toHaveBeenCalledWith(
      {
        leagueId: undefined,
        eraId: undefined,
        competitionId: undefined,
        category: undefined,
        allLeagues: true,
      },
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

  it('carries the all-leagues marker into the fact scope', () => {
    const { service } = harness;
    expect(service.toFactScope({ allLeagues: true })).toEqual({
      allLeagues: true,
    });
  });

  it('titles a scope-aware reply with no scope All leagues', () => {
    const { service } = harness;
    expect(
      service.applyScopeSuffix({ embeds: [{ title: 'On this date' }] }, {}),
    ).toEqual({ embeds: [{ title: 'On this date — All leagues' }] });
  });
});
