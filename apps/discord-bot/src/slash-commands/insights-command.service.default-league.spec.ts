import { defined } from '@blood-bowl-tracker/test-support';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { INSIGHTS_CATEGORY_UNSUPPORTED_FOR_LEAGUE_MESSAGE } from '../error-messages';
import type { MakeServiceResult } from './insights-command.service.test-helpers';
import {
  asLeaf,
  chatInput,
  makeService,
  stubLeafCategory,
  toplistReply,
} from './insights-command.service.test-helpers';

const DEFAULT = { id: 7, name: 'tLoEG' };

describe('InsightsCommandService — the default league', () => {
  let harness: MakeServiceResult;

  beforeEach(async () => {
    harness = await makeService();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('resolveScopeOptions', () => {
    it('applies the default league when no scope option is given', async () => {
      const { service, defaultLeague } = harness;
      defaultLeague.resolve.mockResolvedValue(DEFAULT);
      await expect(
        service.resolveScopeOptions(chatInput(null)),
      ).resolves.toEqual({
        kind: 'ok',
        resolved: { league: DEFAULT, leagueIsDefault: true },
      });
    });

    it('resolves to no scope when nothing is given and no default resolves', async () => {
      const { service, defaultLeague } = harness;
      await expect(
        service.resolveScopeOptions(chatInput(null)),
      ).resolves.toEqual({ kind: 'ok', resolved: {} });
      expect(defaultLeague.resolve).toHaveBeenCalledTimes(1);
    });

    it('does not apply the default when All leagues is chosen', async () => {
      const { service, defaultLeague } = harness;
      defaultLeague.resolve.mockResolvedValue(DEFAULT);
      await expect(
        service.resolveScopeOptions(chatInput(null, { league: 'all' })),
      ).resolves.toEqual({ kind: 'ok', resolved: { allLeagues: true } });
      expect(defaultLeague.resolve).not.toHaveBeenCalled();
    });

    it('does not apply the default when an explicit scope is given', async () => {
      const { service, defaultLeague, eras } = harness;
      defaultLeague.resolve.mockResolvedValue(DEFAULT);
      eras.findById.mockResolvedValue({
        id: 12,
        name: 'BB2020',
        startDate: '2020-01-01',
        endDate: null,
      });
      const result = await service.resolveScopeOptions(
        chatInput(null, { era: '12' }),
      );
      expect(result).toMatchObject({
        kind: 'ok',
        resolved: { era: { id: 12 } },
      });
      expect(result).not.toMatchObject({ resolved: { league: DEFAULT } });
      expect(defaultLeague.resolve).not.toHaveBeenCalled();
    });
  });

  describe('resolveScopeById', () => {
    it('applies the default league to a button that carries no scope', async () => {
      const { service, defaultLeague } = harness;
      defaultLeague.resolve.mockResolvedValue(DEFAULT);
      await expect(service.resolveScopeById(undefined)).resolves.toEqual({
        kind: 'ok',
        resolved: { league: DEFAULT, leagueIsDefault: true },
      });
    });

    it('keeps an explicit all-leagues button unscoped even with a default', async () => {
      const { service, defaultLeague } = harness;
      defaultLeague.resolve.mockResolvedValue(DEFAULT);
      await expect(service.resolveScopeById({ kind: 'all' })).resolves.toEqual({
        kind: 'ok',
        resolved: { allLeagues: true },
      });
      expect(defaultLeague.resolve).not.toHaveBeenCalled();
    });
  });

  describe('execute', () => {
    it('scopes an unscoped category to the default league and names it in the title', async () => {
      const { service, defaultLeague, factTreeDeps, factTreeNavigation, tree } =
        harness;
      defaultLeague.resolve.mockResolvedValue(DEFAULT);
      stubLeafCategory(
        factTreeNavigation,
        asLeaf(tree.coach?.toplist?.matches?.played),
      );
      const result = await service.execute(
        chatInput('coach.toplist.matches.played'),
      );
      expect(
        factTreeDeps.coachToplist.resolveMatchesPlayed,
      ).toHaveBeenCalledWith({
        leagueId: 7,
        eraId: undefined,
        competitionId: undefined,
        category: undefined,
        allLeagues: undefined,
      });
      expect(result).toEqual(
        toplistReply(
          tree.coach?.toplist?.matches?.played,
          'in tLoEG',
          '1. Roze Madder — 9',
        ),
      );
    });

    it('falls back to all leagues, not a refusal, for a category that cannot take a league', async () => {
      const { service, defaultLeague, factTreeDeps, factTreeNavigation, tree } =
        harness;
      defaultLeague.resolve.mockResolvedValue(DEFAULT);
      const leaf = asLeaf(tree.coach?.toplist?.eras?.active); // supportsLeague: false
      const resolveSpy = vi.spyOn(leaf, 'resolve');
      stubLeafCategory(factTreeNavigation, leaf);
      factTreeDeps.coachToplist.resolveErasActive.mockResolvedValue({
        embeds: [{ description: 'x' }],
      });
      const result = await service.execute(
        chatInput('coach.toplist.eras.active'),
      );
      expect(result).not.toBe(INSIGHTS_CATEGORY_UNSUPPORTED_FOR_LEAGUE_MESSAGE);
      expect(resolveSpy).toHaveBeenCalledWith({ allLeagues: true });
      expect(defined(resolveSpy.mock.calls[0]?.[0])).not.toHaveProperty(
        'leagueId',
      );
    });

    it('still refuses an explicitly chosen league on a category that cannot take one', async () => {
      const { service, defaultLeague, factTreeNavigation, leagues, tree } =
        harness;
      defaultLeague.resolve.mockResolvedValue(DEFAULT);
      leagues.findById.mockResolvedValue(DEFAULT);
      stubLeafCategory(
        factTreeNavigation,
        asLeaf(tree.coach?.toplist?.eras?.active),
      );
      const result = await service.execute(
        chatInput('coach.toplist.eras.active', { league: '7' }),
      );
      expect(result).toBe(INSIGHTS_CATEGORY_UNSUPPORTED_FOR_LEAGUE_MESSAGE);
    });

    it('restricts a random fact to league-capable leaves under the default league', async () => {
      const { service, defaultLeague, factTreeDeps, factTreeNavigation, tree } =
        harness;
      defaultLeague.resolve.mockResolvedValue(DEFAULT);
      factTreeNavigation.collectLeaves.mockReturnValue([
        asLeaf(tree.coach?.toplist?.eras?.active), // supportsLeague: false
        asLeaf(tree.coach?.toplist?.matches?.played), // supportsLeague: true
      ]);
      vi.spyOn(Math, 'random').mockReturnValue(0);
      await service.execute(chatInput(null));
      expect(
        factTreeDeps.coachToplist.resolveErasActive,
      ).not.toHaveBeenCalled();
      expect(
        factTreeDeps.coachToplist.resolveMatchesPlayed,
      ).toHaveBeenCalledWith(expect.objectContaining({ leagueId: 7 }));
    });
  });

  describe('resolveCategory', () => {
    it('titles the fallback reply across all leagues when the leaf is scope-aware', async () => {
      const { service, factTreeNavigation, tree } = harness;
      // A league-incapable leaf that is otherwise scope-aware, built from a
      // real leaf so only the capability flags differ.
      const realLeaf = asLeaf(tree.coach?.toplist?.matches?.played);
      const leaf = { ...realLeaf, supportsLeague: false };
      stubLeafCategory(factTreeNavigation, leaf);
      const result = await service.resolveCategory(
        'coach.toplist.matches.played',
        { league: DEFAULT, leagueIsDefault: true },
      );
      expect(result).toEqual(
        toplistReply(
          tree.coach?.toplist?.matches?.played,
          'across all leagues',
          '1. Roze Madder — 9',
        ),
      );
    });
  });
});
