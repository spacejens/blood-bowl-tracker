#!/usr/bin/env node

import { runApp } from '@blood-bowl-tracker/cli-shared';
import type { ImportRunSummary } from '@blood-bowl-tracker/import';
import {
  ApiUnreachableAbortService,
  ImportRunSummaryService,
} from '@blood-bowl-tracker/import';
import type { INestApplicationContext } from '@nestjs/common';

import { AppModule } from './app.module';
import { BblBountiesImportService } from './bounties/bbl-bounties-import.service';
import { BblCoachesImportService } from './coaches/bbl-coaches-import.service';
import { BblCompetitionsImportService } from './competitions/bbl-competitions-import.service';
import { BblErasImportService } from './eras/bbl-eras-import.service';
import { BblLeaguesImportService } from './leagues/bbl-leagues-import.service';
import { BblMatchEventsImportService } from './match-events/bbl-match-events-import.service';
import { BblMatchOutcomesImportService } from './matches/bbl-match-outcomes-import.service';
import { BblMatchesImportService } from './matches/bbl-matches-import.service';
import { BblPlayerReferencesService } from './player-references/bbl-player-references.service';
import { BblLastingInjuryBackfillImportService } from './players/bbl-lasting-injury-backfill-import.service';
import { BblPlayerSkillsImportService } from './players/bbl-player-skills-import.service';
import { BblPlayersImportService } from './players/bbl-players-import.service';
import { BblSppAdjustmentsImportService } from './players/bbl-spp-adjustments-import.service';
import { BblPositionCharacteristicsImportService } from './positions/bbl-position-characteristics-import.service';
import { BblPositionRaceErasImportService } from './positions/bbl-position-race-eras-import.service';
import { BblPositionSkillsImportService } from './positions/bbl-position-skills-import.service';
import { BblPositionsImportService } from './positions/bbl-positions-import.service';
import { BblRacesImportService } from './races/bbl-races-import.service';
import { BblRulesSetsImportService } from './rules-sets/bbl-rules-sets-import.service';
import { BblTeamParticipationImportService } from './team-participation/bbl-team-participation-import.service';
import { BblTeamsImportService } from './teams/bbl-teams-import.service';
import { BblMissingTrophyAwardsImportService } from './trophy-awards/bbl-missing-trophy-awards-import.service';
import { BblTrophyAwardsImportService } from './trophy-awards/bbl-trophy-awards-import.service';

