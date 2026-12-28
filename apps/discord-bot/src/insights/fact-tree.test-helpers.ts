import { mock } from 'vitest-mock-extended';

import type { FactTreeDeps } from './fact-tree.types';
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

export function stubFactTreeDeps(): FactTreeDeps {
  const coachToplist = mock<CoachToplistService>();
  const coachAverageToplist = mock<CoachAverageToplistService>();
  coachToplist.resolveMatchesPlayed.mockResolvedValue('coach matches played');
  coachToplist.resolveMatchesWon.mockResolvedValue('coach matches won');
  coachToplist.resolveMatchesLost.mockResolvedValue('coach matches lost');
  coachToplist.resolveMatchesDrawn.mockResolvedValue('coach matches drawn');
  coachToplist.resolveTeams.mockResolvedValue('coach teams');
  coachToplist.resolveCompetitionsPlayed.mockResolvedValue(
    'coach competitions played',
  );
  coachToplist.resolveErasActive.mockResolvedValue('coach eras active');
  coachToplist.resolveFoulsCommitted.mockResolvedValue('coach fouls committed');
  coachToplist.resolveFoulsSuffered.mockResolvedValue('coach fouls suffered');
  coachToplist.resolveTimesSentOff.mockResolvedValue('coach times sent off');
  coachToplist.resolveTouchdownsScored.mockResolvedValue(
    'coach touchdowns scored',
  );
  coachToplist.resolveCompletions.mockResolvedValue('coach completions');
  coachToplist.resolveInterceptions.mockResolvedValue('coach interceptions');
  coachToplist.resolveDeflections.mockResolvedValue('coach deflections');
  coachToplist.resolveCasualtiesCaused.mockResolvedValue(
    'coach casualties caused',
  );
  coachToplist.resolveSeriousInjuriesCaused.mockResolvedValue(
    'coach serious injuries caused',
  );
  coachToplist.resolveLastingInjuriesCaused.mockResolvedValue(
    'coach lasting injuries caused',
  );
  coachToplist.resolveDeathsCaused.mockResolvedValue('coach deaths caused');
  coachToplist.resolveCasualtiesSuffered.mockResolvedValue(
    'coach casualties suffered',
  );
  coachToplist.resolveSeriousInjuriesSuffered.mockResolvedValue(
    'coach serious injuries suffered',
  );
  coachToplist.resolveLastingInjuriesSuffered.mockResolvedValue(
    'coach lasting injuries suffered',
  );
  coachToplist.resolveDeathsSuffered.mockResolvedValue('coach deaths suffered');
  coachToplist.resolveTrophiesWon.mockResolvedValue('coach trophies won');
  coachToplist.resolveTimeBetweenMatchesDescending.mockResolvedValue(
    'coach longest time between matches',
  );
  coachToplist.resolveTimeBetweenMatchesAscending.mockResolvedValue(
    'coach shortest time between matches',
  );
  coachToplist.resolveAverageTimeBetweenMatches.mockResolvedValue(
    'coach average time between matches',
  );
  coachAverageToplist.resolveAverageTouchdownsScoredDescending.mockResolvedValue(
    'coach average touchdowns scored, highest first',
  );
  coachAverageToplist.resolveAverageTouchdownsScoredAscending.mockResolvedValue(
    'coach average touchdowns scored, lowest first',
  );
  coachAverageToplist.resolveAverageTouchdownsConcededDescending.mockResolvedValue(
    'coach average touchdowns conceded, highest first',
  );
  coachAverageToplist.resolveAverageTouchdownsConcededAscending.mockResolvedValue(
    'coach average touchdowns conceded, lowest first',
  );
  coachAverageToplist.resolveAverageCasualtiesCausedDescending.mockResolvedValue(
    'coach average casualties caused, highest first',
  );
  coachAverageToplist.resolveAverageCasualtiesCausedAscending.mockResolvedValue(
    'coach average casualties caused, lowest first',
  );
  coachAverageToplist.resolveAverageCasualtiesSufferedDescending.mockResolvedValue(
    'coach average casualties suffered, highest first',
  );
  coachAverageToplist.resolveAverageCasualtiesSufferedAscending.mockResolvedValue(
    'coach average casualties suffered, lowest first',
  );
  coachAverageToplist.resolveAverageSeriousInjuriesCausedDescending.mockResolvedValue(
    'coach average serious injuries caused, highest first',
  );
  coachAverageToplist.resolveAverageSeriousInjuriesCausedAscending.mockResolvedValue(
    'coach average serious injuries caused, lowest first',
  );
  coachAverageToplist.resolveAverageSeriousInjuriesSufferedDescending.mockResolvedValue(
    'coach average serious injuries suffered, highest first',
  );
  coachAverageToplist.resolveAverageSeriousInjuriesSufferedAscending.mockResolvedValue(
    'coach average serious injuries suffered, lowest first',
  );
  coachAverageToplist.resolveAverageLastingInjuriesCausedDescending.mockResolvedValue(
    'coach average lasting injuries caused, highest first',
  );
  coachAverageToplist.resolveAverageLastingInjuriesCausedAscending.mockResolvedValue(
    'coach average lasting injuries caused, lowest first',
  );
  coachAverageToplist.resolveAverageLastingInjuriesSufferedDescending.mockResolvedValue(
    'coach average lasting injuries suffered, highest first',
  );
  coachAverageToplist.resolveAverageLastingInjuriesSufferedAscending.mockResolvedValue(
    'coach average lasting injuries suffered, lowest first',
  );
  coachAverageToplist.resolveAverageDeathsCausedDescending.mockResolvedValue(
    'coach average deaths caused, highest first',
  );
  coachAverageToplist.resolveAverageDeathsCausedAscending.mockResolvedValue(
    'coach average deaths caused, lowest first',
  );
  coachAverageToplist.resolveAverageDeathsSufferedDescending.mockResolvedValue(
    'coach average deaths suffered, highest first',
  );
  coachAverageToplist.resolveAverageDeathsSufferedAscending.mockResolvedValue(
    'coach average deaths suffered, lowest first',
  );

  const teamToplist = mock<TeamToplistService>();
  teamToplist.resolveMatchesPlayed.mockResolvedValue('team matches played');
  teamToplist.resolveMatchesWon.mockResolvedValue('team matches won');
  teamToplist.resolveMatchesLost.mockResolvedValue('team matches lost');
  teamToplist.resolveMatchesDrawn.mockResolvedValue('team matches drawn');
  teamToplist.resolveEventfulMatchesDescending.mockResolvedValue(
    'team eventful matches, highest first',
  );
  teamToplist.resolveEventfulMatchesAscending.mockResolvedValue(
    'team eventful matches, lowest first',
  );
  teamToplist.resolveCompetitionsPlayed.mockResolvedValue(
    'team competitions played',
  );
  teamToplist.resolveErasActive.mockResolvedValue('team eras active');
  teamToplist.resolvePlayersTotal.mockResolvedValue('team players total');
  teamToplist.resolveTouchdownsScored.mockResolvedValue(
    'team touchdowns scored',
  );
  teamToplist.resolveAverageTouchdownsScoredDescending.mockResolvedValue(
    'team average touchdowns scored, highest first',
  );
  teamToplist.resolveAverageTouchdownsScoredAscending.mockResolvedValue(
    'team average touchdowns scored, lowest first',
  );
  teamToplist.resolveAverageTouchdownsConcededDescending.mockResolvedValue(
    'team average touchdowns conceded, highest first',
  );
  teamToplist.resolveAverageTouchdownsConcededAscending.mockResolvedValue(
    'team average touchdowns conceded, lowest first',
  );
  teamToplist.resolveCompletions.mockResolvedValue('team completions');
  teamToplist.resolveInterceptions.mockResolvedValue('team interceptions');
  teamToplist.resolveDeflections.mockResolvedValue('team deflections');
  teamToplist.resolveCasualtiesCaused.mockResolvedValue(
    'team casualties caused',
  );
  teamToplist.resolveCasualtiesSuffered.mockResolvedValue(
    'team casualties suffered',
  );
  teamToplist.resolveAverageCasualtiesCausedDescending.mockResolvedValue(
    'team average casualties caused, highest first',
  );
  teamToplist.resolveAverageCasualtiesCausedAscending.mockResolvedValue(
    'team average casualties caused, lowest first',
  );
  teamToplist.resolveAverageCasualtiesSufferedDescending.mockResolvedValue(
    'team average casualties suffered, highest first',
  );
  teamToplist.resolveAverageCasualtiesSufferedAscending.mockResolvedValue(
    'team average casualties suffered, lowest first',
  );
  teamToplist.resolveAverageSeriousInjuriesCausedDescending.mockResolvedValue(
    'team average serious injuries caused, highest first',
  );
  teamToplist.resolveAverageSeriousInjuriesCausedAscending.mockResolvedValue(
    'team average serious injuries caused, lowest first',
  );
  teamToplist.resolveAverageSeriousInjuriesSufferedDescending.mockResolvedValue(
    'team average serious injuries suffered, highest first',
  );
  teamToplist.resolveAverageSeriousInjuriesSufferedAscending.mockResolvedValue(
    'team average serious injuries suffered, lowest first',
  );
  teamToplist.resolveAverageLastingInjuriesCausedDescending.mockResolvedValue(
    'team average lasting injuries caused, highest first',
  );
  teamToplist.resolveAverageLastingInjuriesCausedAscending.mockResolvedValue(
    'team average lasting injuries caused, lowest first',
  );
  teamToplist.resolveAverageLastingInjuriesSufferedDescending.mockResolvedValue(
    'team average lasting injuries suffered, highest first',
  );
  teamToplist.resolveAverageLastingInjuriesSufferedAscending.mockResolvedValue(
    'team average lasting injuries suffered, lowest first',
  );
  teamToplist.resolveSeriousInjuriesCaused.mockResolvedValue(
    'team serious injuries caused',
  );
  teamToplist.resolveSeriousInjuriesSuffered.mockResolvedValue(
    'team serious injuries suffered',
  );
  teamToplist.resolveLastingInjuriesCaused.mockResolvedValue(
    'team lasting injuries caused',
  );
  teamToplist.resolveLastingInjuriesSuffered.mockResolvedValue(
    'team lasting injuries suffered',
  );
  teamToplist.resolveDeathsCaused.mockResolvedValue('team deaths caused');
  teamToplist.resolveDeathsSuffered.mockResolvedValue('team deaths suffered');
  teamToplist.resolveAverageDeathsCausedDescending.mockResolvedValue(
    'team average deaths caused, highest first',
  );
  teamToplist.resolveAverageDeathsCausedAscending.mockResolvedValue(
    'team average deaths caused, lowest first',
  );
  teamToplist.resolveAverageDeathsSufferedDescending.mockResolvedValue(
    'team average deaths suffered, highest first',
  );
  teamToplist.resolveAverageDeathsSufferedAscending.mockResolvedValue(
    'team average deaths suffered, lowest first',
  );
  teamToplist.resolveFoulsCommitted.mockResolvedValue('team fouls committed');
  teamToplist.resolveFoulsSuffered.mockResolvedValue('team fouls suffered');
  teamToplist.resolveTimesSentOff.mockResolvedValue('team times sent off');
  teamToplist.resolveTrophiesWon.mockResolvedValue('team trophies won');

  const playerToplist = mock<PlayerToplistService>();
  playerToplist.resolveMvps.mockResolvedValue('player mvps');
  playerToplist.resolveTouchdownsScored.mockResolvedValue(
    'player touchdowns scored',
  );
  playerToplist.resolveCompletions.mockResolvedValue('player completions');
  playerToplist.resolveInterceptions.mockResolvedValue('player interceptions');
  playerToplist.resolveDeflections.mockResolvedValue('player deflections');
  playerToplist.resolveCasualtiesCaused.mockResolvedValue(
    'player casualties caused',
  );
  playerToplist.resolveCasualtiesSuffered.mockResolvedValue(
    'player casualties suffered',
  );
  playerToplist.resolveSeriousInjuriesCaused.mockResolvedValue(
    'player serious injuries caused',
  );
  playerToplist.resolveSeriousInjuriesSuffered.mockResolvedValue(
    'player serious injuries suffered',
  );
  playerToplist.resolveLastingInjuriesSuffered.mockResolvedValue(
    'player lasting injuries suffered',
  );
  playerToplist.resolveDeathsCaused.mockResolvedValue('player deaths caused');
  playerToplist.resolveFoulsCommitted.mockResolvedValue(
    'player fouls committed',
  );
  playerToplist.resolveTimesSentOff.mockResolvedValue('player times sent off');
  playerToplist.resolveTotalSpp.mockResolvedValue('player total spp');
  playerToplist.resolveMatchesWithSpp.mockResolvedValue(
    'player matches with spp',
  );
  playerToplist.resolveTrophiesWon.mockResolvedValue('player trophies won');

  const raceToplist = mock<RaceToplistService>();
  raceToplist.resolveTeamsDescending.mockResolvedValue('race teams descending');
  raceToplist.resolveTeamsAscending.mockResolvedValue('race teams ascending');
  raceToplist.resolveMatchesPlayed.mockResolvedValue('race matches played');
  raceToplist.resolveMatchesWon.mockResolvedValue('race matches won');
  raceToplist.resolveMatchesLost.mockResolvedValue('race matches lost');
  raceToplist.resolveMatchesDrawn.mockResolvedValue('race matches drawn');

  const positionToplist = mock<PositionToplistService>();
  positionToplist.resolvePlayers.mockResolvedValue('position players');

  const skillToplist = mock<SkillToplistService>();
  skillToplist.resolveAny.mockResolvedValue('skills by players');
  skillToplist.resolveAdvancementAny.mockResolvedValue(
    'skills by advancement players',
  );
  skillToplist.resolveAdvancementChosen.mockResolvedValue(
    'skills by chosen advancement players',
  );
  skillToplist.resolveAdvancementRandom.mockResolvedValue(
    'skills by random advancement players',
  );

  const playerSppInMatch = mock<PlayerSppInMatchToplistService>();
  playerSppInMatch.resolve.mockResolvedValue('player spp in a single match');
  const teamSppInMatch = mock<TeamSppInMatchToplistService>();
  teamSppInMatch.resolve.mockResolvedValue('team spp in a single match');
  const expensiveMistakes = mock<ExpensiveMistakesToplistService>();
  expensiveMistakes.resolveTotal.mockResolvedValue('expensive mistakes total');
  expensiveMistakes.resolveBiggest.mockResolvedValue(
    'expensive mistakes biggest',
  );

  const coachesList = mock<CoachesListService>();
  coachesList.resolve.mockResolvedValue('coaches list');

  const erasList = mock<ErasListService>();
  erasList.resolve.mockResolvedValue('eras list');

  const competitionGroupsList = mock<CompetitionGroupsListService>();
  competitionGroupsList.resolve.mockResolvedValue('competition groups list');

  const statsSummary = mock<StatsSummaryFactsService>();
  statsSummary.resolve.mockResolvedValue('stats summary');

  const starPlayerToplist = mock<StarPlayerToplistService>();
  starPlayerToplist.resolveTotalHires.mockResolvedValue(
    'star players by times hired',
  );
  starPlayerToplist.resolveDistinctTeamsHired.mockResolvedValue(
    'star players by distinct teams hired',
  );

  const starPlayersList = mock<StarPlayersListService>();
  starPlayersList.resolve.mockResolvedValue('star players list');

  const trophiesList = mock<TrophiesListService>();
  trophiesList.resolve.mockResolvedValue('trophies list');

  const onThisDate = mock<OnThisDateFactsService>();
  onThisDate.resolveToday.mockResolvedValue('on this date');

  const dateToplist = mock<DateToplistFactsService>();
  dateToplist.resolveMatchesDescending.mockResolvedValue(
    'dates by matches played descending',
  );
  dateToplist.resolveMatchesAscending.mockResolvedValue(
    'dates by matches played ascending',
  );

  const coachBountyToplist = mock<CoachBountyToplistService>();
  coachBountyToplist.resolvePosted.mockResolvedValue(
    'coach bounty gold posted',
  );
  coachBountyToplist.resolvePlaced.mockResolvedValue(
    'coach bounty gold placed',
  );
  coachBountyToplist.resolveClaimed.mockResolvedValue(
    'coach bounty gold claimed',
  );
  coachBountyToplist.resolveEscaped.mockResolvedValue(
    'coach bounty gold escaped',
  );

  const teamBountyToplist = mock<TeamBountyToplistService>();
  teamBountyToplist.resolvePosted.mockResolvedValue('team bounty gold posted');
  teamBountyToplist.resolvePlaced.mockResolvedValue('team bounty gold placed');
  teamBountyToplist.resolveClaimed.mockResolvedValue(
    'team bounty gold claimed',
  );
  teamBountyToplist.resolveEscaped.mockResolvedValue(
    'team bounty gold escaped',
  );

  const playerBountyToplist = mock<PlayerBountyToplistService>();
  playerBountyToplist.resolvePlaced.mockResolvedValue(
    'player bounty gold placed',
  );
  playerBountyToplist.resolveEscaped.mockResolvedValue(
    'player bounty gold escaped',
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
    coachesList,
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
