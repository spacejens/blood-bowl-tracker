import { Injectable } from '@nestjs/common';

import { buildFactTree } from './fact-tree';
import type { FactNode } from './fact-tree.types';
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

/**
 * Wraps the pure `buildFactTree()` in a Nest provider so the assembled fact
 * tree can be supplied through DI (the `FACT_TREE` token). The many-arg
 * constructor is allowed: NestJS DI constructors are exempt from the max-params
 * rule.
 */
@Injectable()
export class FactTreeFactoryService {
  constructor(
    private readonly coachToplist: CoachToplistService,
    private readonly coachAverageToplist: CoachAverageToplistService,
    private readonly dateToplist: DateToplistFactsService,
    private readonly teamToplist: TeamToplistService,
    private readonly playerToplist: PlayerToplistService,
    private readonly playerSppInMatch: PlayerSppInMatchToplistService,
    private readonly teamSppInMatch: TeamSppInMatchToplistService,
    private readonly raceToplist: RaceToplistService,
    private readonly positionToplist: PositionToplistService,
    private readonly skillToplist: SkillToplistService,
    private readonly expensiveMistakes: ExpensiveMistakesToplistService,
    private readonly coachBountyToplist: CoachBountyToplistService,
    private readonly teamBountyToplist: TeamBountyToplistService,
    private readonly playerBountyToplist: PlayerBountyToplistService,
    private readonly coachesList: CoachesListService,
    private readonly erasList: ErasListService,
    private readonly competitionGroupsList: CompetitionGroupsListService,
    private readonly statsSummary: StatsSummaryFactsService,
    private readonly starPlayerToplist: StarPlayerToplistService,
    private readonly starPlayersList: StarPlayersListService,
    private readonly trophiesList: TrophiesListService,
    private readonly onThisDate: OnThisDateFactsService,
  ) {}

  build(): FactNode {
    return buildFactTree({
      coachToplist: this.coachToplist,
      coachAverageToplist: this.coachAverageToplist,
      dateToplist: this.dateToplist,
      teamToplist: this.teamToplist,
      playerToplist: this.playerToplist,
      playerSppInMatch: this.playerSppInMatch,
      teamSppInMatch: this.teamSppInMatch,
      raceToplist: this.raceToplist,
      positionToplist: this.positionToplist,
      skillToplist: this.skillToplist,
      expensiveMistakes: this.expensiveMistakes,
      coachBountyToplist: this.coachBountyToplist,
      teamBountyToplist: this.teamBountyToplist,
      playerBountyToplist: this.playerBountyToplist,
      coachesList: this.coachesList,
      erasList: this.erasList,
      competitionGroupsList: this.competitionGroupsList,
      statsSummary: this.statsSummary,
      starPlayerToplist: this.starPlayerToplist,
      starPlayersList: this.starPlayersList,
      trophiesList: this.trophiesList,
      onThisDate: this.onThisDate,
    });
  }
}
