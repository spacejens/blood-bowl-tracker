import type { CompetitionType } from '@blood-bowl-tracker/domain-enums';
import type { CompetitionTrophyAward } from '@blood-bowl-tracker/game-data-queries';
import {
  CompetitionsQueriesService,
  MatchesQueriesService,
  TrophyAwardsQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import { mockDatabaseTimeout } from '../../database-timeout-mock.test-helpers';
import { EntityComponentsService } from '../../entity-components.service';
import {
  nullEntityComponents,
  type ObservableEntityComponents,
} from '../../entity-components-mock.test-helpers';
import { PlayerContextService } from '../../insights/player-context.service';
import { passthroughPlayerContext } from '../../insights/player-context-mock.test-helpers';
import { TeamContextService } from '../../insights/team-context.service';
import { passthroughTeamContext } from '../../insights/team-context-mock.test-helpers';
import { DateRangeFormatterService } from '../../shared/date-range-formatter.service';
import { makeDateRangeFormatter } from '../../shared/date-range-formatter-mock.test-helpers';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import { TpLinkLineService } from '../../tp-links/tp-link-line.service';
import { TpLinksService } from '../../tp-links/tp-links.service';
import { makeTpLinks } from '../../tp-links/tp-links-mock.test-helpers';
import { PlayerRowButtonService } from '../player-row-button.service';
import { CompetitionDeepdiveService } from './competition-deepdive.service';
import { CompetitionTypeLabelService } from './competition-type-label.service';
import { makeCompetitionTypeLabel } from './competition-type-label-mock.test-helpers';
import { makePlayerRowButton } from './team-deepdive.test-helpers';

export interface MakeServiceOptions {
  competitions: CompetitionsQueriesService;
  trophyAwards?: MockProxy<TrophyAwardsQueriesService>;
  matches?: MockProxy<MatchesQueriesService>;
  databaseTimeout?: MockProxy<DatabaseTimeoutService>;
  entityComponents?: ObservableEntityComponents;
  teamContext?: MockProxy<TeamContextService>;
  playerContext?: MockProxy<PlayerContextService>;
  dateRangeFormatter?: MockProxy<DateRangeFormatterService>;
  playerRowButton?: MockProxy<PlayerRowButtonService>;
  competitionTypeLabel?: MockProxy<CompetitionTypeLabelService>;
  tpLinks?: MockProxy<TpLinksService>;
}

export async function makeService({
  competitions,
  trophyAwards = makeTrophyAwards([]),
  matches = makeMatches(),
  databaseTimeout = mockDatabaseTimeout(),
  entityComponents = nullEntityComponents(),
  teamContext = passthroughTeamContext(),
  playerContext = passthroughPlayerContext(),
  dateRangeFormatter = makeDateRangeFormatter(),
  playerRowButton = makePlayerRowButton(),
  competitionTypeLabel = makeCompetitionTypeLabel(),
  tpLinks = makeTpLinks(),
}: MakeServiceOptions): Promise<{
  service: CompetitionDeepdiveService;
  entityComponents: ObservableEntityComponents;
  teamContext: MockProxy<TeamContextService>;
  playerContext: MockProxy<PlayerContextService>;
  dateRangeFormatter: MockProxy<DateRangeFormatterService>;
  playerRowButton: MockProxy<PlayerRowButtonService>;
  competitionTypeLabel: MockProxy<CompetitionTypeLabelService>;
  tpLinks: MockProxy<TpLinksService>;
}> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      CompetitionDeepdiveService,
      // Pure and dependency-free: passed real.
      TpLinkLineService,
      NumberFormatterService,
      { provide: CompetitionsQueriesService, useValue: competitions },
      { provide: TrophyAwardsQueriesService, useValue: trophyAwards },
      { provide: MatchesQueriesService, useValue: matches },
      { provide: DatabaseTimeoutService, useValue: databaseTimeout },
      { provide: EntityComponentsService, useValue: entityComponents },
      { provide: TeamContextService, useValue: teamContext },
      { provide: PlayerContextService, useValue: playerContext },
      { provide: DateRangeFormatterService, useValue: dateRangeFormatter },
      { provide: PlayerRowButtonService, useValue: playerRowButton },
      { provide: CompetitionTypeLabelService, useValue: competitionTypeLabel },
      { provide: TpLinksService, useValue: tpLinks },
    ],
  }).compile();
  return {
    service: moduleRef.get(CompetitionDeepdiveService),
    entityComponents,
    teamContext,
    playerContext,
    dateRangeFormatter,
    playerRowButton,
    competitionTypeLabel,
    tpLinks,
  };
}

