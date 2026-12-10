import { externalIdsTable } from '../external-ids-table';
import { bounties } from './bounties';
import { gameData } from './pg-schema';

const bountyExternalIdsTable = externalIdsTable(
  gameData,
  'bounties_external_ids',
  {
    key: 'bountyId',
    columnName: 'bounty_id',
    references: () => bounties.id,
  },
);

export const bountyExternalIds = bountyExternalIdsTable.table;
export const bountyExternalIdsHistory = bountyExternalIdsTable.historyTable;

export type BountyExternalId = typeof bountyExternalIds.$inferSelect;
export type NewBountyExternalId = typeof bountyExternalIds.$inferInsert;
