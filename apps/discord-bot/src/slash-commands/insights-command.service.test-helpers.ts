import { CompetitionsService } from '@blood-bowl-tracker/game-data';
import {
  CompetitionsQueriesService,
  ErasQueriesService,
  LeaguesQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
  InteractionReplyOptions,
} from 'discord.js';
import { vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import {
  ERAS_LIST_NO_DATA_MESSAGE,
  TROPHIES_LIST_NO_DATA_MESSAGE,
} from '../error-messages';
import { DefaultLeagueService } from '../insights/default-league.service';
import { buildFactTree } from '../insights/fact-tree';
import { FACT_TREE } from '../insights/fact-tree.token';
import type { FactNode } from '../insights/fact-tree.types';
import { FactTreeNavigationService } from '../insights/fact-tree-navigation.service';
import { CoachAverageToplistService } from '../insights/facts/coach-average-toplist.service';
import { CoachBountyToplistService } from '../insights/facts/coach-bounty-toplist.service';
import { CoachToplistService } from '../insights/facts/coach-toplist.service';
import { CompetitionGroupsListService } from '../insights/facts/competition-groups-list.service';
import { DateToplistFactsService } from '../insights/facts/date-toplist.service';
import { ErasListService } from '../insights/facts/eras-list.service';
import { ExpensiveMistakesToplistService } from '../insights/facts/expensive-mistakes-toplist.service';
import { MatchCategoryLabelService } from '../insights/facts/match-category-label.service';
import { OnThisDateFactsService } from '../insights/facts/on-this-date.service';
import { PlayerBountyToplistService } from '../insights/facts/player-bounty-toplist.service';
import { PlayerSppInMatchToplistService } from '../insights/facts/player-spp-in-match-toplist.service';
import { PlayerToplistService } from '../insights/facts/player-toplist.service';
import { PositionToplistService } from '../insights/facts/position-toplist.service';
import { RaceToplistService } from '../insights/facts/race-toplist.service';
import { SkillToplistService } from '../insights/facts/skill-toplist.service';
import { StarPlayerToplistService } from '../insights/facts/star-player-toplist.service';
import { StarPlayersListService } from '../insights/facts/star-players-list.service';
import { StatsSummaryFactsService } from '../insights/facts/stats-summary.service';
import { TeamBountyToplistService } from '../insights/facts/team-bounty-toplist.service';
import { TeamSppInMatchToplistService } from '../insights/facts/team-spp-in-match-toplist.service';
import { TeamToplistService } from '../insights/facts/team-toplist.service';
import { TrophiesListService } from '../insights/facts/trophies-list.service';
import { ToplistHeadingService } from '../insights/toplist-heading.service';
import { DateRangeFormatterService } from '../shared/date-range-formatter.service';
import { makeDateRangeFormatter } from '../shared/date-range-formatter-mock.test-helpers';
import { AutocompleteChoiceLabelService } from './autocomplete-choice-label.service';
import { stubCoachToplistReplies } from './coach-toplist-replies.test-helpers';
import { asLeaf, type FactTreeLookup } from './fact-tree-lookup.test-helpers';
import { InsightsCommandService } from './insights-command.service';
import { sampleEmbedReply } from './sample-embed-reply.test-helpers';
import { SlashCommandRegistryService } from './slash-command-registry.service';

export * from './fact-tree-lookup.test-helpers';

/**
 * Test-only helpers for the `/insights` command service specs.
 * Do not import from production code (beyond types/tokens/constants).
 *
 * `InsightsCommandService`'s FACT_TREE dependency is built with the real,
 * pure `buildFactTree` (a loose function, not a service — CLAUDE.md case 2
 * exemption) wired to MOCKED fact services. This keeps the real tree
 * topology (paths, supportsLeague/Era/Competition flags per leaf —
 * covered by `fact-tree.spec.ts`) while every leaf's
 * actual computation is a controlled mock, so these specs never construct
 * or DI-provide a real fact service, LeaderboardService, or
 * DatabaseTimeoutService.
 *
 * `FactTreeNavigationService` is a bare mock: a spec that reaches path resolution
 * or leaf collection stubs those calls with canned nodes taken from the real
 * tree (see `stubLeafCategory`, `asLeaf` and `asNode`), so the navigation
 * algorithm itself is covered only by its own spec.
 */

export interface FactTreeMocks {
  coachToplist: MockProxy<CoachToplistService>;
  coachAverageToplist: MockProxy<CoachAverageToplistService>;
  teamToplist: MockProxy<TeamToplistService>;
  playerToplist: MockProxy<PlayerToplistService>;
  playerSppInMatch: MockProxy<PlayerSppInMatchToplistService>;
  teamSppInMatch: MockProxy<TeamSppInMatchToplistService>;
  raceToplist: MockProxy<RaceToplistService>;
  positionToplist: MockProxy<PositionToplistService>;
  skillToplist: MockProxy<SkillToplistService>;
  expensiveMistakes: MockProxy<ExpensiveMistakesToplistService>;
  coachBountyToplist: MockProxy<CoachBountyToplistService>;
  teamBountyToplist: MockProxy<TeamBountyToplistService>;
  playerBountyToplist: MockProxy<PlayerBountyToplistService>;
  erasList: MockProxy<ErasListService>;
  competitionGroupsList: MockProxy<CompetitionGroupsListService>;
  statsSummary: MockProxy<StatsSummaryFactsService>;
  starPlayerToplist: MockProxy<StarPlayerToplistService>;
  starPlayersList: MockProxy<StarPlayersListService>;
  trophiesList: MockProxy<TrophiesListService>;
  onThisDate: MockProxy<OnThisDateFactsService>;
  dateToplist: MockProxy<DateToplistFactsService>;
}

/**
 * The fact services `buildFactTree` wires into leaves, each a `MockProxy`
 * with a default resolved reply. The replies are canned because the real
 * computation belongs to these services' own specs, not
 * InsightsCommandService's.
 */
function makeFactTreeMocks(): FactTreeMocks {
  const coachToplist = mock<CoachToplistService>();
  stubCoachToplistReplies(coachToplist);
  const coachAverageToplist = mock<CoachAverageToplistService>();
  const teamToplist = mock<TeamToplistService>();
  teamToplist.resolveMatchesPlayed.mockResolvedValue(
    sampleEmbedReply('Teams by matches played', '1. 40 grinders — 12'),
  );
  teamToplist.resolveMatchesWon.mockResolvedValue(
    sampleEmbedReply('Teams by matches won', '1. 40 grinders — 7'),
  );
  teamToplist.resolveMatchesLost.mockResolvedValue(
    sampleEmbedReply('Teams by matches lost', '1. 40 grinders — 4'),
  );
  teamToplist.resolveMatchesDrawn.mockResolvedValue(
    sampleEmbedReply('Teams by matches drawn', '1. 40 grinders — 1'),
  );
  teamToplist.resolveCompetitionsPlayed.mockResolvedValue(
    sampleEmbedReply('Teams by competitions played', '1. 40 grinders — 4'),
  );
  teamToplist.resolveErasActive.mockResolvedValue(
    sampleEmbedReply('Teams by eras active', '1. 40 grinders — 3'),
  );
  teamToplist.resolvePlayersTotal.mockResolvedValue(
    sampleEmbedReply('Teams by players', '1. 40 grinders — 31'),
  );
  teamToplist.resolveTouchdownsScored.mockResolvedValue(
    sampleEmbedReply('Teams by touchdowns scored', '1. 40 grinders — 15'),
  );
  teamToplist.resolveCompletions.mockResolvedValue(
    sampleEmbedReply('Teams by completions', '1. 40 grinders — 8'),
  );
  teamToplist.resolveInterceptions.mockResolvedValue(
    sampleEmbedReply('Teams by interceptions', '1. 40 grinders — 5'),
  );
  teamToplist.resolveDeflections.mockResolvedValue(
    sampleEmbedReply('Teams by deflections', '1. 40 grinders — 4'),
  );
  teamToplist.resolveCasualtiesCaused.mockResolvedValue(
    sampleEmbedReply('Teams by casualties inflicted', '1. 40 grinders — 22'),
  );
  teamToplist.resolveCasualtiesSuffered.mockResolvedValue(
    sampleEmbedReply('Teams by casualties suffered', '1. 40 grinders — 18'),
  );
  teamToplist.resolveSeriousInjuriesCaused.mockResolvedValue(
    sampleEmbedReply(
      'Teams by serious injuries inflicted',
      '1. 40 grinders — 7',
    ),
  );
  teamToplist.resolveSeriousInjuriesSuffered.mockResolvedValue(
    sampleEmbedReply(
      'Teams by serious injuries suffered',
      '1. 40 grinders — 6',
    ),
  );
  teamToplist.resolveLastingInjuriesSuffered.mockResolvedValue(
    sampleEmbedReply(
      'Teams by lasting injuries suffered',
      '1. 40 grinders — 4',
    ),
  );
  teamToplist.resolveDeathsCaused.mockResolvedValue(
    sampleEmbedReply('Teams by deaths inflicted', '1. 40 grinders — 4'),
  );
  teamToplist.resolveDeathsSuffered.mockResolvedValue(
    sampleEmbedReply('Teams by deaths suffered', '1. 40 grinders — 2'),
  );
  teamToplist.resolveFoulsCommitted.mockResolvedValue(
    sampleEmbedReply('Teams by fouls committed', '1. 40 grinders — 13'),
  );
  teamToplist.resolveTimesSentOff.mockResolvedValue(
    sampleEmbedReply('Teams by times sent off', '1. 40 grinders — 8'),
  );
  teamToplist.resolveTrophiesWon.mockResolvedValue(
    sampleEmbedReply('Teams by trophies won', '1. 40 grinders — 3'),
  );

  const playerToplist = mock<PlayerToplistService>();
  playerToplist.resolveMvps.mockResolvedValue(
    sampleEmbedReply('Players by MVP awards', '1. Griff Oberwald — 7'),
  );
  playerToplist.resolveTouchdownsScored.mockResolvedValue(
    sampleEmbedReply('Players by touchdowns scored', '1. Griff Oberwald — 9'),
  );
  playerToplist.resolveCompletions.mockResolvedValue(
    sampleEmbedReply('Players by completions', '1. Griff Oberwald — 6'),
  );
  playerToplist.resolveInterceptions.mockResolvedValue(
    sampleEmbedReply('Players by interceptions', '1. Griff Oberwald — 5'),
  );
  playerToplist.resolveDeflections.mockResolvedValue(
    sampleEmbedReply('Players by deflections', '1. Griff Oberwald — 4'),
  );
  playerToplist.resolveCasualtiesCaused.mockResolvedValue(
    sampleEmbedReply('Players by casualties inflicted', '1. Morg n Thorg — 11'),
  );
  playerToplist.resolveCasualtiesSuffered.mockResolvedValue(
    sampleEmbedReply(
      'Players by casualties suffered',
      '1. Griff Oberwald — 12',
    ),
  );
  playerToplist.resolveSeriousInjuriesCaused.mockResolvedValue(
    sampleEmbedReply(
      'Players by serious injuries inflicted',
      '1. Morg n Thorg — 3',
    ),
  );
  playerToplist.resolveSeriousInjuriesSuffered.mockResolvedValue(
    sampleEmbedReply(
      'Players by serious injuries suffered',
      '1. Griff Oberwald — 5',
    ),
  );
  playerToplist.resolveLastingInjuriesSuffered.mockResolvedValue(
    sampleEmbedReply(
      'Players by lasting injuries suffered',
      '1. Griff Oberwald — 4',
    ),
  );
  playerToplist.resolveDeathsCaused.mockResolvedValue(
    sampleEmbedReply('Players by deaths inflicted', '1. Morg n Thorg — 2'),
  );
  playerToplist.resolveFoulsCommitted.mockResolvedValue(
    sampleEmbedReply('Players by fouls committed', '1. Morg n Thorg — 6'),
  );
  playerToplist.resolveTimesSentOff.mockResolvedValue(
    sampleEmbedReply('Players by times sent off', '1. Morg n Thorg — 5'),
  );
  playerToplist.resolveTotalSpp.mockResolvedValue(
    sampleEmbedReply('Players by total SPP', '1. Morg n Thorg — 120'),
  );

  const raceToplist = mock<RaceToplistService>();
  raceToplist.resolveTeamsDescending.mockResolvedValue(
    sampleEmbedReply('Races by teams (highest first)', '1. Orc — 12'),
  );
  raceToplist.resolveTeamsAscending.mockResolvedValue(
    sampleEmbedReply('Races by teams (lowest first)', '1. Halfling — 0'),
  );
  raceToplist.resolveMatchesPlayed.mockResolvedValue(
    sampleEmbedReply('Races by matches played', '1. Orc — 40'),
  );
  raceToplist.resolveMatchesWon.mockResolvedValue(
    sampleEmbedReply('Races by matches won', '1. Orc — 22'),
  );
  raceToplist.resolveMatchesLost.mockResolvedValue(
    sampleEmbedReply('Races by matches lost', '1. Orc — 15'),
  );
  raceToplist.resolveMatchesDrawn.mockResolvedValue(
    sampleEmbedReply('Races by matches drawn', '1. Orc — 3'),
  );

  const positionToplist = mock<PositionToplistService>();
  positionToplist.resolvePlayers.mockResolvedValue(
    sampleEmbedReply('Positions by players', '1. Lineman (Orc) — 8'),
  );

  const skillToplist = mock<SkillToplistService>();
  skillToplist.resolveAny.mockResolvedValue(
    sampleEmbedReply('Skills by players who have them', '1. Block — 40'),
  );
  skillToplist.resolveAdvancementAny.mockResolvedValue(
    sampleEmbedReply(
      'Skills by players who gained them as an advancement',
      '1. Block — 12',
    ),
  );
  skillToplist.resolveAdvancementChosen.mockResolvedValue(
    sampleEmbedReply(
      'Skills by players who chose them as an advancement',
      '1. Block — 9',
    ),
  );
  skillToplist.resolveAdvancementRandom.mockResolvedValue(
    sampleEmbedReply(
      'Skills by players who had them randomly rolled as an advancement',
      '1. Block — 3',
    ),
  );

  const playerSppInMatch = mock<PlayerSppInMatchToplistService>();
  playerSppInMatch.resolve.mockResolvedValue(
    sampleEmbedReply(
      'Players by SPP gained in a single match',
      '1. Griff Oberwald — 12 SPP',
    ),
  );
  const teamSppInMatch = mock<TeamSppInMatchToplistService>();
  teamSppInMatch.resolve.mockResolvedValue(
    sampleEmbedReply(
      'Teams by SPP gained in a single match',
      '1. Reikland Reavers — 15 SPP',
    ),
  );
  const coachBountyToplist = mock<CoachBountyToplistService>();
  const teamBountyToplist = mock<TeamBountyToplistService>();
  const playerBountyToplist = mock<PlayerBountyToplistService>();
  const expensiveMistakes = mock<ExpensiveMistakesToplistService>();
  expensiveMistakes.resolveTotal.mockResolvedValue(
    sampleEmbedReply('Teams by expensive mistakes', '1. 40 grinders — 150000'),
  );
  expensiveMistakes.resolveBiggest.mockResolvedValue(
    sampleEmbedReply('Biggest expensive mistakes', '1. 40 grinders — 150000'),
  );

  const erasList = mock<ErasListService>();
  erasList.resolve.mockResolvedValue({
    embeds: [{ title: 'Eras', description: ERAS_LIST_NO_DATA_MESSAGE }],
  });

  const competitionGroupsList = mock<CompetitionGroupsListService>();
  competitionGroupsList.resolve.mockResolvedValue(
    sampleEmbedReply('Competition groups', 'sample competition groups'),
  );

  const statsSummary = mock<StatsSummaryFactsService>();
  statsSummary.resolve.mockResolvedValue(
    sampleEmbedReply('Stats summary', 'sample stats'),
  );

  const starPlayerToplist = mock<StarPlayerToplistService>();
  starPlayerToplist.resolveTotalHires.mockResolvedValue(
    sampleEmbedReply('Star players by times hired', '1. Morg n Thorg — 7'),
  );

  const starPlayersList = mock<StarPlayersListService>();
  starPlayersList.resolve.mockResolvedValue(
    sampleEmbedReply('Star players', 'sample star players'),
  );

  const trophiesList = mock<TrophiesListService>();
  trophiesList.resolve.mockResolvedValue({
    embeds: [{ title: 'Trophies', description: TROPHIES_LIST_NO_DATA_MESSAGE }],
  });

  const onThisDate = mock<OnThisDateFactsService>();
  onThisDate.resolveToday.mockResolvedValue(
    sampleEmbedReply('On this date', 'sample on this date'),
  );

  const dateToplist = mock<DateToplistFactsService>();
  dateToplist.resolveMatchesDescending.mockResolvedValue(
    sampleEmbedReply(
      'Dates by matches played (highest first)',
      '1. February 29 — 12',
    ),
  );
  dateToplist.resolveMatchesAscending.mockResolvedValue(
    sampleEmbedReply(
      'Dates by matches played (lowest first)',
      '1. February 29 — 1',
    ),
  );

  return {
    coachToplist,
    coachAverageToplist,
    teamToplist,
    playerToplist,
    playerSppInMatch,
    teamSppInMatch,
    raceToplist,
    positionToplist,
    skillToplist,
    expensiveMistakes,
    coachBountyToplist,
    teamBountyToplist,
    playerBountyToplist,
    erasList,
    competitionGroupsList,
    statsSummary,
    starPlayerToplist,
    starPlayersList,
    trophiesList,
    onThisDate,
    dateToplist,
  };
}

export interface MakeServiceResult {
  service: InsightsCommandService;
  leagues: MockProxy<LeaguesQueriesService>;
  eras: MockProxy<ErasQueriesService>;
  competitions: MockProxy<CompetitionsService>;
  competitionsQueries: MockProxy<CompetitionsQueriesService>;
  registry: MockProxy<SlashCommandRegistryService>;
  factTreeNavigation: MockProxy<FactTreeNavigationService>;
  categoryLabel: MockProxy<MatchCategoryLabelService>;
  dateRangeFormatter: MockProxy<DateRangeFormatterService>;
  choiceLabels: MockProxy<AutocompleteChoiceLabelService>;
  defaultLeague: MockProxy<DefaultLeagueService>;
  factTreeDeps: FactTreeMocks;
  factTree: FactNode;
  tree: FactTreeLookup;
}

export async function makeService(): Promise<MakeServiceResult> {
  const leagues = mock<LeaguesQueriesService>();
  leagues.findById.mockResolvedValue(undefined);
  leagues.searchByNamePrefix.mockResolvedValue([]);

  const eras = mock<ErasQueriesService>();
  eras.findById.mockResolvedValue(undefined);
  eras.searchByNamePrefix.mockResolvedValue([]);

  const competitions = mock<CompetitionsService>();
  competitions.findById.mockResolvedValue(undefined);

  const competitionsQueries = mock<CompetitionsQueriesService>();
  competitionsQueries.searchByNamePrefix.mockResolvedValue([]);

  const registry = mock<SlashCommandRegistryService>();
  const factTreeNavigation = mock<FactTreeNavigationService>();
  const categoryLabel = mock<MatchCategoryLabelService>();
  // A sentinel label, not a copy of the real service's formatting: it proves
  // each choice's name comes from the label service without re-deriving what
  // that service does (which is covered by its own spec).
  categoryLabel.label.mockImplementation((category) => `Label for ${category}`);
  const dateRangeFormatter = makeDateRangeFormatter();
  const choiceLabels = mock<AutocompleteChoiceLabelService>();
  choiceLabels.datedScopeChoices.mockReturnValue([]);
  const defaultLeague = mock<DefaultLeagueService>();
  // No default league unless a test configures one, so every existing
  // unscoped expectation keeps meaning "all leagues".
  defaultLeague.resolve.mockResolvedValue(undefined);
  const factTreeDeps = makeFactTreeMocks();
  const factTree = buildFactTree(factTreeDeps);

  const moduleRef = await Test.createTestingModule({
    providers: [
      InsightsCommandService,
      { provide: LeaguesQueriesService, useValue: leagues },
      { provide: ErasQueriesService, useValue: eras },
      { provide: CompetitionsService, useValue: competitions },
      { provide: CompetitionsQueriesService, useValue: competitionsQueries },
      { provide: FACT_TREE, useValue: factTree },
      { provide: SlashCommandRegistryService, useValue: registry },
      { provide: FactTreeNavigationService, useValue: factTreeNavigation },
      { provide: MatchCategoryLabelService, useValue: categoryLabel },
      { provide: DateRangeFormatterService, useValue: dateRangeFormatter },
      { provide: AutocompleteChoiceLabelService, useValue: choiceLabels },
      { provide: DefaultLeagueService, useValue: defaultLeague },
      // Pure formatting: real, so the rendered title and description are asserted.
      ToplistHeadingService,
    ],
  }).compile();

  return {
    service: moduleRef.get(InsightsCommandService),
    leagues,
    eras,
    competitions,
    competitionsQueries,
    registry,
    factTreeNavigation,
    categoryLabel,
    dateRangeFormatter,
    choiceLabels,
    defaultLeague,
    factTreeDeps,
    factTree,
    tree: factTree as unknown as FactTreeLookup,
  };
}

/**
 * The reply expected for a toplist leaf: its own declared copy, the scope
 * phrase and the canned rows. The wording itself is asserted literally in
 * insights-command.service.toplist-heading.spec.ts.
 */
export function toplistReply(
  node: FactTreeLookup,
  scopePhrase: string,
  rows: string,
): InteractionReplyOptions {
  const { toplist } = asLeaf(node);
  if (toplist === undefined) {
    throw new Error('toplistReply: the selected leaf is not a toplist');
  }
  return {
    embeds: [
      {
        title: `${toplist.headline} ${scopePhrase}`,
        description: `${toplist.description}\n\n${rows}`,
      },
    ],
    components: [],
  };
}

export function chatInput(
  category: string | null,
  scope: {
    era?: string | null;
    competition?: string | null;
    league?: string | null;
    matchCategory?: string | null;
  } = {},
): ChatInputCommandInteraction {
  const {
    era = null,
    competition = null,
    league = null,
    matchCategory = null,
  } = scope;
  return {
    options: {
      getString: vi.fn((name: string) =>
        name === 'era'
          ? era
          : name === 'competition'
            ? competition
            : name === 'league'
              ? league
              : name === 'match-category'
                ? matchCategory
                : name === 'category'
                  ? category
                  : null,
      ),
    },
  } as unknown as ChatInputCommandInteraction;
}

export function autocompleteInteraction(
  name: string,
  value: string,
): AutocompleteInteraction {
  return {
    options: {
      getFocused: vi.fn((full?: boolean) =>
        full ? { name, value, type: 3, focused: true } : value,
      ),
    },
  } as unknown as AutocompleteInteraction;
}