export interface CompetitionHeaderFixture {
  id: number;
  name: string;
  type: CompetitionType;
  eraId: number;
  eraName: string;
  eraStartDate: string;
  eraEndDate: string | null;
  competitionGroupId: number;
  competitionGroupName: string;
  startDate: string;
  endDate: string | null;
}

export function makeCompetitions(options: {
  competition?: CompetitionHeaderFixture;
  teams?: { id: number; name: string }[];
}): MockProxy<CompetitionsQueriesService> {
  const competitions = mock<CompetitionsQueriesService>();
  competitions.findByIdWithEra.mockResolvedValue(options.competition);
  competitions.listTeams.mockResolvedValue(options.teams ?? []);
  return competitions;
}

export function competitionHeader(
  overrides: Partial<CompetitionHeaderFixture> = {},
): CompetitionHeaderFixture {
  return {
    id: 1,
    name: 'Major Season 24',
    type: 'season',
    eraId: 20,
    eraName: 'BB2020',
    eraStartDate: '2020-01-01',
    eraEndDate: '2023-12-31',
    competitionGroupId: 4,
    competitionGroupName: 'The Major',
    startDate: '2024-01-15',
    endDate: '2024-06-30',
    ...overrides,
  };
}

export function makeTrophyAwards(
  awards: CompetitionTrophyAward[],
): MockProxy<TrophyAwardsQueriesService> {
  const trophyAwards = mock<TrophyAwardsQueriesService>();
  trophyAwards.listForCompetition.mockResolvedValue(awards);
  return trophyAwards;
}

/** Zero counts by default, which leaves the matches section out. */
export function makeMatches({
  played = 0,
  scheduled = 0,
  planned = 0,
}: {
  played?: number;
  scheduled?: number;
  planned?: number;
} = {}): MockProxy<MatchesQueriesService> {
  const matches = mock<MatchesQueriesService>();
  matches.countByCompetition.mockResolvedValue(played);
  matches.countUpcomingByCompetition.mockResolvedValue({ scheduled, planned });
  return matches;
}

export function teamAward(
  overrides: Partial<CompetitionTrophyAward> = {},
): CompetitionTrophyAward {
  return {
    trophyId: 70,
    trophyName: 'Season Gold',
    recipientKind: 'team',
    teamId: 5,
    teamName: 'Gouged Eye',
    playerId: null,
    playerName: null,
    playerPositionId: null,
    playerPositionName: null,
    playerIsStarPlayer: null,
    ...overrides,
  };
}

export function playerAward(
  overrides: Partial<CompetitionTrophyAward> = {},
): CompetitionTrophyAward {
  return {
    trophyId: 71,
    trophyName: 'Most Valuable Player',
    recipientKind: 'player',
    teamId: 9,
    teamName: 'Reikland Reavers',
    playerId: 40,
    playerName: 'Griff Oberwald',
    playerPositionId: 60,
    playerPositionName: 'Blitzer',
    playerIsStarPlayer: false,
    ...overrides,
  };
}

export function starAward(
  overrides: Partial<CompetitionTrophyAward> = {},
): CompetitionTrophyAward {
  return playerAward({
    trophyId: 72,
    playerId: 41,
    playerName: 'Morg N Thorg',
    playerPositionId: 61,
    playerPositionName: 'Morg N Thorg',
    playerIsStarPlayer: true,
    ...overrides,
  });
}
