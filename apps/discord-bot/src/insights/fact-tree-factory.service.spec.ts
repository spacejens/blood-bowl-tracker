import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { FactTreeFactoryService } from './fact-tree-factory.service';
import { FactTreeNavigationService } from './fact-tree-navigation.service';
import { CoachAverageToplistService } from './facts/coach-average-toplist.service';
import { CoachBountyToplistService } from './facts/coach-bounty-toplist.service';
import { CoachToplistService } from './facts/coach-toplist.service';
import { CoachesListService } from './facts/coaches-list.service';
import { CompetitionGroupsListService } from './facts/competition-groups-list.service';
import { DateToplistFactsService } from './facts/date-toplist.service';
import { ErasListService } from './facts/eras-list.service';
import { ExpensiveMistakesToplistService } from './facts/expensive-mistakes-toplist.service';
import { OnThisDateFactsService } from './facts/on-this-date.service';
import { PlayerBountyToplistService } from './facts/player-bounty-toplist.service';
import { PlayerSppInMatchToplistService } from './facts/player-spp-in-match-toplist.service';
import { PlayerToplistService } from './facts/player-toplist.service';
import { PositionToplistService } from './facts/position-toplist.service';
import { RaceToplistService } from './facts/race-toplist.service';
import { SkillToplistService } from './facts/skill-toplist.service';
import { StarPlayerToplistService } from './facts/star-player-toplist.service';
import { StarPlayersListService } from './facts/star-players-list.service';
import { StatsSummaryFactsService } from './facts/stats-summary.service';
import { TeamBountyToplistService } from './facts/team-bounty-toplist.service';
import { TeamSppInMatchToplistService } from './facts/team-spp-in-match-toplist.service';
import { TeamToplistService } from './facts/team-toplist.service';
import { TrophiesListService } from './facts/trophies-list.service';

