import type {
  TrophyHeader,
  TrophyRecipient,
} from '@blood-bowl-tracker/game-data-queries';
import {
  TrophiesQueriesService,
  TrophyAwardRuleDescriptionService,
  TrophyAwardsQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import {
  mockDatabaseTimeout,
  stubDatabaseTimeoutOnce,
} from '../../database-timeout-mock.test-helpers';
import { EntityComponentsService } from '../../entity-components.service';
import {
  buttonEmoji,
  entityComponentsMock,
  nullEntityComponents,
  type ObservableEntityComponents,
  realEntityComponents,
  stubEntityEmoji,
} from '../../entity-components-mock.test-helpers';
import {
  DEEPDIVE_TROPHY_NO_RECIPIENTS_MESSAGE,
  DEEPDIVE_TROPHY_NOT_FOUND_MESSAGE,
  DEEPDIVE_TROPHY_RECIPIENT_CONTEXT_TIMEOUT_MESSAGE,
  DEEPDIVE_TROPHY_RECIPIENT_LIST_TIMEOUT_MESSAGE,
  DEEPDIVE_TROPHY_RECIPIENTS_TIMEOUT_MESSAGE,
  DEEPDIVE_TROPHY_RULE_TIMEOUT_MESSAGE,
  DEEPDIVE_TROPHY_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { PlayerContextService } from '../../insights/player-context.service';
import { passthroughPlayerContext } from '../../insights/player-context-mock.test-helpers';
import { TeamContextService } from '../../insights/team-context.service';
import { passthroughTeamContext } from '../../insights/team-context-mock.test-helpers';
import { EraSectionGrouperService } from '../../shared/era-section-grouper.service';
import {
  cannedEraSectionGrouper,
  singleEraSectionGrouper,
} from '../../shared/era-section-grouper-mock.test-helpers';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import {
  COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX,
  LEAGUE_BUTTON_CUSTOM_ID_PREFIX,
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
  TROPHY_BUTTON_CUSTOM_ID_PREFIX,
} from '../button-custom-ids';
import { PlayerRowButtonService } from '../player-row-button.service';
import { makePlayerRowButton } from './team-deepdive.test-helpers';
import { TrophyDeepdiveService } from './trophy-deepdive.service';

interface MakeServiceOptions {
  trophies: MockProxy<TrophiesQueriesService>;
  trophyAwards: MockProxy<TrophyAwardsQueriesService>;
  databaseTimeout?: MockProxy<DatabaseTimeoutService>;
  entityComponents?: ObservableEntityComponents;
  teamContext?: MockProxy<TeamContextService>;
  playerContext?: MockProxy<PlayerContextService>;
  eraSectionGrouper?: MockProxy<EraSectionGrouperService>;
  playerRowButton?: MockProxy<PlayerRowButtonService>;
}

async function makeService({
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

function trophyHeader(overrides: Partial<TrophyHeader> = {}): TrophyHeader {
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

function teamRecipient(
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

function playerRecipient(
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

function starRecipient(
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

function makeTrophies(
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
function makeAwards(
  recipients: TrophyRecipient[],
  total: number = recipients.length,
): MockProxy<TrophyAwardsQueriesService> {
  const trophyAwards = mock<TrophyAwardsQueriesService>();
  trophyAwards.countRecipients.mockResolvedValue(total);
  trophyAwards.listRecipients.mockResolvedValue(recipients);
  return trophyAwards;
}

/** The embed description of a successful resolve, split into lines. */
function descriptionLines(result: unknown): string[] {
  const reply = result as { embeds: { description: string }[] };
  return reply.embeds[0].description.split('\n');
}

describe('TrophyDeepdiveService', () => {
  it('returns the not-found message when the trophy does not exist', async () => {
    const { service } = await makeService({
      trophies: makeTrophies(undefined),
      trophyAwards: makeAwards([]),
    });

    await expect(service.resolve(999)).resolves.toBe(
      DEEPDIVE_TROPHY_NOT_FOUND_MESSAGE,
    );
  });

  it('returns the trophy timeout message when the header lookup times out', async () => {
    const databaseTimeout = mockDatabaseTimeout();
    stubDatabaseTimeoutOnce(databaseTimeout);
    const { service } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([]),
      databaseTimeout,
    });

    await expect(service.resolve(1)).resolves.toBe(
      DEEPDIVE_TROPHY_TIMEOUT_MESSAGE,
    );
  });

  it('returns the award-rule timeout message when the award rule lookup times out', async () => {
    const databaseTimeout = mockDatabaseTimeout();
    // A computed award rule reads its event types right after the header.
    databaseTimeout.run.mockImplementationOnce(async (work) => work);
    stubDatabaseTimeoutOnce(databaseTimeout);
    const { service } = await makeService({
      trophies: makeTrophies(trophyHeader({ awardRuleKind: 'max_count' })),
      trophyAwards: makeAwards([]),
      databaseTimeout,
    });

    await expect(service.resolve(1)).resolves.toBe(
      DEEPDIVE_TROPHY_RULE_TIMEOUT_MESSAGE,
    );
  });

  it('returns the recipients timeout message when the recipient count times out', async () => {
    const databaseTimeout = mockDatabaseTimeout();
    // trophyHeader()'s default awardRuleKind ('direct_source') skips the
    // award rule's event-type query entirely, so the header is the only
    // pass-through run() before the second run() (the count) times out —
    // the list query is never reached.
    databaseTimeout.run.mockImplementationOnce(async (work) => work);
    stubDatabaseTimeoutOnce(databaseTimeout);
    const { service, trophyAwards } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([]),
      databaseTimeout,
    });

    await expect(service.resolve(1)).resolves.toBe(
      DEEPDIVE_TROPHY_RECIPIENTS_TIMEOUT_MESSAGE,
    );
    expect(trophyAwards.listRecipients).not.toHaveBeenCalled();
  });

  it('returns the recipients timeout message when the recipient list times out', async () => {
    const databaseTimeout = mockDatabaseTimeout();
    // trophyHeader()'s default awardRuleKind ('direct_source') skips the
    // award rule's event-type query entirely, so the header and the count
    // pass through; the third run() (the list of recipients) times out.
    databaseTimeout.run.mockImplementationOnce(async (work) => work);
    databaseTimeout.run.mockImplementationOnce(async (work) => work);
    stubDatabaseTimeoutOnce(databaseTimeout);
    const { service } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([teamRecipient()]),
      databaseTimeout,
    });

    await expect(service.resolve(1)).resolves.toBe(
      DEEPDIVE_TROPHY_RECIPIENT_LIST_TIMEOUT_MESSAGE,
    );
  });

  it('renders the header lines and a team recipient, titled with the trophy name', async () => {
    const { service } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([teamRecipient()]),
    });

    const result = await service.resolve(1);

    const reply = result as { embeds: { title: string }[] };
    expect(reply.embeds[0].title).toBe(
      `${stubEntityEmoji(TROPHY_BUTTON_CUSTOM_ID_PREFIX)} Chaos Cup`,
    );
    expect(descriptionLines(result)).toEqual([
      'Awarded for: Major',
      'Description: The team that wins after four matches.',
      'How it is awarded: Recorded by the source.',
      '',
      'Season 24 Era (2024-01-01 – present) recipients:',
      'Major Season 24: Reikland Reavers',
    ]);
  });

  it('omits the description line when the trophy has no description', async () => {
    const { service } = await makeService({
      trophies: makeTrophies(trophyHeader({ description: null })),
      trophyAwards: makeAwards([teamRecipient()]),
    });

    const lines = descriptionLines(await service.resolve(1));

    expect(lines).toEqual([
      'Awarded for: Major',
      'How it is awarded: Recorded by the source.',
      '',
      'Season 24 Era (2024-01-01 – present) recipients:',
      'Major Season 24: Reikland Reavers',
    ]);
  });

  it('renders a player recipient as "<competition>: <player><context>"', async () => {
    const { service } = await makeService({
      trophies: makeTrophies(trophyHeader({ name: 'Most Violent Player' })),
      trophyAwards: makeAwards([playerRecipient()]),
      playerContext: passthroughPlayerContext(
        ' (Blitzer, Reikland Reavers, Human, Ariel Fenwick)',
      ),
    });

    const lines = descriptionLines(await service.resolve(1));

    expect(lines).toContain(
      'Major Season 24: Griff Oberwald (Blitzer, Reikland Reavers, Human, Ariel Fenwick)',
    );
  });

  it("decorates a team recipient with the team's race and coach context", async () => {
    const { service, teamContext } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([teamRecipient()]),
      teamContext: passthroughTeamContext(' (Human, Ariel Fenwick)'),
    });

    const lines = descriptionLines(await service.resolve(1));

    expect(lines).toContain(
      'Major Season 24: Reikland Reavers (Human, Ariel Fenwick)',
    );
    expect(teamContext.attachSuffixes).toHaveBeenCalledWith(
      [teamRecipient()],
      expect.any(Function) as (row: unknown) => number,
      { includeRace: true, includeCoach: true },
    );
  });

  it("decorates a player recipient with the player's position, team, race and coach context, leaving the era to the section heading", async () => {
    const { service, playerContext } = await makeService({
      trophies: makeTrophies(trophyHeader({ name: 'Most Violent Player' })),
      trophyAwards: makeAwards([playerRecipient()]),
    });

    await service.resolve(1);

    expect(playerContext.attachSuffixes).toHaveBeenCalledWith(
      [playerRecipient()],
      expect.any(Function) as (row: unknown) => number,
      {
        includePosition: true,
        includeTeam: true,
        includeRace: true,
        includeEra: false,
        includeCoach: true,
      },
    );
  });

  it('only decorates team recipients through the team context lookup, and player recipients through the player context lookup', async () => {
    const { service, teamContext, playerContext } = await makeService({
      trophies: makeTrophies(trophyHeader({ name: 'Most Violent Player' })),
      trophyAwards: makeAwards([playerRecipient()]),
    });

    await service.resolve(1);

    expect(teamContext.attachSuffixes).toHaveBeenCalledWith(
      [],
      expect.any(Function) as (row: unknown) => number,
      { includeRace: true, includeCoach: true },
    );
    expect(playerContext.attachSuffixes).toHaveBeenCalledWith(
      [playerRecipient()],
      expect.any(Function) as (row: unknown) => number,
      expect.anything(),
    );
  });

  it('returns the recipient context timeout message when the team/player context lookup times out', async () => {
    const databaseTimeout = mockDatabaseTimeout();
    // trophyHeader()'s default awardRuleKind ('direct_source') skips the
    // award rule's event-type query entirely, so the header, count and list
    // pass through; the fourth run() (the team/player context lookup)
    // times out.
    databaseTimeout.run.mockImplementationOnce(async (work) => work);
    databaseTimeout.run.mockImplementationOnce(async (work) => work);
    databaseTimeout.run.mockImplementationOnce(async (work) => work);
    stubDatabaseTimeoutOnce(databaseTimeout);
    const { service } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([teamRecipient()]),
      databaseTimeout,
    });

    await expect(service.resolve(1)).resolves.toBe(
      DEEPDIVE_TROPHY_RECIPIENT_CONTEXT_TIMEOUT_MESSAGE,
    );
  });

  it('fetches exactly the recipients it shows and counts the rest separately', async () => {
    const { service, trophyAwards } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([teamRecipient()]),
    });

    await service.resolve(1);

    expect(trophyAwards.listRecipients).toHaveBeenCalledWith(1, 30);
    expect(trophyAwards.countRecipients).toHaveBeenCalledWith(1);
  });

  it('shows the placeholder line when the recipient count is zero', async () => {
    const { service, trophyAwards } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([], 0),
    });

    const lines = descriptionLines(await service.resolve(1));

    expect(lines).toContain(DEEPDIVE_TROPHY_NO_RECIPIENTS_MESSAGE);
    expect(trophyAwards.listRecipients).not.toHaveBeenCalled();
  });

  it('does not call the recipient list query when the count is zero', async () => {
    const { service, trophyAwards } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([], 0),
    });

    const lines = descriptionLines(await service.resolve(1));

    expect(lines).toContain(DEEPDIVE_TROPHY_NO_RECIPIENTS_MESSAGE);
    expect(trophyAwards.listRecipients).not.toHaveBeenCalled();
  });

  it('does not call the recipient context lookup when the count is zero, even if that call would time out', async () => {
    const databaseTimeout = mockDatabaseTimeout();
    // The header, the award rule's event types and the count pass through; a
    // fourth run() is stubbed to time out so the test would fail if the
    // context lookup were still reached.
    databaseTimeout.run.mockImplementationOnce(async (work) => work);
    databaseTimeout.run.mockImplementationOnce(async (work) => work);
    databaseTimeout.run.mockImplementationOnce(async (work) => work);
    stubDatabaseTimeoutOnce(databaseTimeout);
    const { service, teamContext, playerContext } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([], 0),
      databaseTimeout,
    });

    const lines = descriptionLines(await service.resolve(1));

    expect(lines).toContain(DEEPDIVE_TROPHY_NO_RECIPIENTS_MESSAGE);
    expect(teamContext.attachSuffixes).not.toHaveBeenCalled();
    expect(playerContext.attachSuffixes).not.toHaveBeenCalled();
  });

  it('offers only the competition-group drill-up when there are no recipients', async () => {
    const { service, entityComponents } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([], 0),
      entityComponents: await realEntityComponents(),
    });

    const result = (await service.resolve(1)) as unknown as {
      components: { components: unknown[] }[];
    };

    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      {
        customIdPrefix: COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '4',
        label: 'Major',
      },
    ]);
    expect(result.components[0].components).toEqual([
      {
        type: 2,
        style: expect.any(Number) as number,
        label: 'Major',
        custom_id: `${COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX}4`,
        emoji: buttonEmoji(
          entityComponents,
          COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX,
        ),
      },
    ]);
  });

  it('notes the exact number of recipients beyond the 30-row cap', async () => {
    // The capped query returns 30 rows; the trophy really has 35 awards, so
    // the note must read 5 — not the "1" a limit+1 sentinel could ever prove.
    const recipients = Array.from({ length: 30 }, (_, index) =>
      teamRecipient({
        competitionName: `Season ${index + 1}`,
        teamId: index + 1,
        teamName: `Team ${index + 1}`,
      }),
    );
    const { service } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards(recipients, 35),
    });

    const lines = descriptionLines(await service.resolve(1));

    expect(lines).toContain('Season 30: Team 30');
    expect(lines[lines.length - 1]).toBe('…and 5 more not shown.');
  });

  it('groups a remainder of a thousand or more in the overflow line', async () => {
    const recipients = Array.from({ length: 30 }, (unused, index) =>
      teamRecipient({
        competitionName: `Season ${index + 1}`,
        teamId: index + 1,
        teamName: `Team ${index + 1}`,
      }),
    );
    const { service } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards(recipients, 1234 + 30),
    });

    const lines = descriptionLines(await service.resolve(1));

    expect(lines[lines.length - 1]).toBe('…and 1,234 more not shown.');
  });

  it('adds no overflow line when the recipients fit under the cap', async () => {
    // Two rows, and the count agrees there are only two — no remainder.
    const { service } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([
        teamRecipient(),
        teamRecipient({ teamId: 31 }),
      ]),
    });

    const lines = descriptionLines(await service.resolve(1));

    expect(lines).not.toContainEqual(
      expect.stringContaining('more not shown.'),
    );
  });

  it('builds a team drill-down button per team-trophy recipient', async () => {
    // EntityComponentsService's own dedupe/cap/chunk/select logic is covered by
    // entity-components.service.spec.ts; this asserts the buttons for the
    // entries this service composes.
    const { service, entityComponents } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([teamRecipient()]),
      entityComponents: await realEntityComponents(),
    });

    const result = (await service.resolve(1)) as unknown as {
      components: { components: unknown[] }[];
    };

    expect(result.components[0].components).toEqual([
      {
        type: 2,
        style: expect.any(Number) as number,
        label: 'Reikland Reavers',
        custom_id: `${TEAM_BUTTON_CUSTOM_ID_PREFIX}30`,
        emoji: buttonEmoji(entityComponents, TEAM_BUTTON_CUSTOM_ID_PREFIX),
      },
      {
        type: 2,
        style: expect.any(Number) as number,
        label: 'Major',
        custom_id: `${COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX}4`,
        emoji: buttonEmoji(
          entityComponents,
          COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX,
        ),
      },
    ]);
  });

  it('builds a player drill-down button per player-trophy recipient', async () => {
    const playerRowButton = makePlayerRowButton();
    playerRowButton.buildPlayerRowButton.mockReturnValue({
      customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
      entityId: '40',
      label: 'Griff Oberwald',
    });
    const { service, entityComponents } = await makeService({
      trophies: makeTrophies(trophyHeader({ name: 'Most Violent Player' })),
      trophyAwards: makeAwards([playerRecipient()]),
      entityComponents: await realEntityComponents(),
      playerRowButton,
    });

    const result = (await service.resolve(1)) as unknown as {
      components: { components: unknown[] }[];
    };

    expect(result.components[0].components).toEqual([
      {
        type: 2,
        style: expect.any(Number) as number,
        label: 'Griff Oberwald',
        custom_id: `${PLAYER_BUTTON_CUSTOM_ID_PREFIX}40`,
        emoji: buttonEmoji(entityComponents, PLAYER_BUTTON_CUSTOM_ID_PREFIX),
      },
      {
        type: 2,
        style: expect.any(Number) as number,
        label: 'Major',
        custom_id: `${COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX}4`,
        emoji: buttonEmoji(
          entityComponents,
          COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX,
        ),
      },
    ]);
    expect(playerRowButton.buildPlayerRowButton).toHaveBeenCalledWith({
      playerId: 40,
      playerName: 'Griff Oberwald',
      positionId: 60,
      positionName: 'Blitzer',
      isStarPlayer: false,
    });
  });

  it('routes a star-player recipient to the star player deepdive instead of the per-team player deepdive', async () => {
    const playerRowButton = makePlayerRowButton();
    playerRowButton.buildPlayerRowButton.mockReturnValue({
      customIdPrefix: STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX,
      entityId: '61',
      label: 'Morg N Thorg',
    });
    const { service, entityComponents } = await makeService({
      trophies: makeTrophies(trophyHeader({ name: 'Most Violent Player' })),
      trophyAwards: makeAwards([starRecipient()]),
      entityComponents: await realEntityComponents(),
      playerRowButton,
    });

    const result = (await service.resolve(1)) as unknown as {
      components: { components: unknown[] }[];
    };

    expect(result.components[0].components).toContainEqual({
      type: 2,
      style: expect.any(Number) as number,
      label: 'Morg N Thorg',
      custom_id: `${STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX}61`,
      emoji: buttonEmoji(entityComponents, STAR_PLAYER_BUTTON_CUSTOM_ID_PREFIX),
    });
    expect(playerRowButton.buildPlayerRowButton).toHaveBeenCalledWith({
      playerId: 41,
      playerName: 'Morg N Thorg',
      positionId: 61,
      positionName: 'Morg N Thorg',
      isStarPlayer: true,
    });
  });

  it('offers a drill-up button to the competition group after the recipients', async () => {
    const trophies = mock<TrophiesQueriesService>();
    trophies.findById.mockResolvedValue(trophyHeader());
    trophies.findAwardRuleCuration.mockResolvedValue({
      includedActionTypes: [],
      includedConsequenceTypes: [],
      excludedActionTypes: [],
      excludedConsequenceTypes: [],
      eligiblePositions: [],
    });
    const trophyAwards = mock<TrophyAwardsQueriesService>();
    trophyAwards.countRecipients.mockResolvedValue(1);
    trophyAwards.listRecipients.mockResolvedValue([teamRecipient()]);
    const { service, entityComponents } = await makeService({
      trophies,
      trophyAwards,
      entityComponents: await realEntityComponents(),
    });

    await service.resolve(1);

    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      {
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '30',
        label: 'Reikland Reavers',
      },
      {
        customIdPrefix: COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '4',
        label: 'Major',
      },
    ]);
  });

  it('names the league and drills up to it for a league-scoped trophy', async () => {
    const trophies = mock<TrophiesQueriesService>();
    trophies.findById.mockResolvedValue({
      id: 3,
      name: 'Legendary Player',
      description: null,
      competitionGroupId: null,
      competitionGroupName: null,
      leagueId: 7,
      leagueName: 'tLoEG',
      awardRuleKind: 'direct_source',
      awardProcedure: 'Recorded by the source.',
      awardRuleTieCutoff: null,
      awardRuleThreshold: null,
      awardRuleMeasure: null,
    });
    trophies.findAwardRuleCuration.mockResolvedValue({
      includedActionTypes: [],
      includedConsequenceTypes: [],
      excludedActionTypes: [],
      excludedConsequenceTypes: [],
      eligiblePositions: [],
    });
    const trophyAwards = mock<TrophyAwardsQueriesService>();
    trophyAwards.countRecipients.mockResolvedValue(0);
    const { service, entityComponents } = await makeService({
      trophies,
      trophyAwards,
      entityComponents: await realEntityComponents(),
    });

    const reply = await service.resolve(3);

    const description = (reply as { embeds: { description: string }[] })
      .embeds[0].description;
    expect(description).toContain('Awarded for: tLoEG');
    expect(entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      {
        customIdPrefix: LEAGUE_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '7',
        label: 'tLoEG',
      },
    ]);
  });

  it('appends the component overflow note to the description', async () => {
    const entityComponents = entityComponentsMock();
    entityComponents.buildEntityComponents.mockReturnValue({
      components: [],
      overflowNote: '…and 3 more without a link.',
    });
    const { service } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([teamRecipient()]),
      entityComponents,
    });

    const lines = descriptionLines(await service.resolve(1));

    expect(lines[lines.length - 1]).toBe('…and 3 more without a link.');
  });

  it("heads each era section with the era name and lists that era's recipients under it", async () => {
    const newer = teamRecipient({
      competitionName: 'Major Season 24',
      teamId: 30,
      teamName: 'Reikland Reavers',
      eraId: 20,
      eraName: 'Season 24 Era',
    });
    const older = teamRecipient({
      competitionName: 'Major Season 23',
      teamId: 31,
      teamName: 'Gouged Eye',
      eraId: 19,
      eraName: 'Season 23 Era',
      eraStartDate: '2023-01-01',
      eraEndDate: '2023-12-31',
    });
    const { service, eraSectionGrouper } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([newer, older]),
      eraSectionGrouper: cannedEraSectionGrouper([
        {
          eraHeading: 'Season 24 Era (2024-01-01 – present)',
          rows: [newer],
        },
        {
          eraHeading: 'Season 23 Era (2023-01-01 – 2023-12-31)',
          rows: [older],
        },
      ]),
    });

    const lines = descriptionLines(await service.resolve(1));

    expect(eraSectionGrouper.group).toHaveBeenCalledWith([newer, older]);
    expect(lines).toEqual([
      'Awarded for: Major',
      'Description: The team that wins after four matches.',
      'How it is awarded: Recorded by the source.',
      '',
      'Season 24 Era (2024-01-01 – present) recipients:',
      'Major Season 24: Reikland Reavers',
      '',
      'Season 23 Era (2023-01-01 – 2023-12-31) recipients:',
      'Major Season 23: Gouged Eye',
    ]);
  });

  it('shows no era heading at all when the trophy has never been awarded', async () => {
    const { service, eraSectionGrouper } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([], 0),
    });

    const lines = descriptionLines(await service.resolve(1));

    expect(lines).toEqual([
      'Awarded for: Major',
      'Description: The team that wins after four matches.',
      'How it is awarded: Recorded by the source.',
      '',
      DEEPDIVE_TROPHY_NO_RECIPIENTS_MESSAGE,
    ]);
    expect(eraSectionGrouper.group).not.toHaveBeenCalled();
  });

  it('renders the award rule sentence in the header, generated by the real formatter from the award rule', async () => {
    // Uses a real TrophyAwardRuleDescriptionService (see makeService) so this
    // proves the actual generated wording reaches the embed, not a mock's
    // canned string. The expected sentence matches the "single-type count
    // rule" case in trophy-award-rule-description.service.spec.ts.
    const trophies = mock<TrophiesQueriesService>();
    const trophyAwards = mock<TrophyAwardsQueriesService>();
    trophies.findById.mockResolvedValue(
      trophyHeader({
        awardRuleKind: 'max_count',
        awardProcedure: null,
        awardRuleTieCutoff: 4,
      }),
    );
    trophies.findAwardRuleCuration.mockResolvedValue({
      includedActionTypes: ['touchdown'],
      includedConsequenceTypes: [],
      excludedActionTypes: [],
      excludedConsequenceTypes: [],
      eligiblePositions: [],
    });
    trophyAwards.countRecipients.mockResolvedValue(0);
    const { service } = await makeService({
      trophies,
      trophyAwards,
    });

    const reply = await service.resolve(1);

    expect(JSON.stringify(reply)).toContain(
      'Awarded automatically to the player with the most touchdown events ' +
        'in the competition, shared by up to 4 tied players and not ' +
        'awarded if more tie.',
    );
  });

  it('renders a compound award rule (Top Fouler) as the AND it actually is', async () => {
    // Uses a real TrophyAwardRuleDescriptionService (see makeService) so this
    // proves the embed shows the corrected AND wording, not a flat list of
    // unrelated event types. Matches the "compound count rule" case in
    // trophy-award-rule-description.service.spec.ts.
    const trophies = mock<TrophiesQueriesService>();
    const trophyAwards = mock<TrophyAwardsQueriesService>();
    trophies.findById.mockResolvedValue(
      trophyHeader({
        awardRuleKind: 'max_count',
        awardProcedure: null,
        awardRuleTieCutoff: 4,
      }),
    );
    trophies.findAwardRuleCuration.mockResolvedValue({
      includedActionTypes: ['foul'],
      includedConsequenceTypes: ['casualty', 'badly hurt'],
      excludedActionTypes: [],
      excludedConsequenceTypes: [],
      eligiblePositions: [],
    });
    trophyAwards.countRecipients.mockResolvedValue(0);
    const { service } = await makeService({
      trophies,
      trophyAwards,
    });

    const reply = await service.resolve(1);

    expect(JSON.stringify(reply)).toContain(
      'Awarded automatically to the player with the most foul events that ' +
        'caused a casualty or badly hurt consequence in the competition, ' +
        'shared by up to 4 tied players and not awarded if more tie.',
    );
  });

  it("names a position-restricted rule's eligible positions (Bierhallenführer)", async () => {
    // The restriction is the whole point of this trophy's rule: without it
    // the embed would promise the competition's top scorer of Star Player
    // Points, while the rule only ever considers the Ogre positions.
    const trophies = mock<TrophiesQueriesService>();
    const trophyAwards = mock<TrophyAwardsQueriesService>();
    trophies.findById.mockResolvedValue(
      trophyHeader({
        awardRuleKind: 'max_spp_sum',
        awardProcedure: null,
        awardRuleTieCutoff: 4,
      }),
    );
    trophies.findAwardRuleCuration.mockResolvedValue({
      includedActionTypes: [],
      includedConsequenceTypes: [],
      excludedActionTypes: [],
      excludedConsequenceTypes: [],
      eligiblePositions: ['Ogre Blocker', 'Ogre Runt Punter'],
    });
    trophyAwards.countRecipients.mockResolvedValue(0);
    const { service } = await makeService({ trophies, trophyAwards });

    const reply = await service.resolve(1);

    expect(JSON.stringify(reply)).toContain(
      'Awarded automatically to the player with the most Star Player Points ' +
        'in the competition, among players in the Ogre Blocker and Ogre ' +
        'Runt Punter positions, shared by up to 4 tied players and not ' +
        'awarded if more tie.',
    );
  });

  it('heads an ongoing era section with the era dated as still running', async () => {
    const { service } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([teamRecipient()], 1),
      eraSectionGrouper: cannedEraSectionGrouper([
        {
          eraHeading: 'BB2020 (2020-01-01 – present)',
          rows: [teamRecipient()],
        },
      ]),
    });

    const result = await service.resolve(1);

    expect(
      (result as { embeds: { description: string }[] }).embeds[0].description,
    ).toContain('BB2020 (2020-01-01 – present) recipients:');
  });
  describe.each(['direct_source', 'manual'] as const)(
    'a %s award rule',
    (awardRuleKind) => {
      it('never reads the curated event types', async () => {
        const trophies = makeTrophies(trophyHeader({ awardRuleKind }));
        const { service } = await makeService({
          trophies,
          trophyAwards: makeAwards([teamRecipient()]),
        });

        await service.resolve(1);

        expect(trophies.findAwardRuleCuration).not.toHaveBeenCalled();
      });

      it('omits the award rule line when no procedure was recorded', async () => {
        const { service } = await makeService({
          trophies: makeTrophies(
            trophyHeader({ awardRuleKind, awardProcedure: null }),
          ),
          trophyAwards: makeAwards([teamRecipient()]),
        });

        expect(descriptionLines(await service.resolve(1))).toEqual([
          'Awarded for: Major',
          'Description: The team that wins after four matches.',
          '',
          'Season 24 Era (2024-01-01 – present) recipients:',
          'Major Season 24: Reikland Reavers',
        ]);
      });
    },
  );

  it('includes the button rows only when there are buttons to show', async () => {
    const withButtons = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([teamRecipient()]),
      entityComponents: await realEntityComponents(),
    });
    const withoutButtons = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([teamRecipient()]),
      entityComponents: nullEntityComponents(),
    });

    expect(await withButtons.service.resolve(1)).toHaveProperty('components');
    expect(await withoutButtons.service.resolve(1)).not.toHaveProperty(
      'components',
    );
  });

  it('sends each lookup only its own kind of recipient when both kinds are listed', async () => {
    const { service, teamContext, playerContext } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([teamRecipient(), playerRecipient()]),
    });

    await service.resolve(1);

    expect(teamContext.attachSuffixes).toHaveBeenCalledWith(
      [teamRecipient()],
      expect.any(Function) as (row: unknown) => number,
      expect.anything(),
    );
    expect(playerContext.attachSuffixes).toHaveBeenCalledWith(
      [playerRecipient()],
      expect.any(Function) as (row: unknown) => number,
      expect.anything(),
    );
  });

  it('leaves recipient names bare when the context lookups gave no suffix', async () => {
    const teamContext = mock<TeamContextService>();
    teamContext.attachSuffixes.mockImplementation(
      (rows: unknown[]) =>
        Promise.resolve(rows.map((row) => ({ ...(row as object) }))) as never,
    );
    const playerContext = mock<PlayerContextService>();
    playerContext.attachSuffixes.mockImplementation(
      (rows: unknown[]) =>
        Promise.resolve(rows.map((row) => ({ ...(row as object) }))) as never,
    );
    const { service } = await makeService({
      trophies: makeTrophies(trophyHeader()),
      trophyAwards: makeAwards([teamRecipient(), playerRecipient()]),
      teamContext,
      playerContext,
    });

    const lines = descriptionLines(await service.resolve(1));

    expect(lines).toContain('Major Season 24: Reikland Reavers');
    expect(lines).toContain('Major Season 24: Griff Oberwald');
  });

  it.each([
    ['playerId', { playerId: null }],
    ['playerName', { playerName: null }],
  ] as const)(
    'treats a recipient missing only its %s as a team recipient',
    async (_field, missing) => {
      const { service, playerRowButton } = await makeService({
        trophies: makeTrophies(trophyHeader()),
        trophyAwards: makeAwards([playerRecipient(missing)]),
        teamContext: passthroughTeamContext(' (Human, Ariel)'),
        playerContext: passthroughPlayerContext(' (Blitzer)'),
      });

      const lines = descriptionLines(await service.resolve(1));

      expect(lines).toContain(
        'Major Season 24: Reikland Reavers (Human, Ariel)',
      );
      expect(playerRowButton.buildPlayerRowButton).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['playerPositionId', { playerPositionId: null }],
    ['playerPositionName', { playerPositionName: null }],
    ['playerIsStarPlayer', { playerIsStarPlayer: null }],
  ] as const)(
    'offers no player button for a player recipient missing only its %s',
    async (_field, missing) => {
      const { service, playerRowButton } = await makeService({
        trophies: makeTrophies(trophyHeader()),
        trophyAwards: makeAwards([playerRecipient(missing)]),
      });

      await service.resolve(1);

      expect(playerRowButton.buildPlayerRowButton).not.toHaveBeenCalled();
    },
  );

  it('labels the drill-up button with nothing when the scope has no name', async () => {
    const group = await makeService({
      trophies: makeTrophies(trophyHeader({ competitionGroupName: null })),
      trophyAwards: makeAwards([]),
      entityComponents: await realEntityComponents(),
    });
    const league = await makeService({
      trophies: makeTrophies(
        trophyHeader({
          competitionGroupId: null,
          competitionGroupName: null,
          leagueId: 7,
          leagueName: null,
        }),
      ),
      trophyAwards: makeAwards([]),
      entityComponents: await realEntityComponents(),
    });

    await group.service.resolve(1);
    await league.service.resolve(1);

    expect(group.entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      {
        customIdPrefix: COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '4',
        label: '',
      },
    ]);
    expect(league.entityComponents.buildEntityComponents).toHaveBeenCalledWith([
      {
        customIdPrefix: LEAGUE_BUTTON_CUSTOM_ID_PREFIX,
        entityId: '7',
        label: '',
      },
    ]);
  });
});
