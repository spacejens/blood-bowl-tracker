import type {
  TrophyHeader,
  TrophyRecipient,
} from '@blood-bowl-tracker/game-data-queries';
import {
  TrophiesQueriesService,
  TrophyAwardRuleDescriptionService,
  TrophyAwardsQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { defined } from '@blood-bowl-tracker/test-support';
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
import { EraSectionGrouperService } from '../../shared/era-section-grouper.service';
import { singleEraSectionGrouper } from '../../shared/era-section-grouper-mock.test-helpers';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import { PlayerRowButtonService } from '../player-row-button.service';
import { makePlayerRowButton } from './team-deepdive.test-helpers';
import { TrophyDeepdiveService } from './trophy-deepdive.service';

/**
 * Test-only helper. Do not import from production code.
 *
 * The service factory and fixture builders for
 * `trophy-deepdive.service.spec.ts`, kept here to keep the spec under the
 * repo's 1000-line spec ceiling — see `CLAUDE.md`'s "Maximum file size".
 */

export interface MakeServiceOptions {
  trophies: MockProxy<TrophiesQueriesService>;
  trophyAwards: MockProxy<TrophyAwardsQueriesService>;
  databaseTimeout?: MockProxy<DatabaseTimeoutService>;
  entityComponents?: ObservableEntityComponents;
  teamContext?: MockProxy<TeamContextService>;
  playerContext?: MockProxy<PlayerContextService>;
  eraSectionGrouper?: MockProxy<EraSectionGrouperService>;
  playerRowButton?: MockProxy<PlayerRowButtonService>;
}

export async function makeService({
  trophies,
  trophyAwards,
  databaseTimeout = mockDatabaseTimeout(),
  entityComponents = nullEntityComponents(),
  teamContext = passthroughTeamContext(),
  playerContext = passthroughPlayerContext(),
  eraSectionGrouper = singleEraSectionGrouper(
    'Season 24 Era (2024-01-01 – present)',
  ),
  playerRowButton = makePlayerRowButton(),
}: MakeServiceOptions): Promise<{
  service: TrophyDeepdiveService;
  databaseTimeout: MockProxy<DatabaseTimeoutService>;
  entityComponents: ObservableEntityComponents;
  trophyAwards: MockProxy<TrophyAwardsQueriesService>;
  teamContext: MockProxy<TeamContextService>;
  playerContext: MockProxy<PlayerContextService>;
  eraSectionGrouper: MockProxy<EraSectionGrouperService>;
  playerRowButton: MockProxy<PlayerRowButtonService>;
}> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      TrophyDeepdiveService,
      NumberFormatterService,
      { provide: TrophiesQueriesService, useValue: trophies },
      { provide: TrophyAwardsQueriesService, useValue: trophyAwards },
      { provide: DatabaseTimeoutService, useValue: databaseTimeout },
      { provide: EntityComponentsService, useValue: entityComponents },
      { provide: TeamContextService, useValue: teamContext },
      { provide: PlayerContextService, useValue: playerContext },
      { provide: EraSectionGrouperService, useValue: eraSectionGrouper },
      { provide: PlayerRowButtonService, useValue: playerRowButton },
      TrophyAwardRuleDescriptionService,
    ],
  }).compile();
  return {
    service: moduleRef.get(TrophyDeepdiveService),
    databaseTimeout,
    entityComponents,
    trophyAwards,
    teamContext,
    playerContext,
    eraSectionGrouper,
    playerRowButton,
  };
}

export function trophyHeader(
  overrides: Partial<TrophyHeader> = {},
): TrophyHeader {
  return {
    id: 1,
    name: 'Chaos Cup',
    description: 'The team that wins after four matches.',
    competitionGroupId: 4,
    competitionGroupName: 'Major',
    leagueId: null,
    leagueName: null,
    awardRuleKind: 'direct_source',
    awardProcedure: 'Recorded by the source.',
    awardRuleTieCutoff: null,
    awardRuleThreshold: null,
    awardRuleMeasure: null,
    ...overrides,
  };
}

export function teamRecipient(
  overrides: Partial<TrophyRecipient> = {},
): TrophyRecipient {
  return {
    competitionName: 'Major Season 24',
    competitionStartDate: '2024-01-15',
    eraId: 20,
    eraName: 'Season 24 Era',
    eraStartDate: '2024-01-01',
    eraEndDate: null,
    teamId: 30,
    teamName: 'Reikland Reavers',
    playerId: null,
    playerName: null,
    playerPositionId: null,
    playerPositionName: null,
    playerIsStarPlayer: null,
    ...overrides,
  };
}

export function playerRecipient(
  overrides: Partial<TrophyRecipient> = {},
): TrophyRecipient {
  return {
    ...teamRecipient(),
    playerId: 40,
    playerName: 'Griff Oberwald',
    playerPositionId: 60,
    playerPositionName: 'Blitzer',
    playerIsStarPlayer: false,
    ...overrides,
  };
}

export function starRecipient(
  overrides: Partial<TrophyRecipient> = {},
): TrophyRecipient {
  return playerRecipient({
    playerId: 41,
    playerName: 'Morg N Thorg',
    playerPositionId: 61,
    playerPositionName: 'Morg N Thorg',
    playerIsStarPlayer: true,
    ...overrides,
  });
}

export function makeTrophies(
  header: TrophyHeader | undefined,
): MockProxy<TrophiesQueriesService> {
  const trophies = mock<TrophiesQueriesService>();
  trophies.findById.mockResolvedValue(header);
  trophies.findAwardRuleCuration.mockResolvedValue({
    includedActionTypes: [],
    includedConsequenceTypes: [],
    excludedActionTypes: [],
    excludedConsequenceTypes: [],
    eligiblePositions: [],
  });
  return trophies;
}

/**
 * `total` defaults to the seeded rows' own length — the ordinary under-cap
 * case. Over-cap tests pass a bigger `total` (the trophy really has more
 * awards than the capped query returns) so the exact remainder is assertable.
 */
export function makeAwards(
  recipients: TrophyRecipient[],
  total: number = recipients.length,
): MockProxy<TrophyAwardsQueriesService> {
  const trophyAwards = mock<TrophyAwardsQueriesService>();
  trophyAwards.countRecipients.mockResolvedValue(total);
  trophyAwards.listRecipients.mockResolvedValue(recipients);
  return trophyAwards;
}

/** The embed description of a successful resolve, split into lines. */
export function descriptionLines(result: unknown): string[] {
  const reply = result as { embeds: { description: string }[] };
  return defined(reply.embeds[0]).description.split('\n');
}
