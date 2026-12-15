import { externalIdsTable } from '../external-ids-table';
import { gameData } from './pg-schema';
import { teamEras } from './team-eras';

/**
 * External ids of one team era. TP rosters are per team era (a team gets a
 * new roster when it enters a new era), so a TP roster id names a team era,
 * not the team; BBL team eras are recorded here too, as
 * `<bblTeamId>-<eraId>`.
 */
const teamEraExternalIdsTable = externalIdsTable(
  gameData,
  'team_eras_external_ids',
  {
    key: 'teamEraId',
    columnName: 'team_era_id',
    references: () => teamEras.id,
  },
);

export const teamEraExternalIds = teamEraExternalIdsTable.table;
export const teamEraExternalIdsHistory = teamEraExternalIdsTable.historyTable;

export type TeamEraExternalId = typeof teamEraExternalIds.$inferSelect;
export type NewTeamEraExternalId = typeof teamEraExternalIds.$inferInsert;
