import type {
  UpsertMatchEvent,
  UpsertTeam,
} from '@blood-bowl-tracker/api-contract';
import { ApiUnreachableError } from '@blood-bowl-tracker/api-contract';
import { defined } from '@blood-bowl-tracker/test-support';
import { describe, expect, it } from 'vitest';

import type { Mocks } from './bbl-match-events-import.test-helpers';
import {
  AWAY_TEAM_ERA_ID,
  awayTeam,
  BBL_SYSTEM_ID,
  competition,
  externalIds,
  HOME_TEAM_ERA_ID,
  homeTeam,
  makeEvents,
  makeService,
  makeTeamRecord,
  MATCH_BBL_ID,
  MATCH_DB_ID,
  resultArgs as resultArgsOf,
  runImport,
} from './bbl-match-events-import.test-helpers';
import type { EmittedEvent } from './match-event-correlation.service';

describe('BblMatchEventsImportService', () => {
  it('scenario 1: a home hattrick yields td-0, td-1, td-2 occurrence ids', async () => {
    const { captured } = await runImport(
      makeEvents({}),
      { p1: 11, p2: 12, p3: 13 },
      {
        correlatedEvents: [
          {
            actionType: 'touchdown',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingPid: 'p1',
          },
          {
            actionType: 'touchdown',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingPid: 'p2',
          },
          {
            actionType: 'touchdown',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingPid: 'p3',
          },
        ],
      },
    );

    expect(externalIds(captured)).toEqual([
      '89-hme-td-0',
      '89-hme-td-1',
      '89-hme-td-2',
    ]);
    expect(captured[0]).toMatchObject({
      matchId: MATCH_DB_ID,
      actionType: 'touchdown',
      actingTeamEraId: HOME_TEAM_ERA_ID,
      actingPlayerId: 11,
    });
    expect(defined(captured[0]).consequenceType).toBeUndefined();
    expect(captured[2]?.actingPlayerId).toBe(13);
  });

  it('scenario 2: a merged action+consequence event maps both sides to their team eras and players', async () => {
    const { captured } = await runImport(
      makeEvents({}),
      { killer: 7, victim: 8 },
      {
        correlatedEvents: [
          {
            actionType: 'death',
            consequenceType: 'death',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingPid: 'killer',
            consequenceTeamCode: 'awy',
            consequenceSourceBblId: MATCH_BBL_ID,
            consequencePid: 'victim',
          },
        ],
      },
    );

    expect(captured).toHaveLength(1);
    expect(captured[0]).toEqual({
      matchId: MATCH_DB_ID,
      actionType: 'death',
      consequenceType: 'death',
      actingTeamEraId: HOME_TEAM_ERA_ID,
      consequenceTeamEraId: AWAY_TEAM_ERA_ID,
      actingPlayerId: 7,
      consequencePlayerId: 8,
      externalIds: [
        { externalSystemId: BBL_SYSTEM_ID, externalId: '89-hme-death-0' },
        { externalSystemId: BBL_SYSTEM_ID, externalId: '89-awy-death-0' },
      ],
      computeSppValue: true,
    });
  });

  it('scenario 3: independent action-only and consequence-only events each get their own per-team-and-category counter', async () => {
    const { captured } = await runImport(
      makeEvents({}),
      { a1: 1, a2: 2, v1: 3 },
      {
        correlatedEvents: [
          {
            actionType: 'serious_injury',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingPid: 'a1',
          },
          {
            actionType: 'serious_injury',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingPid: 'a2',
          },
          {
            consequenceType: 'miss_next_game',
            consequenceTeamCode: 'awy',
            consequenceSourceBblId: MATCH_BBL_ID,
            consequencePid: 'v1',
          },
        ],
      },
    );

    expect(captured).toHaveLength(3);
    // Two action-only serious-injury events on the home side.
    expect(captured[0]).toMatchObject({
      actionType: 'serious_injury',
      actingTeamEraId: HOME_TEAM_ERA_ID,
      actingPlayerId: 1,
    });
    expect(defined(captured[0]).consequenceType).toBeUndefined();
    expect(captured[1]).toMatchObject({
      actionType: 'serious_injury',
      actingPlayerId: 2,
    });
    // One consequence-only miss-next-game event on the away side.
    expect(captured[2]).toMatchObject({
      consequenceType: 'miss_next_game',
      consequenceTeamEraId: AWAY_TEAM_ERA_ID,
      consequencePlayerId: 3,
    });
    expect(defined(captured[2]).actionType).toBeUndefined();
    expect(externalIds(captured)).toEqual([
      '89-hme-serious-0',
      '89-hme-serious-1',
      '89-awy-miss-next-game-0',
    ]);
  });

  it('scenario 4: an action-only event maps its team and player, with no consequence fields', async () => {
    const { captured } = await runImport(
      makeEvents({}),
      { f1: 5 },
      {
        correlatedEvents: [
          {
            actionType: 'foul',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingPid: 'f1',
          },
        ],
      },
    );

    expect(captured).toHaveLength(1);
    expect(captured[0]).toEqual({
      matchId: MATCH_DB_ID,
      actionType: 'foul',
      actingTeamEraId: HOME_TEAM_ERA_ID,
      actingPlayerId: 5,
      externalIds: [
        { externalSystemId: BBL_SYSTEM_ID, externalId: '89-hme-foul-0' },
      ],
      computeSppValue: true,
    });
  });

  it('scenario 5: a consequence-only event without a pid still gets an external id and no player id', async () => {
    const { captured } = await runImport(
      makeEvents({}),
      {},
      {
        correlatedEvents: [
          {
            consequenceType: 'death',
            consequenceTeamCode: 'awy',
            consequenceSourceBblId: MATCH_BBL_ID,
          },
        ],
      },
    );

    expect(captured).toHaveLength(1);
    expect(captured[0]).toEqual({
      matchId: MATCH_DB_ID,
      consequenceType: 'death',
      consequenceTeamEraId: AWAY_TEAM_ERA_ID,
      externalIds: [
        { externalSystemId: BBL_SYSTEM_ID, externalId: '89-awy-death-0' },
      ],
      computeSppValue: true,
    });
    expect(defined(captured[0]).consequencePlayerId).toBeUndefined();
  });

  it('scenario 6: asks the server to compute an spp value for every emitted event', async () => {
    const { captured } = await runImport(
      makeEvents({}),
      { p1: 7 },
      {
        correlatedEvents: [
          {
            actionType: 'touchdown',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingPid: 'p1',
          },
          {
            actionType: 'foul',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingPid: 'p1',
          },
        ],
      },
    );

    expect(captured).toHaveLength(2);
    for (const event of captured) {
      expect(event.computeSppValue).toBe(true);
    }
  });

  it('records a warning but still emits the event when a pid has no imported id', async () => {
    const { captured, resultArgs, mocks } = await runImport(
      makeEvents({}),
      {},
      {
        correlatedEvents: [
          {
            actionType: 'touchdown',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingPid: 'ghost',
          },
        ],
      },
    );

    expect(captured).toHaveLength(1);
    // Omitted, not undefined-valued or null: the server then keeps whatever
    // player a previous run linked.
    const event = defined(captured[0]);
    expect(event).not.toHaveProperty('actingPlayerId');
    expect(event.externalIds[0]?.externalId).toBe('89-hme-td-0');
    expect(mocks.warningSpy).toHaveBeenCalledTimes(1);
    expect(resultArgs.errors).toEqual([
      defined(mocks.warningSpy.mock.results[0]).value,
    ]);
  });

  it('omits the consequence player id when its pid has no imported id', async () => {
    const { captured } = await runImport(
      makeEvents({}),
      {},
      {
        correlatedEvents: [
          {
            consequenceType: 'death',
            consequenceTeamCode: 'awy',
            consequenceSourceBblId: MATCH_BBL_ID,
            consequencePid: 'ghost',
          },
        ],
      },
    );

    expect(captured).toHaveLength(1);
    // Omitted, not undefined-valued or null: the server then keeps whatever
    // player a previous run linked.
    expect(captured[0]).not.toHaveProperty('consequencePlayerId');
  });

  it('links a player the run did not import but the database knows, without a warning', async () => {
    // The player-references step adds such a player to playerIdsByPid, so
    // this step cannot tell it apart from one the run imported.
    const { captured, resultArgs, mocks } = await runImport(
      makeEvents({}),
      { 'db-only': 77 },
      {
        correlatedEvents: [
          {
            actionType: 'touchdown',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingPid: 'db-only',
          },
        ],
      },
    );

    expect(captured[0]?.actingPlayerId).toBe(77);
    expect(mocks.warningSpy).not.toHaveBeenCalled();
    expect(resultArgs.errors).toEqual([]);
  });

  it('counts each emitted event as imported', async () => {
    const { resultArgs } = await runImport(
      makeEvents({}),
      { p1: 1, p2: 2 },
      {
        correlatedEvents: [
          {
            actionType: 'touchdown',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingPid: 'p1',
          },
          {
            actionType: 'touchdown',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingPid: 'p2',
          },
        ],
      },
    );

    expect(resultArgs.imported).toBe(2);
    expect(resultArgs.errors).toEqual([]);
  });

  it('records an error and skips a match with no imported id', async () => {
    const { captured, resultArgs, mocks } = await runImport(
      makeEvents({}),
      { p1: 1 },
      { matchIdsByBblId: new Map() },
    );

    expect(captured).toHaveLength(0);
    expect(mocks.matchEventsImport.addToBatch).not.toHaveBeenCalled();
    expect(resultArgs.errors).toHaveLength(1);
    expect(resultArgs.errors[0]?.message).toContain('no imported match id');
    // The match is skipped before correlation is even consulted.
    expect(mocks.correlation.combineOccurrences).not.toHaveBeenCalled();
  });

  it('records an error and skips a match whose team code does not resolve', async () => {
    const { captured, resultArgs, mocks } = await runImport(
      makeEvents({}),
      { p1: 1 },
      { teamsByCode: new Map([['hme', homeTeam]]) },
    );

    expect(captured).toHaveLength(0);
    expect(mocks.matchEventsImport.addToBatch).not.toHaveBeenCalled();
    expect(
      resultArgs.errors.some((e) =>
        e.message.includes('could not resolve all'),
      ),
    ).toBe(true);
    expect(resultArgs.errors.some((e) => e.message.includes('"awy"'))).toBe(
      true,
    );
    // The unresolved team short-circuits before events are correlated.
    expect(mocks.correlation.correlateEvents).not.toHaveBeenCalled();
  });

  it('records an error for an event with neither an action nor a consequence', async () => {
    const { captured, resultArgs: args } = await runImport(
      makeEvents({}),
      {},
      { correlatedEvents: [{}] },
    );

    expect(captured).toEqual([]);
    expect(args.errors).toEqual([
      {
        item: { competition: competition.name, match: MATCH_BBL_ID },
        message: `Failed to import events for match "${MATCH_BBL_ID}": An event has neither an action nor a consequence.`,
      },
    ]);
  });

  it('opens one batch for the run and flushes the trailing chunk once', async () => {
    const { resultArgs, mocks } = await runImport(
      makeEvents({}),
      { p1: 11, p2: 12, p3: 13 },
      {
        correlatedEvents: [
          {
            actionType: 'touchdown',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingPid: 'p1',
          },
        ],
      },
    );

    expect(mocks.matchEventsImport.createBatch).toHaveBeenCalledTimes(1);
    expect(mocks.matchEventsImport.flushBatch).toHaveBeenCalledTimes(1);
    expect(mocks.matchEventsImport.flushBatch).toHaveBeenCalledWith(
      defined(mocks.matchEventsImport.createBatch.mock.results[0]).value,
    );
    expect(resultArgs.imported).toBeGreaterThan(0);
  });

  it('records an error and skips a match when a team upsert resolves to no era', async () => {
    const { captured, resultArgs } = await runImport(
      makeEvents({}),
      { p1: 1 },
      { upsertTeam: () => Promise.resolve(undefined) },
    );

    expect(captured).toHaveLength(0);
    expect(
      resultArgs.errors.some((e) =>
        e.message.includes('could not resolve all'),
      ),
    ).toBe(true);
  });

  it('emits a journeymen_signings event with the count and team, and no player id without a pid', async () => {
    const { captured } = await runImport(
      makeEvents({}),
      {},
      {
        correlatedEvents: [
          {
            actionType: 'journeymen_signings',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            journeymenCount: 2,
          },
        ],
      },
    );

    const journeyman = captured.filter(
      (c) => c.actionType === 'journeymen_signings',
    );
    expect(journeyman).toHaveLength(1);
    const signing = defined(journeyman[0]);
    expect(signing).toEqual({
      matchId: MATCH_DB_ID,
      actionType: 'journeymen_signings',
      actingTeamEraId: HOME_TEAM_ERA_ID,
      journeymenCount: 2,
      externalIds: [
        { externalSystemId: BBL_SYSTEM_ID, externalId: '89-hme-journeyman-0' },
      ],
      computeSppValue: true,
    });
    expect(signing.actingPlayerId).toBeUndefined();
  });

  it('returns the ImportResult built by ImportResultService unchanged', async () => {
    const { service, mocks } = await makeService();
    mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
      new Map([['3', [{ bblId: MATCH_BBL_ID, date: new Date(0) }]]]),
    );
    mocks.eventsReader.getMatchEventsByBblId.mockResolvedValue(
      new Map([[MATCH_BBL_ID, makeEvents({})]]),
    );

    const { result } = await service.importMatchEvents({
      competitionsByBblId: new Map([['3', competition]]),
      teamsByCode: new Map([
        ['hme', homeTeam],
        ['awy', awayTeam],
      ]),
      matchIdsByBblId: new Map([[MATCH_BBL_ID, MATCH_DB_ID]]),
      playerIdsByPid: new Map(),
    });

    expect(result).toBe(defined(mocks.resultSpy.mock.results[0]).value);
  });

  it('writes the unidentified kinds and avoided-casualty fields onto the upsert', async () => {
    const { captured } = await runImport(
      makeEvents({}),
      {},
      {
        correlatedEvents: [
          {
            actionType: 'death',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingUnidentifiedKind: 'mercenary_or_star',
          },
          {
            consequenceType: 'casualty_avoided',
            consequenceTeamCode: 'awy',
            consequenceSourceBblId: MATCH_BBL_ID,
            consequenceUnidentifiedKind: 'journeyman',
            consequenceAvoidedBy: 'apothecary',
            consequenceAvoidedSeverity: 'death',
          },
        ],
      },
    );

    expect(captured[0]).toMatchObject({
      actionType: 'death',
      actingTeamEraId: HOME_TEAM_ERA_ID,
      actingUnidentifiedKind: 'mercenary_or_star',
    });
    expect(captured[1]).toMatchObject({
      consequenceType: 'casualty_avoided',
      consequenceTeamEraId: AWAY_TEAM_ERA_ID,
      consequenceUnidentifiedKind: 'journeyman',
      consequenceAvoidedBy: 'apothecary',
      consequenceAvoidedSeverity: 'death',
    });
    expect(externalIds(captured)[1]).toBe('89-awy-cas-avoided-0');
  });

  it('emits an external id from each side of a merged avoided casualty', async () => {
    // A merged event carries both actionType and consequenceType, and each
    // side has its own occurrence identity (team, category, index). Both are
    // persisted, action side first, so a re-import whose correlation decision
    // changes can still reconcile the row from either side.
    const { captured } = await runImport(
      makeEvents({}),
      { killer: 11 },
      {
        correlatedEvents: [
          {
            actionType: 'death',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingPid: 'killer',
            consequenceType: 'casualty_avoided',
            consequenceTeamCode: 'awy',
            consequenceSourceBblId: MATCH_BBL_ID,
            consequenceAvoidedBy: 'regeneration',
            consequenceAvoidedSeverity: 'death',
          },
        ],
      },
    );

    expect(captured[0]).toMatchObject({
      actionType: 'death',
      consequenceType: 'casualty_avoided',
      consequenceAvoidedBy: 'regeneration',
      consequenceAvoidedSeverity: 'death',
    });
    expect(captured[0]?.externalIds).toEqual([
      { externalSystemId: BBL_SYSTEM_ID, externalId: '89-hme-death-0' },
      { externalSystemId: BBL_SYSTEM_ID, externalId: '89-awy-cas-avoided-0' },
    ]);
  });

  it('shares one occurrence counter per team and category across merged and non-merged sides', async () => {
    // The merged event's two sides and the two standalone occurrences all
    // draw from the same `${teamCode}-${category}` counters, in emission
    // order, so indices neither collide nor skip.
    const { captured } = await runImport(
      makeEvents({}),
      {},
      {
        correlatedEvents: [
          {
            actionType: 'casualty',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            consequenceType: 'casualty',
            consequenceTeamCode: 'awy',
            consequenceSourceBblId: MATCH_BBL_ID,
          },
          {
            actionType: 'casualty',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
          },
          {
            consequenceType: 'casualty',
            consequenceTeamCode: 'awy',
            consequenceSourceBblId: MATCH_BBL_ID,
          },
        ],
      },
    );

    expect(captured[0]?.externalIds).toEqual([
      { externalSystemId: BBL_SYSTEM_ID, externalId: '89-hme-cas-0' },
      { externalSystemId: BBL_SYSTEM_ID, externalId: '89-awy-cas-0' },
    ]);
    // Action-only: exactly one id, from the next index of the shared counter.
    expect(captured[1]?.externalIds).toEqual([
      { externalSystemId: BBL_SYSTEM_ID, externalId: '89-hme-cas-1' },
    ]);
    // Consequence-only: exactly one id, likewise.
    expect(captured[2]?.externalIds).toEqual([
      { externalSystemId: BBL_SYSTEM_ID, externalId: '89-awy-cas-1' },
    ]);
  });

  it('omits the unidentified-kind and avoided-casualty fields entirely when the emitted event carries no tags', async () => {
    const { captured } = await runImport(
      makeEvents({}),
      { p1: 11 },
      {
        correlatedEvents: [
          {
            actionType: 'touchdown',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingPid: 'p1',
          },
        ],
      },
    );

    expect(captured[0]).not.toHaveProperty('actingUnidentifiedKind');
    expect(captured[0]).not.toHaveProperty('consequenceUnidentifiedKind');
    expect(captured[0]).not.toHaveProperty('consequenceAvoidedBy');
    expect(captured[0]).not.toHaveProperty('consequenceAvoidedSeverity');
  });

  it('reports each parser annotation error as a non-fatal import error', async () => {
    const { resultArgs } = await runImport(
      makeEvents({
        annotationErrors: [
          {
            label: 'Killers',
            side: 'home',
            text: 'victim eaten by the crowd',
            reason: 'unrecognised',
          },
          {
            label: 'Death',
            side: 'away',
            text: 'foul',
            reason: 'misplaced',
          },
        ],
      }),
    );

    expect(resultArgs.errors).toHaveLength(2);
    expect(resultArgs.errors[0]?.message).toContain(
      'victim eaten by the crowd',
    );
    expect(resultArgs.errors[0]?.message).toContain('Killers');
    expect(resultArgs.errors[0]?.message).toContain(
      'the text is not a known annotation',
    );
    expect(resultArgs.errors[1]?.message).toContain(
      'the annotation cannot apply to this kind of row',
    );
  });

  it('still imports a match whose cells also contain an unusable annotation', async () => {
    const { captured, resultArgs } = await runImport(
      makeEvents({
        annotationErrors: [
          { label: 'Death', side: 'away', text: 'foul', reason: 'misplaced' },
        ],
      }),
      { p1: 11 },
      {
        correlatedEvents: [
          {
            actionType: 'touchdown',
            actingTeamCode: 'hme',
            actingSourceBblId: MATCH_BBL_ID,
            actingPid: 'p1',
          },
        ],
      },
    );

    expect(captured).toHaveLength(1);
    expect(resultArgs.imported).toBe(1);
  });

  it('records no annotation errors for a page that parsed cleanly', async () => {
    const { resultArgs } = await runImport(makeEvents({}));

    expect(resultArgs.errors).toEqual([]);
  });

  describe('error reporting and per-run behaviour', () => {
    const teamsByCode = new Map([
      ['hme', homeTeam],
      ['awy', awayTeam],
    ]);

    const touchdownFor = (sourceBblId: string): EmittedEvent => ({
      actionType: 'touchdown',
      actingTeamCode: 'hme',
      actingSourceBblId: sourceBblId,
    });

    async function runMatches(options: {
      bblIds: string[];
      eventBblIds?: string[];
      teamsByCode?: Map<string, UpsertTeam>;
      flushed?: number;
      arrange?: (mocks: Mocks) => void;
    }) {
      const { service, mocks } = await makeService();
      mocks.matchListReader.getMatchesByCompetitionId.mockResolvedValue(
        new Map([
          ['3', options.bblIds.map((bblId) => ({ bblId, date: new Date(0) }))],
        ]),
      );
      mocks.eventsReader.getMatchEventsByBblId.mockResolvedValue(
        new Map(
          (options.eventBblIds ?? options.bblIds).map((bblId) => [
            bblId,
            { ...makeEvents({}), bblId },
          ]),
        ),
      );
      mocks.teamsImport.upsert.mockResolvedValue(
        makeTeamRecord([{ id: 5, eraId: 200 }]),
      );
      mocks.matchEventsImport.addToBatch.mockResolvedValue(1);
      mocks.matchEventsImport.flushBatch.mockResolvedValue(
        options.flushed ?? 0,
      );
      options.arrange?.(mocks);

      await service.importMatchEvents({
        competitionsByBblId: new Map([['3', competition]]),
        teamsByCode: options.teamsByCode ?? teamsByCode,
        matchIdsByBblId: new Map(
          options.bblIds.map((bblId, i) => [bblId, i + 1]),
        ),
        playerIdsByPid: new Map(),
      });

      return { mocks, args: resultArgsOf(mocks.resultSpy) };
    }

    it('reports which competition and match had no imported match id', async () => {
      const { resultArgs: args } = await runImport(
        makeEvents({}),
        {},
        { matchIdsByBblId: new Map() },
      );

      expect(args.errors).toEqual([
        {
          item: { competition: competition.name, match: MATCH_BBL_ID },
          message: `Skipping match events for match "${MATCH_BBL_ID}" in competition "${competition.name}": it has no imported match id.`,
        },
      ]);
    });

    it('reports which competition and match had unresolved team eras', async () => {
      const { resultArgs: args } = await runImport(
        makeEvents({}),
        {},
        { upsertTeam: () => Promise.resolve(undefined) },
      );

      expect(args.errors).toContainEqual({
        item: { competition: competition.name, match: MATCH_BBL_ID },
        message: `Skipping match events for match "${MATCH_BBL_ID}" in competition "${competition.name}": could not resolve all team eras.`,
      });
    });

    it('reports an unknown team code against its competition and code', async () => {
      const { resultArgs: args } = await runImport(
        makeEvents({}),
        {},
        { teamsByCode: new Map([['hme', homeTeam]]) },
      );

      expect(args.errors).toContainEqual({
        item: { competition: competition.name, team: 'awy' },
        message: `Could not resolve team id "awy" to an imported team while importing events for competition "${competition.name}".`,
      });
    });

    it('reports a pid with no imported id against its match and pid', async () => {
      const { resultArgs: args, mocks } = await runImport(
        makeEvents({}),
        {},
        {
          correlatedEvents: [
            {
              actionType: 'touchdown',
              actingTeamCode: 'hme',
              actingSourceBblId: MATCH_BBL_ID,
              actingPid: 'ghost',
            },
          ],
        },
      );

      expect(mocks.warningSpy).toHaveBeenCalledWith({
        item: { match: MATCH_BBL_ID, pid: 'ghost' },
        message: `Player pid "ghost" in match "${MATCH_BBL_ID}" has no imported id; emitting the event without a player, so any stored one is kept.`,
      });
      expect(args.errors).toEqual([
        {
          item: { match: MATCH_BBL_ID, pid: 'ghost' },
          message: `Player pid "ghost" in match "${MATCH_BBL_ID}" has no imported id; emitting the event without a player, so any stored one is kept.`,
          kind: 'warning',
        },
      ]);
    });

    it('reports an annotation error against its match and row label', async () => {
      const { resultArgs: args } = await runImport(
        makeEvents({
          annotationErrors: [
            {
              label: 'Killers',
              side: 'home',
              text: 'odd',
              reason: 'misplaced',
            },
          ],
        }),
      );

      expect(args.errors).toHaveLength(1);
      expect(args.errors[0]?.item).toEqual({
        match: MATCH_BBL_ID,
        row: 'Killers',
      });
    });

    it('adds the count of events sent by the trailing flush to the imported total', async () => {
      const { args } = await runMatches({
        bblIds: ['89'],
        flushed: 3,
        arrange: (mocks) => {
          mocks.correlation.correlateEvents.mockReturnValue([
            touchdownFor('89'),
          ]);
        },
      });

      expect(args.imported).toBe(4);
    });

    it('skips a match that has no event pages without combining anything', async () => {
      const { mocks, args } = await runMatches({
        bblIds: ['89'],
        eventBblIds: [],
      });

      expect(mocks.correlation.combineOccurrences).not.toHaveBeenCalled();
      expect(mocks.teamsImport.upsert).not.toHaveBeenCalled();
      expect(args.errors).toEqual([]);
    });

    it('records a failure for a match whose import throws and goes on to the next match', async () => {
      const { args } = await runMatches({
        bblIds: ['89', '90', '91'],
        arrange: (mocks) => {
          mocks.correlation.combineOccurrences
            .mockImplementationOnce(() => {
              throw new Error('boom');
            })
            .mockImplementationOnce(() => {
              // eslint-disable-next-line @typescript-eslint/only-throw-error
              throw 'plain';
            });
          mocks.correlation.correlateEvents.mockReturnValue([
            touchdownFor('91'),
          ]);
        },
      });

      expect(args.errors).toEqual([
        {
          item: { competition: competition.name, match: '89' },
          message: 'Failed to import events for match "89": boom',
        },
        {
          item: { competition: competition.name, match: '90' },
          message: 'Failed to import events for match "90": plain',
        },
      ]);
      expect(args.imported).toBe(1);
    });

    it('stops on an unreachable API instead of recording the match', async () => {
      const unreachable = new ApiUnreachableError({
        consecutiveFailures: 3,
        cause: new TypeError('fetch failed'),
      });

      await expect(
        runMatches({
          bblIds: ['89', '90'],
          arrange: (mocks) => {
            mocks.correlation.combineOccurrences.mockImplementation(() => {
              throw unreachable;
            });
            mocks.recorder.rethrowIfApiUnreachable.mockImplementation(() => {
              throw unreachable;
            });
          },
        }),
      ).rejects.toBe(unreachable);
    });

    it('resolves each team once per competition and picks the era of the competition', async () => {
      const captured: UpsertMatchEvent[] = [];
      const { mocks } = await runMatches({
        bblIds: ['89', '90'],
        arrange: (m) => {
          m.teamsImport.upsert.mockResolvedValue(
            makeTeamRecord([
              { id: 1, eraId: 999 },
              { id: HOME_TEAM_ERA_ID, eraId: 200 },
            ]),
          );
          m.correlation.correlateEvents
            .mockReturnValueOnce([touchdownFor('89')])
            .mockReturnValueOnce([touchdownFor('90')]);
          m.matchEventsImport.addToBatch.mockImplementation((_batch, data) => {
            captured.push(data);
            return Promise.resolve(1);
          });
        },
      });

      expect(mocks.teamsImport.upsert).toHaveBeenCalledTimes(2);
      expect(captured).toHaveLength(2);
      expect(captured[0]?.actingTeamEraId).toBe(HOME_TEAM_ERA_ID);
      expect(captured[1]?.actingTeamEraId).toBe(HOME_TEAM_ERA_ID);
    });

    it('remembers an unresolvable team and reports it only once per competition', async () => {
      const { args } = await runMatches({
        bblIds: ['89', '90'],
        teamsByCode: new Map([['hme', homeTeam]]),
      });

      const messages = args.errors.map((e) => e.message);
      expect(
        messages.filter((m) => m.startsWith('Could not resolve team id "awy"')),
      ).toHaveLength(1);
      expect(
        messages.filter((m) => m.includes('could not resolve all team eras')),
      ).toHaveLength(2);
    });

    it('leaves out every field the emitted event does not carry', async () => {
      const { captured } = await runImport(
        makeEvents({}),
        {},
        {
          correlatedEvents: [
            {
              consequenceType: 'death',
              consequenceTeamCode: 'awy',
              consequenceSourceBblId: MATCH_BBL_ID,
            },
            touchdownFor(MATCH_BBL_ID),
          ],
        },
      );

      expect(captured[0]).toStrictEqual({
        matchId: MATCH_DB_ID,
        consequenceType: 'death',
        consequenceTeamEraId: AWAY_TEAM_ERA_ID,
        externalIds: [
          { externalSystemId: BBL_SYSTEM_ID, externalId: '89-awy-death-0' },
        ],
        computeSppValue: true,
      });
      expect(captured[1]).toStrictEqual({
        matchId: MATCH_DB_ID,
        actionType: 'touchdown',
        actingTeamEraId: HOME_TEAM_ERA_ID,
        externalIds: [
          { externalSystemId: BBL_SYSTEM_ID, externalId: '89-hme-td-0' },
        ],
        computeSppValue: true,
      });
    });
  });
});