async function run(app: INestApplicationContext): Promise<ImportRunSummary> {
  // Bootstrap order: leagues, eras and rules sets are curated (batch 001);
  // these three steps only attach the BBL external id to the curated rows,
  // found by their Name ids. The eras step answers with each curated era's
  // dates and rules-set names, which the rules-sets step, the competitions'
  // date scan, the players, the position race-eras and the bounties then read.
  const leagueOutcome = await app.get(BblLeaguesImportService).importLeagues();
  const erasOutcome = await app.get(BblErasImportService).importEras();
  const rulesSetsOutcome = await app
    .get(BblRulesSetsImportService)
    .importRulesSets(erasOutcome.erasByName);
  const competitionOutcome = await app
    .get(BblCompetitionsImportService)
    .importCompetitions({ erasByName: erasOutcome.erasByName });
  const matchOutcome = await app
    .get(BblMatchesImportService)
    .importMatches(competitionOutcome.competitionsByBblId);
  // Races and coaches must be upserted before teams referencing them can be
  // resolved server-side, by external id.
  const coachOutcome = await app.get(BblCoachesImportService).importCoaches();
  const raceOutcome = await app.get(BblRacesImportService).importRaces();
  const teamOutcome = await app.get(BblTeamsImportService).importTeams();
  const teamParticipationOutcome = await app
    .get(BblTeamParticipationImportService)
    .importTeamParticipation({
      competitionsByBblId: competitionOutcome.competitionsByBblId,
      teamsByCode: teamOutcome.teamsByCode,
      racesByRaceId: raceOutcome.racesByRaceId,
    });
  const positionOutcome = await app
    .get(BblPositionsImportService)
    .importPositions(raceOutcome.racesByBblId, teamOutcome.teamRaceIdsByCode);
  const playerOutcome = await app.get(BblPlayersImportService).importPlayers({
    teamsByCode: teamOutcome.teamsByCode,
    racesByBblId: raceOutcome.racesByBblId,
    rulesSetsByName: rulesSetsOutcome.rulesSetsByName,
    erasByName: erasOutcome.erasByName,
  });
  // Match events, bounties and trophy awards look players up by pid. The
  // players step only knows the players it upserted this run, so a player
  // whose team failed to import would look unknown to all three. This step
  // completes the pid maps with players already in the database. Every other
  // step keeps reading playerOutcome, whose maps are keyed by the players
  // this run wrote.
  const playerReferencesOutcome = await app
    .get(BblPlayerReferencesService)
    .completePlayerReferences({
      playerIdsByPid: playerOutcome.playerIdsByPid,
      teamEraIdsByPid: playerOutcome.teamEraIdsByPid,
      eraIdsByPid: playerOutcome.eraIdsByPid,
    });
  const positionRaceErasOutcome = await app
    .get(BblPositionRaceErasImportService)
    .syncPositionRaceEras({
      positionRaceCandidates: positionOutcome.positionRaceCandidates,
      racesByBblId: raceOutcome.racesByBblId,
      rulesSetsByName: rulesSetsOutcome.rulesSetsByName,
      erasByName: erasOutcome.erasByName,
      eraIdsByRaceId: teamParticipationOutcome.eraIdsByRaceId,
      positionsUsedByEra: playerOutcome.positionsUsedByEra,
    });
  // Characteristics run right after the race-era sync, which is what decides
  // the rules sets each position needs a row for. The values themselves come
  // from the positions step's page scrape.
  const positionCharacteristicsOutcome = await app
    .get(BblPositionCharacteristicsImportService)
    .syncPositionCharacteristics({
      rulesSetIdsByPositionId: positionRaceErasOutcome.rulesSetIdsByPositionId,
      characteristicsByPositionId: positionOutcome.characteristicsByPositionId,
      rulesSetsByName: rulesSetsOutcome.rulesSetsByName,
    });
  // Starting skills run after the characteristics step for a hard reason:
  // the API rejects a starting skill for a (position, rules set) with no
  // characteristics row, which that step is what creates.
  const positionSkillsOutcome = await app
    .get(BblPositionSkillsImportService)
    .syncPositionSkills({
      rulesSetIdsByPositionId: positionRaceErasOutcome.rulesSetIdsByPositionId,
      skillsByPositionId: positionOutcome.skillsByPositionId,
      rulesSetsByName: rulesSetsOutcome.rulesSetsByName,
    });
  // Player skills run after the position starting-skills step for the same
  // reason that one runs after characteristics: both write through skills
  // upserted under their Name external id, and doing the position pass first
  // means most names are already resolved by the time players are written.
  const playerSkillsOutcome = await app
    .get(BblPlayerSkillsImportService)
    .syncPlayerSkills(playerOutcome.advancementsByPlayerId);
  const matchEventsOutcome = await app
    .get(BblMatchEventsImportService)
    .importMatchEvents({
      competitionsByBblId: competitionOutcome.competitionsByBblId,
      teamsByCode: teamOutcome.teamsByCode,
      matchIdsByBblId: matchOutcome.matchIdsByBblId,
      playerIdsByPid: playerReferencesOutcome.playerIdsByPid,
    });

  // Bounties run after match events: a claimed bounty names its killer only
  // when the deaths those events recorded prove who it was, and the
  // players, team eras and matches every bounty links were all imported
  // above. Bounties go through the same upsert as every other entity, which
  // announces nothing.
  const bountiesOutcome = await app
    .get(BblBountiesImportService)
    .importBounties({
      teamsByCode: teamOutcome.teamsByCode,
      erasByName: erasOutcome.erasByName,
      playerIdsByPid: playerReferencesOutcome.playerIdsByPid,
      eraIdsByPid: playerReferencesOutcome.eraIdsByPid,
      importedMatchesByBblId: matchOutcome.importedMatchesByBblId,
      deathsByMatchId: matchEventsOutcome.deathsByMatchId,
    });

  // Runs after the match-events step because it depends on the spp_value
  // those events just wrote. BBL's own displayed career total (scraped by
  // the players step) is not stored directly — the server uses it to
  // recover spp_adjustment, then rebuilds spp_total as the era-correct
  // event sum plus that adjustment. BBL's unspent figure goes along for the
  // server to settle `players.unspent_spp`.
  const sppAdjustmentsOutcome = await app
    .get(BblSppAdjustmentsImportService)
    .importSppAdjustments(
      playerOutcome.scrapedSppByPlayerId,
      playerSkillsOutcome.incompletePlayerIds,
    );

  // Also runs after the match-events step, and for the same structural
  // reason: it recomputes each freshly-inserted player's accumulated
  // niggling injuries and stat reductions from the match events just
  // written, so it can manufacture the players_history versions a player
  // whose injury was healed before this run would otherwise never get.
  // Scoped to players this run INSERTED — an existing player already has
  // whatever history earlier runs built.
  const lastingInjuryBackfillOutcome = await app
    .get(BblLastingInjuryBackfillImportService)
    .importLastingInjuryHistory(playerOutcome.insertedPlayerIds);

  // Match outcomes run after match events: scores are counted from the
  // touchdown events imported just above, and a tied knock-out match's
  // winner is traced through sibling matches that must already exist.
  // (Trophy awards run after this step — see below.)
  const matchOutcomesOutcome = await app
    .get(BblMatchOutcomesImportService)
    .importMatchOutcomes({
      competitionsByBblId: competitionOutcome.competitionsByBblId,
      matchIdsByBblId: matchOutcome.matchIdsByBblId,
      categoriesByBblId: matchOutcome.categoriesByBblId,
      teamEraIdsByCompetitionBblId:
        teamParticipationOutcome.teamEraIdsByCompetitionBblId,
    });

  // Trophy awards run after team participation and players: each award row
  // names a team era within its competition, or a player (recorded under
  // that player's own team era). The trophies themselves are curated data
  // seeded by tools/import-manual, which always runs before this importer.
  // The enriched competition entries are passed (not the plain upsert map):
  // resolving a trophy needs each competition's curated group.
  const trophyAwardsOutcome = await app
    .get(BblTrophyAwardsImportService)
    .importTrophyAwards({
      competitionEntriesByBblId: competitionOutcome.competitionEntriesByBblId,
      teamEraIdsByCompetitionBblId:
        teamParticipationOutcome.teamEraIdsByCompetitionBblId,
      playerIdsByPid: playerReferencesOutcome.playerIdsByPid,
      teamEraIdsByPid: playerReferencesOutcome.teamEraIdsByPid,
    });

  // Runs last of all: every trophy BBL did not itself record is computed
  // here from the match events, players and outcomes the steps above
  // imported, so the statistics it reads are complete. Neither
  // competitionsByBblId's UpsertCompetition payloads nor
  // competitionEntriesByBblId's BblCompetitionEntry carry a resolved
  // database competition id, so the service resolves each competition's id
  // itself, the same way BblMatchOutcomesImportService does.
  const missingTrophyAwardsOutcome = await app
    .get(BblMissingTrophyAwardsImportService)
    .importMissingTrophyAwards(competitionOutcome.competitionsByBblId);

  const results = [
    leagueOutcome.result,
    erasOutcome.result,
    rulesSetsOutcome.result,
    competitionOutcome.result,
    matchOutcome.result,
    coachOutcome.result,
    raceOutcome.result,
    teamOutcome.result,
    teamParticipationOutcome.result,
    positionOutcome.result,
    playerOutcome.result,
    playerReferencesOutcome.result,
    positionRaceErasOutcome.result,
    positionCharacteristicsOutcome.result,
    positionSkillsOutcome.result,
    playerSkillsOutcome.result,
    matchEventsOutcome.result,
    bountiesOutcome.result,
    sppAdjustmentsOutcome.result,
    lastingInjuryBackfillOutcome.result,
    matchOutcomesOutcome.result,
    trophyAwardsOutcome.result,
    missingTrophyAwardsOutcome.result,
  ];
  return app.get(ImportRunSummaryService).summarize(results);
}

void runApp({
  module: AppModule.register(),
  run,
  onOutcome: (summary) => {
    summary.stdout.forEach((line) => console.log(line));
    summary.stderr.forEach((line) => console.error(line));
    return summary.exitCode;
  },
  failureLabel: 'Import failed:',
  abortHandler: ApiUnreachableAbortService,
});
