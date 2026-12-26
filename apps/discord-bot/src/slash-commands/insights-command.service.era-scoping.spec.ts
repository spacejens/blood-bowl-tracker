import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  INSIGHTS_CATEGORY_UNSUPPORTED_FOR_ERA_MESSAGE,
  INSIGHTS_ERA_NOT_FOUND_MESSAGE,
} from '../error-messages';
import type {
  FactTreeLookup,
  FactTreeMocks,
  MakeServiceResult,
} from './insights-command.service.test-helpers';
import {
  asLeaf,
  chatInput,
  makeService,
  stubLeafCategory,
  toplistReply,
} from './insights-command.service.test-helpers';

describe('InsightsCommandService — era scoping and rejection', () => {
  let harness: MakeServiceResult;

  beforeEach(async () => {
    harness = await makeService();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('scopes an era-supporting category to the resolved era and names it in the title', async () => {
    const { service, factTreeDeps, eras, factTreeNavigation, tree } = harness;
    stubLeafCategory(
      factTreeNavigation,
      asLeaf(tree.coach?.toplist?.matches?.played),
    );
    eras.findById.mockResolvedValue({
      id: 20,
      name: 'BB2020',
      startDate: '2020-01-01',
      endDate: null,
    });
    const result = await service.execute(
      chatInput('coach.toplist.matches.played', { era: '20' }),
    );
    expect(factTreeDeps.coachToplist.resolveMatchesPlayed).toHaveBeenCalledWith(
      { leagueId: undefined, eraId: 20, competitionId: undefined },
    );
    expect(result).toEqual(
      toplistReply(
        tree.coach?.toplist?.matches?.played,
        'in BB2020 (2020-01-01 – 2023-12-31)',
        '1. Roze Madder — 9',
      ),
    );
  });

  it('rejects an era on a non-era-supporting category (eras.list)', async () => {
    const { service, eras, factTreeNavigation, tree } = harness;
    stubLeafCategory(factTreeNavigation, asLeaf(tree.eras?.list));
    eras.findById.mockResolvedValue({
      id: 20,
      name: 'BB2020',
      startDate: '2020-01-01',
      endDate: null,
    });
    const result = await service.execute(chatInput('eras.list', { era: '20' }));
    expect(result).toBe(INSIGHTS_CATEGORY_UNSUPPORTED_FOR_ERA_MESSAGE);
  });

  it.each<{
    factPath: string;
    selectLeaf: (tree: FactTreeLookup) => FactTreeLookup | undefined;
    selectMock: (deps: FactTreeMocks) => { mock: { calls: unknown[][] } };
    expectedRows: string;
  }>([
    {
      factPath: 'team.toplist.competitions.played',
      selectLeaf: (t) => t.team?.toplist?.competitions?.played,
      selectMock: (deps) => deps.teamToplist.resolveCompetitionsPlayed,
      expectedRows: '1. 40 grinders — 4',
    },
    {
      factPath: 'coach.toplist.competitions.played',
      selectLeaf: (t) => t.coach?.toplist?.competitions?.played,
      selectMock: (deps) => deps.coachToplist.resolveCompetitionsPlayed,
      expectedRows: '1. Roze Madder — 5',
    },
    {
      factPath: 'player.toplist.mvps',
      selectLeaf: (t) => t.player?.toplist?.mvps,
      selectMock: (deps) => deps.playerToplist.resolveMvps,
      expectedRows: '1. Griff Oberwald — 7',
    },
    {
      factPath: 'race.toplist.teams.descending',
      selectLeaf: (t) => t.race?.toplist?.teams?.descending,
      selectMock: (deps) => deps.raceToplist.resolveTeamsDescending,
      expectedRows: '1. Orc — 12',
    },
    {
      factPath: 'race.toplist.teams.ascending',
      selectLeaf: (t) => t.race?.toplist?.teams?.ascending,
      selectMock: (deps) => deps.raceToplist.resolveTeamsAscending,
      expectedRows: '1. Halfling — 0',
    },
    {
      factPath: 'race.toplist.matches.played',
      selectLeaf: (t) => t.race?.toplist?.matches?.played,
      selectMock: (deps) => deps.raceToplist.resolveMatchesPlayed,
      expectedRows: '1. Orc — 40',
    },
  ])(
    'scopes $factPath to the resolved era and names it in the title',
    async ({ factPath, selectLeaf, selectMock, expectedRows }) => {
      const { service, factTreeDeps, factTreeNavigation, eras, tree } = harness;
      stubLeafCategory(factTreeNavigation, asLeaf(selectLeaf(tree)));
      eras.findById.mockResolvedValue({
        id: 20,
        name: 'BB2020',
        startDate: '2020-01-01',
        endDate: null,
      });
      const result = await service.execute(chatInput(factPath, { era: '20' }));
      expect(selectMock(factTreeDeps).mock.calls).toEqual([
        [{ leagueId: undefined, eraId: 20, competitionId: undefined }],
      ]);
      expect(result).toEqual(
        toplistReply(
          selectLeaf(tree),
          'in BB2020 (2020-01-01 – 2023-12-31)',
          expectedRows,
        ),
      );
    },
  );

  it('rejects an era on team.toplist.eras.active (not era-supporting)', async () => {
    const { service, eras, factTreeNavigation, tree } = harness;
    stubLeafCategory(
      factTreeNavigation,
      asLeaf(tree.team?.toplist?.eras?.active),
    );
    eras.findById.mockResolvedValue({
      id: 20,
      name: 'BB2020',
      startDate: '2020-01-01',
      endDate: null,
    });
    const result = await service.execute(
      chatInput('team.toplist.eras.active', { era: '20' }),
    );
    expect(result).toBe(INSIGHTS_CATEGORY_UNSUPPORTED_FOR_ERA_MESSAGE);
  });

  it('rejects an era on coach.toplist.eras.active (not era-supporting)', async () => {
    const { service, eras, factTreeNavigation, tree } = harness;
    stubLeafCategory(
      factTreeNavigation,
      asLeaf(tree.coach?.toplist?.eras?.active),
    );
    eras.findById.mockResolvedValue({
      id: 20,
      name: 'BB2020',
      startDate: '2020-01-01',
      endDate: null,
    });
    const result = await service.execute(
      chatInput('coach.toplist.eras.active', { era: '20' }),
    );
    expect(result).toBe(INSIGHTS_CATEGORY_UNSUPPORTED_FOR_ERA_MESSAGE);
  });

  it('rejects an era id that does not resolve to a real era', async () => {
    const { service, eras } = harness;
    eras.findById.mockResolvedValue(undefined);
    const result = await service.execute(
      chatInput('coach.toplist.matches.played', { era: '999' }),
    );
    expect(result).toBe(INSIGHTS_ERA_NOT_FOUND_MESSAGE);
    expect(eras.findById).toHaveBeenCalledWith(999);
  });

  it('scopes player.toplist.touchdowns.scored to the resolved era and names it in the title', async () => {
    const { service, factTreeDeps, eras, factTreeNavigation, tree } = harness;
    stubLeafCategory(
      factTreeNavigation,
      asLeaf(tree.player?.toplist?.touchdowns?.scored),
    );
    eras.findById.mockResolvedValue({
      id: 20,
      name: 'BB2020',
      startDate: '2020-01-01',
      endDate: null,
    });
    const result = await service.execute(
      chatInput('player.toplist.touchdowns.scored', { era: '20' }),
    );
    expect(
      factTreeDeps.playerToplist.resolveTouchdownsScored,
    ).toHaveBeenCalledWith({
      leagueId: undefined,
      eraId: 20,
      competitionId: undefined,
    });
    expect(result).toEqual(
      toplistReply(
        tree.player?.toplist?.touchdowns?.scored,
        'in BB2020 (2020-01-01 – 2023-12-31)',
        '1. Griff Oberwald — 9',
      ),
    );
  });

  it('scopes team.toplist.interceptions to the resolved era and names it in the title', async () => {
    const { service, factTreeDeps, eras, factTreeNavigation, tree } = harness;
    stubLeafCategory(
      factTreeNavigation,
      asLeaf(tree.team?.toplist?.interceptions),
    );
    eras.findById.mockResolvedValue({
      id: 20,
      name: 'BB2020',
      startDate: '2020-01-01',
      endDate: null,
    });
    const result = await service.execute(
      chatInput('team.toplist.interceptions', { era: '20' }),
    );
    expect(factTreeDeps.teamToplist.resolveInterceptions).toHaveBeenCalledWith({
      leagueId: undefined,
      eraId: 20,
      competitionId: undefined,
    });
    expect(result).toEqual(
      toplistReply(
        tree.team?.toplist?.interceptions,
        'in BB2020 (2020-01-01 – 2023-12-31)',
        '1. 40 grinders — 5',
      ),
    );
  });

  it('scopes player.toplist.casualties.caused to the resolved era and names it in the title', async () => {
    const { service, factTreeDeps, eras, factTreeNavigation, tree } = harness;
    stubLeafCategory(
      factTreeNavigation,
      asLeaf(tree.player?.toplist?.casualties?.caused),
    );
    eras.findById.mockResolvedValue({
      id: 20,
      name: 'BB2020',
      startDate: '2020-01-01',
      endDate: null,
    });
    const result = await service.execute(
      chatInput('player.toplist.casualties.caused', { era: '20' }),
    );
    expect(
      factTreeDeps.playerToplist.resolveCasualtiesCaused,
    ).toHaveBeenCalledWith({
      leagueId: undefined,
      eraId: 20,
      competitionId: undefined,
    });
    expect(result).toEqual(
      toplistReply(
        tree.player?.toplist?.casualties?.caused,
        'in BB2020 (2020-01-01 – 2023-12-31)',
        '1. Morg n Thorg — 11',
      ),
    );
  });

  it('scopes team.toplist.injuries.serious.caused to the resolved era and names it in the title', async () => {
    const { service, factTreeDeps, eras, factTreeNavigation, tree } = harness;
    stubLeafCategory(
      factTreeNavigation,
      asLeaf(tree.team?.toplist?.injuries?.serious?.caused),
    );
    eras.findById.mockResolvedValue({
      id: 20,
      name: 'BB2020',
      startDate: '2020-01-01',
      endDate: null,
    });
    const result = await service.execute(
      chatInput('team.toplist.injuries.serious.caused', { era: '20' }),
    );
    expect(
      factTreeDeps.teamToplist.resolveSeriousInjuriesCaused,
    ).toHaveBeenCalledWith({
      leagueId: undefined,
      eraId: 20,
      competitionId: undefined,
    });
    expect(result).toEqual(
      toplistReply(
        tree.team?.toplist?.injuries?.serious?.caused,
        'in BB2020 (2020-01-01 – 2023-12-31)',
        '1. 40 grinders — 7',
      ),
    );
  });

  it('scopes player.toplist.casualties.suffered to the resolved era and names it in the title', async () => {
    const { service, factTreeDeps, eras, factTreeNavigation, tree } = harness;
    stubLeafCategory(
      factTreeNavigation,
      asLeaf(tree.player?.toplist?.casualties?.suffered),
    );
    eras.findById.mockResolvedValue({
      id: 20,
      name: 'BB2020',
      startDate: '2020-01-01',
      endDate: null,
    });
    const result = await service.execute(
      chatInput('player.toplist.casualties.suffered', { era: '20' }),
    );
    expect(
      factTreeDeps.playerToplist.resolveCasualtiesSuffered,
    ).toHaveBeenCalledWith({
      leagueId: undefined,
      eraId: 20,
      competitionId: undefined,
    });
    expect(result).toEqual(
      toplistReply(
        tree.player?.toplist?.casualties?.suffered,
        'in BB2020 (2020-01-01 – 2023-12-31)',
        '1. Griff Oberwald — 12',
      ),
    );
  });

  it('scopes team.toplist.injuries.lasting.suffered to the resolved era and names it in the title', async () => {
    const { service, factTreeDeps, eras, factTreeNavigation, tree } = harness;
    stubLeafCategory(
      factTreeNavigation,
      asLeaf(tree.team?.toplist?.injuries?.lasting?.suffered),
    );
    eras.findById.mockResolvedValue({
      id: 20,
      name: 'BB2020',
      startDate: '2020-01-01',
      endDate: null,
    });
    const result = await service.execute(
      chatInput('team.toplist.injuries.lasting.suffered', { era: '20' }),
    );
    expect(
      factTreeDeps.teamToplist.resolveLastingInjuriesSuffered,
    ).toHaveBeenCalledWith({
      leagueId: undefined,
      eraId: 20,
      competitionId: undefined,
    });
    expect(result).toEqual(
      toplistReply(
        tree.team?.toplist?.injuries?.lasting?.suffered,
        'in BB2020 (2020-01-01 – 2023-12-31)',
        '1. 40 grinders — 4',
      ),
    );
  });

  it('dates the era in the title suffix', () => {
    const { service, dateRangeFormatter } = harness;
    dateRangeFormatter.formatNamed.mockReturnValue(
      'BB2020 (2020-01-01 – present)',
    );

    const result = service.applyScopeSuffix(
      { embeds: [{ title: 'Most casualties' }] },
      {
        era: {
          id: 20,
          name: 'BB2020',
          startDate: '2020-01-01',
          endDate: null,
        },
      },
    );

    expect(dateRangeFormatter.formatNamed).toHaveBeenCalledWith(
      'BB2020',
      '2020-01-01',
      null,
    );
    expect(result).toEqual({
      embeds: [{ title: 'Most casualties — BB2020 (2020-01-01 – present)' }],
    });
  });

  it('leaves a league suffix undated, since a league has no date columns', () => {
    const { service, dateRangeFormatter } = harness;

    const result = service.applyScopeSuffix(
      { embeds: [{ title: 'Most casualties' }] },
      { league: { id: 1, name: 'The Major' } },
    );

    expect(dateRangeFormatter.formatNamed).not.toHaveBeenCalled();
    expect(result).toEqual({
      embeds: [{ title: 'Most casualties — The Major' }],
    });
  });
});
