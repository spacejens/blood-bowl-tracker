import { describe, expect, it } from 'vitest';

import {
  makeEvents,
  MATCH_BBL_ID,
  MATCH_DB_ID,
  runImport,
} from './bbl-match-events-import.test-helpers';
import type { EmittedEvent } from './match-event-correlation.service';

/**
 * The deaths BblMatchEventsImportService hands on for the bounties step. The
 * correlation result is canned per test (see runImport); these tests only
 * check what the service reports from it.
 */
const killing: EmittedEvent = {
  actionType: 'death',
  actingTeamCode: 'hme',
  actingSourceBblId: MATCH_BBL_ID,
  actingPid: '11',
  consequenceType: 'death',
  consequenceTeamCode: 'awy',
  consequenceSourceBblId: MATCH_BBL_ID,
  consequencePid: '22',
};

const playerIds = { '11': 1, '22': 2, '33': 3 };

describe('BblMatchEventsImportService deaths', () => {
  it('reports a correlated death with its causer, keyed by the database match id', async () => {
    const { outcome } = await runImport(makeEvents({}), playerIds, {
      correlatedEvents: [killing],
    });

    expect(outcome.deathsByMatchId).toEqual(
      new Map([
        [
          MATCH_DB_ID,
          [{ victimPid: '22', causerPid: '11', causerTeamCode: 'hme' }],
        ],
      ]),
    );
  });

  it('reports a fouled death with the fouler as its causer', async () => {
    const { outcome } = await runImport(makeEvents({}), playerIds, {
      correlatedEvents: [{ ...killing, actionType: 'foul' }],
    });

    expect(outcome.deathsByMatchId.get(MATCH_DB_ID)).toEqual([
      { victimPid: '22', causerPid: '11', causerTeamCode: 'hme' },
    ]);
  });

  it('reports a death with no correlated action without a causer', async () => {
    const { outcome } = await runImport(makeEvents({}), playerIds, {
      correlatedEvents: [
        {
          consequenceType: 'death',
          consequenceTeamCode: 'awy',
          consequenceSourceBblId: MATCH_BBL_ID,
          consequencePid: '22',
        },
      ],
    });

    expect(outcome.deathsByMatchId.get(MATCH_DB_ID)).toEqual([
      { victimPid: '22', causerPid: undefined, causerTeamCode: undefined },
    ]);
  });

  it('reports every death of a match in emission order', async () => {
    const { outcome } = await runImport(makeEvents({}), playerIds, {
      correlatedEvents: [
        killing,
        { ...killing, actingPid: '33', consequencePid: '11' },
      ],
    });

    expect(outcome.deathsByMatchId.get(MATCH_DB_ID)).toEqual([
      { victimPid: '22', causerPid: '11', causerTeamCode: 'hme' },
      { victimPid: '11', causerPid: '33', causerTeamCode: 'hme' },
    ]);
  });

  it('reports no deaths for events that are not deaths', async () => {
    const { outcome } = await runImport(makeEvents({}), playerIds, {
      correlatedEvents: [
        {
          ...killing,
          actionType: 'serious_injury',
          consequenceType: 'serious_injury',
        },
        {
          ...killing,
          consequenceType: 'casualty_avoided',
          consequenceAvoidedSeverity: 'death',
        },
      ],
    });

    expect(outcome.deathsByMatchId.size).toBe(0);
  });
});