describe('FactTreeFactoryService', () => {
  let factory: FactTreeFactoryService;
  let factTreeNavigation: FactTreeNavigationService;
  let coachToplist: MockProxy<CoachToplistService>;
  let coachAverageToplist: MockProxy<CoachAverageToplistService>;
  let teamToplist: MockProxy<TeamToplistService>;
  let playerToplist: MockProxy<PlayerToplistService>;
  let playerSppInMatch: MockProxy<PlayerSppInMatchToplistService>;
  let teamSppInMatch: MockProxy<TeamSppInMatchToplistService>;
  let raceToplist: MockProxy<RaceToplistService>;
  let positionToplist: MockProxy<PositionToplistService>;
  let skillToplist: MockProxy<SkillToplistService>;
  let expensiveMistakes: MockProxy<ExpensiveMistakesToplistService>;
  let coachBountyToplist: MockProxy<CoachBountyToplistService>;
  let teamBountyToplist: MockProxy<TeamBountyToplistService>;
  let playerBountyToplist: MockProxy<PlayerBountyToplistService>;
  let coachesList: MockProxy<CoachesListService>;
  let erasList: MockProxy<ErasListService>;
  let competitionGroupsList: MockProxy<CompetitionGroupsListService>;
  let statsSummary: MockProxy<StatsSummaryFactsService>;
  let starPlayerToplist: MockProxy<StarPlayerToplistService>;
  let starPlayersList: MockProxy<StarPlayersListService>;
  let trophiesList: MockProxy<TrophiesListService>;
  let onThisDate: MockProxy<OnThisDateFactsService>;
  let dateToplist: MockProxy<DateToplistFactsService>;

  beforeEach(async () => {
    coachToplist = mock<CoachToplistService>();
    coachAverageToplist = mock<CoachAverageToplistService>();
    teamToplist = mock<TeamToplistService>();
    playerToplist = mock<PlayerToplistService>();
    playerSppInMatch = mock<PlayerSppInMatchToplistService>();
    teamSppInMatch = mock<TeamSppInMatchToplistService>();
    raceToplist = mock<RaceToplistService>();
    positionToplist = mock<PositionToplistService>();
    skillToplist = mock<SkillToplistService>();
    expensiveMistakes = mock<ExpensiveMistakesToplistService>();
    coachBountyToplist = mock<CoachBountyToplistService>();
    teamBountyToplist = mock<TeamBountyToplistService>();
    playerBountyToplist = mock<PlayerBountyToplistService>();
    coachesList = mock<CoachesListService>();
    erasList = mock<ErasListService>();
    competitionGroupsList = mock<CompetitionGroupsListService>();
    statsSummary = mock<StatsSummaryFactsService>();
    starPlayerToplist = mock<StarPlayerToplistService>();
    starPlayersList = mock<StarPlayersListService>();
    trophiesList = mock<TrophiesListService>();
    onThisDate = mock<OnThisDateFactsService>();
    dateToplist = mock<DateToplistFactsService>();

    coachToplist.resolveMatchesPlayed.mockResolvedValue(
      'coach matches played toplist',
    );
    coachToplist.resolveTeams.mockResolvedValue('coach teams toplist');
    coachToplist.resolveCompetitionsPlayed.mockResolvedValue(
      'coach competitions played toplist',
    );
    coachToplist.resolveErasActive.mockResolvedValue(
      'coach eras active toplist',
    );

    const moduleRef = await Test.createTestingModule({
      providers: [
        FactTreeFactoryService,
        FactTreeNavigationService,
        { provide: CoachToplistService, useValue: coachToplist },
        { provide: CoachAverageToplistService, useValue: coachAverageToplist },
        { provide: TeamToplistService, useValue: teamToplist },
        { provide: PlayerToplistService, useValue: playerToplist },
        { provide: PlayerSppInMatchToplistService, useValue: playerSppInMatch },
        { provide: TeamSppInMatchToplistService, useValue: teamSppInMatch },
        { provide: RaceToplistService, useValue: raceToplist },
        { provide: PositionToplistService, useValue: positionToplist },
        { provide: SkillToplistService, useValue: skillToplist },
        {
          provide: ExpensiveMistakesToplistService,
          useValue: expensiveMistakes,
        },
        { provide: CoachBountyToplistService, useValue: coachBountyToplist },
        { provide: TeamBountyToplistService, useValue: teamBountyToplist },
        { provide: PlayerBountyToplistService, useValue: playerBountyToplist },
        { provide: CoachesListService, useValue: coachesList },
        { provide: ErasListService, useValue: erasList },
        {
          provide: CompetitionGroupsListService,
          useValue: competitionGroupsList,
        },
        { provide: StatsSummaryFactsService, useValue: statsSummary },
        { provide: StarPlayerToplistService, useValue: starPlayerToplist },
        { provide: StarPlayersListService, useValue: starPlayersList },
        { provide: TrophiesListService, useValue: trophiesList },
        { provide: OnThisDateFactsService, useValue: onThisDate },
        { provide: DateToplistFactsService, useValue: dateToplist },
      ],
    }).compile();
    factory = moduleRef.get(FactTreeFactoryService);
    factTreeNavigation = moduleRef.get(FactTreeNavigationService);
  });

  it('build() returns the fully assembled fact tree', () => {
    const tree = factory.build();
    // buildFactTree currently produces 143 leaves (see fact-tree.spec.ts).
    expect(factTreeNavigation.collectLeaves(tree)).toHaveLength(143);
  });

  it('wires its injected services into the tree so leaves call the right service', async () => {
    const leaf = factTreeNavigation.resolvePath(
      factory.build(),
      'coach.toplist.matches.played',
    );
    expect(leaf).toBeDefined();
    // resolvePath returns a FactNode; narrow to a leaf and resolve it.
    await (
      leaf as { resolve: (e?: number, c?: number) => Promise<unknown> }
    ).resolve();
    expect(coachToplist.resolveMatchesPlayed).toHaveBeenCalled();
  });

  it('threads CoachAverageToplistService into the tree so coach average leaves call it', async () => {
    coachAverageToplist.resolveAverageDeathsSufferedAscending.mockResolvedValue(
      'coach average deaths suffered toplist',
    );
    const leaf = factTreeNavigation.resolvePath(
      factory.build(),
      'coach.toplist.deaths.average.suffered.ascending',
    );
    expect(leaf).toBeDefined();
    await (
      leaf as { resolve: (e?: number, c?: number) => Promise<unknown> }
    ).resolve();
    expect(
      coachAverageToplist.resolveAverageDeathsSufferedAscending,
    ).toHaveBeenCalled();
  });

  it('threads CoachesListService into the tree so coach.list calls it', async () => {
    const leaf = factTreeNavigation.resolvePath(factory.build(), 'coach.list');
    expect(leaf).toBeDefined();
    await (
      leaf as { resolve: (e?: number, c?: number) => Promise<unknown> }
    ).resolve();
    expect(coachesList.resolve).toHaveBeenCalled();
  });

  it('threads StarPlayersListService into the tree so starPlayers.list calls it', async () => {
    const leaf = factTreeNavigation.resolvePath(
      factory.build(),
      'starPlayers.list',
    );
    expect(leaf).toBeDefined();
    await (
      leaf as { resolve: (e?: number, c?: number) => Promise<unknown> }
    ).resolve();
    expect(starPlayersList.resolve).toHaveBeenCalled();
  });

  it('threads StarPlayerToplistService into the tree so starPlayers.toplist.hires.total calls it', async () => {
    const leaf = factTreeNavigation.resolvePath(
      factory.build(),
      'starPlayers.toplist.hires.total',
    );
    expect(leaf).toBeDefined();
    await (
      leaf as { resolve: (e?: number, c?: number) => Promise<unknown> }
    ).resolve();
    expect(starPlayerToplist.resolveTotalHires).toHaveBeenCalled();
  });

  it('threads PositionToplistService into the tree so position.toplist.players calls it', async () => {
    const leaf = factTreeNavigation.resolvePath(
      factory.build(),
      'position.toplist.players',
    );
    expect(leaf).toBeDefined();
    await (
      leaf as { resolve: (e?: number, c?: number) => Promise<unknown> }
    ).resolve();
    expect(positionToplist.resolvePlayers).toHaveBeenCalled();
  });

  it('threads SkillToplistService into the tree so skill.toplist.players.any calls it', async () => {
    const leaf = factTreeNavigation.resolvePath(
      factory.build(),
      'skill.toplist.players.any',
    );
    expect(leaf).toBeDefined();
    await (
      leaf as { resolve: (e?: number, c?: number) => Promise<unknown> }
    ).resolve();
    expect(skillToplist.resolveAny).toHaveBeenCalled();
  });

  it('threads the bounty toplist services into the tree so bounty leaves call them', async () => {
    const tree = factory.build();
    for (const [path, resolver] of [
      ['coach.toplist.bounties.posted', coachBountyToplist.resolvePosted],
      ['team.toplist.bounties.claimed', teamBountyToplist.resolveClaimed],
      ['player.toplist.bounties.escaped', playerBountyToplist.resolveEscaped],
    ] as const) {
      const leaf = factTreeNavigation.resolvePath(tree, path);
      expect(leaf).toBeDefined();
      await (
        leaf as { resolve: (e?: number, c?: number) => Promise<unknown> }
      ).resolve();
      expect(resolver).toHaveBeenCalled();
    }
  });
});
