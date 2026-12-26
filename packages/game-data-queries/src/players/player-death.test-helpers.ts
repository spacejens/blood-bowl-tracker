import type { Db } from '@blood-bowl-tracker/db';
import { DB } from '@blood-bowl-tracker/db';
import type { QueryChain } from '@blood-bowl-tracker/db/test-helpers';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';

import { PlayerDeathService } from './player-death.service';

/** The reavers' `match_teams` row (the victim's own side). */
export const victimSide = {
  matchTeamId: 100,
  teamId: 11,
  teamName: 'Reikland Reavers',
  raceId: 4,
  raceName: 'Human',
  coachId: 21,
  coachName: 'Sepp',
};
export const orcSide = {
  matchTeamId: 101,
  teamId: 12,
  teamName: 'Gouged Eye',
  raceId: 5,
  raceName: 'Orc',
  coachId: 22,
  coachName: 'Grimly',
};
export const undeadSide = {
  matchTeamId: 102,
  teamId: 13,
  teamName: 'Champions of Death',
  raceId: 6,
  raceName: 'Undead',
  coachId: 23,
  coachName: 'Mortis',
};

export interface DeathEventRow {
  matchId: number;
  actionType: string;
  actingPlayerId: number | null;
  actingMatchTeamId: number | null;
  consequenceMatchTeamId: number | null;
}

export interface KillEventRow {
  matchId: number;
  actionType: string;
  actingMatchTeamId: number | null;
  consequenceType: string | null;
  consequencePlayerId: number | null;
  consequenceMatchTeamId: number | null;
  consequenceAvoidedBy: 'apothecary' | 'regeneration' | null;
}

/** A `match_events` death row for player 1, with per-test overrides. */
export function deathEvent(
  overrides: Partial<DeathEventRow> = {},
): DeathEventRow {
  return {
    matchId: 500,
    actionType: 'death',
    actingPlayerId: null,
    actingMatchTeamId: null,
    consequenceMatchTeamId: victimSide.matchTeamId,
    ...overrides,
  };
}

/** A `match_events` kill row caused by player 1, with per-test overrides. */
export function killEvent(overrides: Partial<KillEventRow> = {}): KillEventRow {
  return {
    matchId: 500,
    actionType: 'death',
    actingMatchTeamId: orcSide.matchTeamId,
    consequenceType: 'death',
    consequencePlayerId: null,
    consequenceMatchTeamId: victimSide.matchTeamId,
    consequenceAvoidedBy: null,
    ...overrides,
  };
}

/** The perpetrator's own player row, as `findPlayerSummary` resolves it. */
export const perpetrator = {
  playerName: 'Varag Ghoul-Chewer',
  positionId: 13,
  positionName: 'Blitzer',
  isStarPlayer: false,
  teamId: orcSide.teamId,
};

/** The display-only forms of the sides, without the internal matchTeamId. */
const { matchTeamId: _victimMatchTeamId, ...victimTeam } = victimSide;
const { matchTeamId: _undeadMatchTeamId, ...undeadTeam } = undeadSide;
export { undeadTeam, victimTeam };

export async function build(...rowsPerQuery: unknown[][]): Promise<{
  service: PlayerDeathService;
  db: Db;
  chains: QueryChain[];
}> {
  const { db, chains } = mockDb(...rowsPerQuery);
  const moduleRef = await Test.createTestingModule({
    providers: [PlayerDeathService, { provide: DB, useValue: db }],
  }).compile();
  return { service: moduleRef.get(PlayerDeathService), db, chains };
}
