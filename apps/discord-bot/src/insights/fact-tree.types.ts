import type { InteractionReplyOptions } from 'discord.js';

import type { InsightFactScope } from '../shared/insight-fact-scope';
import type { CoachAverageToplistService } from './facts/coach-average-toplist.service';
import type { CoachBountyToplistService } from './facts/coach-bounty-toplist.service';
import type { CoachToplistService } from './facts/coach-toplist.service';
import type { CoachesListService } from './facts/coaches-list.service';
import type { CompetitionGroupsListService } from './facts/competition-groups-list.service';
import type { DateToplistFactsService } from './facts/date-toplist.service';
import type { ErasListService } from './facts/eras-list.service';
import type { ExpensiveMistakesToplistService } from './facts/expensive-mistakes-toplist.service';
import type { OnThisDateFactsService } from './facts/on-this-date.service';
import type { PlayerBountyToplistService } from './facts/player-bounty-toplist.service';
import type { PlayerSppInMatchToplistService } from './facts/player-spp-in-match-toplist.service';
import type { PlayerToplistService } from './facts/player-toplist.service';
import type { PositionToplistService } from './facts/position-toplist.service';
import type { RaceToplistService } from './facts/race-toplist.service';
import type { SkillToplistService } from './facts/skill-toplist.service';
import type { StarPlayerToplistService } from './facts/star-player-toplist.service';
import type { StarPlayersListService } from './facts/star-players-list.service';
import type { StatsSummaryFactsService } from './facts/stats-summary.service';
import type { TeamBountyToplistService } from './facts/team-bounty-toplist.service';
import type { TeamSppInMatchToplistService } from './facts/team-spp-in-match-toplist.service';
import type { TeamToplistService } from './facts/team-toplist.service';
import type { TrophiesListService } from './facts/trophies-list.service';

/** `buildFactTree`'s dependency bag: the fact services it wires into leaves. */
export interface FactTreeDeps {
  coachToplist: CoachToplistService;
  coachAverageToplist: CoachAverageToplistService;
  dateToplist: DateToplistFactsService;
  competitionGroupsList: CompetitionGroupsListService;
  teamToplist: TeamToplistService;
  playerToplist: PlayerToplistService;
  playerSppInMatch: PlayerSppInMatchToplistService;
  teamSppInMatch: TeamSppInMatchToplistService;
  raceToplist: RaceToplistService;
  positionToplist: PositionToplistService;
  skillToplist: SkillToplistService;
  expensiveMistakes: ExpensiveMistakesToplistService;
  coachBountyToplist: CoachBountyToplistService;
  teamBountyToplist: TeamBountyToplistService;
  playerBountyToplist: PlayerBountyToplistService;
  coachesList: CoachesListService;
  erasList: ErasListService;
  statsSummary: StatsSummaryFactsService;
  starPlayerToplist: StarPlayerToplistService;
  starPlayersList: StarPlayersListService;
  trophiesList: TrophiesListService;
  onThisDate: OnThisDateFactsService;
}

/** The fixed wording shown on a ranked toplist, whatever its scope or rows. */
export interface ToplistCopy {
  /** The flavorful embed title; the scope phrase is appended to it. */
  headline: string;
  /** One plain sentence or more saying what is ranked, shown above the rows. */
  description: string;
}

export interface FactLeaf {
  supportsLeague: boolean;
  supportsEra: boolean;
  supportsCompetition: boolean;
  supportsMatchCategory: boolean;
  /** Set on every ranked toplist, and only on those. */
  toplist?: ToplistCopy;
  resolve: (
    scope: InsightFactScope,
  ) => Promise<string | InteractionReplyOptions>;
}
export type FactNode = FactLeaf | { [segment: string]: FactNode };
