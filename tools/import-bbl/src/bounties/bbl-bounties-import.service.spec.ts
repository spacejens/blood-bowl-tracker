import { BBL_EXTERNAL_SYSTEM_NAME } from '@blood-bowl-tracker/import';
import { defined } from '@blood-bowl-tracker/test-support';
import { describe, expect, it } from 'vitest';

import { era } from '../shared/curated-era.test-helpers';
import {
  activeCard,
  BBL_SYSTEM_ID,
  CANNED_PAGE_PARSE_ERROR,
  makeService,
  MATCH_DB_ID,
  MATCH_ERA_ID,
  options,
  paidCard,
  PLAYER_ERA_ID,
  resultArgs,
} from './bbl-bounties-import.test-helpers';

const bblId = (externalId: string) => [
  { externalSystemId: BBL_SYSTEM_ID, externalId },
];

describe('BblBountiesImportService', () => {
  describe('active-page bounties', () => {
    it("imports a bounty as escaped at the end of the player's ended era (the start of the day after its last day)", async () => {
      const { service, captured } = await makeService([[activeCard()]]);

      await service.importBounties(options());

      expect(captured).toEqual([
        {
          playerId: 9001,
          payingTeamEraId: 501,
          amount: 70000,
          reason: 'Olaf need a good stomping!',
          outcome: 'escaped_era_ended',
          settledAt: new Date('2024-07-01T00:00:00.000Z'),
          externalIds: bblId('4482-dri-1'),
        },
      ]);
    });

    it("leaves a bounty active when the player's era has no end date", async () => {
      const { service, captured } = await makeService([[activeCard()]]);

      await service.importBounties(
        options({
          erasByName: new Map([
            ['Ongoing', era({ id: PLAYER_ERA_ID, endDate: null })],
          ]),
        }),
      );

      expect(captured).toHaveLength(1);
      const bounty = defined(captured[0]);
      expect(bounty.outcome).toBe('active');
      expect('settledAt' in bounty).toBe(false);
    });

    it("leaves a bounty active when the player's era ends on a day still ahead", async () => {
      const { service, captured } = await makeService([[activeCard()]]);

      await service.importBounties(
        options({
          erasByName: new Map([
            ['Future', era({ id: PLAYER_ERA_ID, endDate: '2999-12-31' })],
          ]),
        }),
      );

      expect(captured).toHaveLength(1);
      const bounty = defined(captured[0]);
      expect(bounty.outcome).toBe('active');
      expect('settledAt' in bounty).toBe(false);
    });

    it("looks the paying team era up in the player's era", async () => {
      const { service, mocks } = await makeService([[activeCard()]]);
      const opts = options();

      await service.importBounties(opts);

      expect(mocks.teamEra.resolve).toHaveBeenCalledWith(
        {
          teamCode: 'dri',
          eraId: PLAYER_ERA_ID,
          context: expect.objectContaining({
            teamsByCode: opts.teamsByCode,
            eraById: new Map([
              [PLAYER_ERA_ID, opts.erasByName.get('Second era')],
            ]),
          }) as unknown,
        },
        expect.any(Array),
      );
    });

    it("imports a donation with the fallback team era the lookup answers when the team has none in the player's era", async () => {
      const { service, mocks, captured } = await makeService([[activeCard()]]);
      mocks.teamEra.resolve.mockResolvedValue(777);

      await service.importBounties(options());

      expect(captured.map((b) => b.payingTeamEraId)).toEqual([777]);
      expect(resultArgs(mocks.resultSpy).errors).toEqual([]);
    });

    it("skips a card and reports it when the player's era is unknown", async () => {
      const { service, mocks, captured } = await makeService([[activeCard()]]);

      await service.importBounties(options({ erasByName: new Map() }));

      expect(captured).toEqual([]);
      expect(resultArgs(mocks.resultSpy).errors).toEqual([
        expect.objectContaining({
          item: { pid: '4482' },
          message: expect.stringMatching(/player 4482.*era/v) as unknown,
        }),
      ]);
    });
  });

  describe('paid-page bounties', () => {
    it('imports each donation as claimed in its match, on the match date, by the collecting team era', async () => {
      const { service, captured } = await makeService([[paidCard()]]);

      await service.importBounties(options());

      const settlement = {
        outcome: 'claimed',
        settledAt: new Date(Date.UTC(2015, 10, 20)),
        claimingTeamEraId: 504,
        claimingMatchId: MATCH_DB_ID,
        claimingPlayerId: null,
      };
      expect(captured).toEqual([
        {
          playerId: 9002,
          payingTeamEraId: 502,
          amount: 50000,
          reason: 'ORKS ONLY!',
          ...settlement,
          externalIds: bblId('27-vor-1'),
        },
        {
          playerId: 9002,
          payingTeamEraId: 503,
          amount: 100000,
          reason: 'Pension her.',
          ...settlement,
          externalIds: bblId('27-zhu-1'),
        },
      ]);
    });

    it("looks the collecting team era up in the match's era, and paying team eras in the player's", async () => {
      const { service, mocks } = await makeService([[paidCard()]]);

      await service.importBounties(options());

      const asked = mocks.teamEra.resolve.mock.calls.map(([request]) => [
        request.teamCode,
        request.eraId,
      ]);
      expect(asked).toEqual(
        expect.arrayContaining([
          ['fro', MATCH_ERA_ID],
          ['vor', PLAYER_ERA_ID],
          ['zhu', PLAYER_ERA_ID],
        ]),
      );
    });

    it('names the killer when the match deaths prove one', async () => {
      const { service, mocks, captured } = await makeService([[paidCard()]]);
      mocks.killer.provenKillerPid.mockReturnValue('77');

      await service.importBounties(options());

      expect(mocks.killer.provenKillerPid).toHaveBeenCalledWith({
        deaths: [{ victimPid: '27', causerPid: '77', causerTeamCode: 'fro' }],
        victimPid: '27',
        collectingTeamCode: 'fro',
      });
      expect(captured.map((b) => b.claimingPlayerId)).toEqual([9077, 9077]);
    });

    it('leaves the killer out, keeping any stored one, when the proven killer was not imported', async () => {
      const { service, mocks, captured } = await makeService([[paidCard()]]);
      mocks.killer.provenKillerPid.mockReturnValue('88');

      await service.importBounties(options());

      expect(captured).toHaveLength(2);
      for (const bounty of captured) {
        expect(bounty).not.toHaveProperty('claimingPlayerId');
        expect(bounty).toMatchObject({
          outcome: 'claimed',
          claimingTeamEraId: 504,
          claimingMatchId: MATCH_DB_ID,
        });
      }
    });

    it('names the killer as unknown when the match events prove none', async () => {
      const { service, mocks, captured } = await makeService([[paidCard()]]);
      mocks.killer.provenKillerPid.mockReturnValue(undefined);

      await service.importBounties(options());

      expect(captured).toHaveLength(2);
      for (const bounty of captured) {
        expect(bounty).toHaveProperty('claimingPlayerId', null);
      }
    });

    it('asks for proof with no deaths when the match recorded none', async () => {
      const { service, mocks } = await makeService([[paidCard()]]);

      await service.importBounties(options({ deathsByMatchId: new Map() }));

      expect(mocks.killer.provenKillerPid).toHaveBeenCalledWith(
        expect.objectContaining({ deaths: [] }),
      );
    });

    it('skips a card and reports it when its match was not imported', async () => {
      const { service, mocks, captured } = await makeService([[paidCard()]]);

      await service.importBounties(
        options({ importedMatchesByBblId: new Map() }),
      );

      expect(captured).toEqual([]);
      expect(resultArgs(mocks.resultSpy).errors).toEqual([
        expect.objectContaining({
          item: { pid: '27' },
          message: expect.stringMatching(/player 27.*match 1034/v) as unknown,
        }),
      ]);
    });

    it("claims with the fallback team era the lookup answers when the collecting team has none in the match's era", async () => {
      const { service, mocks, captured } = await makeService([[paidCard()]]);
      mocks.teamEra.resolve.mockImplementation((request) =>
        Promise.resolve(request.teamCode === 'fro' ? 888 : 600),
      );

      await service.importBounties(options());

      expect(captured.map((b) => b.claimingTeamEraId)).toEqual([888, 888]);
      expect(resultArgs(mocks.resultSpy).errors).toEqual([]);
    });

    it('skips a card and reports it when the collecting team has no team era to fall back to', async () => {
      const { service, mocks, captured } = await makeService([[paidCard()]]);
      mocks.teamEra.resolve.mockImplementation((request) =>
        Promise.resolve(request.teamCode === 'fro' ? undefined : 600),
      );

      await service.importBounties(options());

      expect(captured).toEqual([]);
      expect(resultArgs(mocks.resultSpy).errors).toEqual([
        expect.objectContaining({
          item: { pid: '27' },
          message: expect.stringMatching(/player 27.*"fro"/v) as unknown,
        }),
      ]);
    });
  });

  describe('donations', () => {
    it('stores a donation without a reason with the placeholder reason', async () => {
      const { service, captured } = await makeService([
        [activeCard({ donations: [{ amount: 70000, teamCode: 'dri' }] })],
      ]);

      await service.importBounties(options());

      expect(captured[0]?.reason).toBe('...');
    });

    it("numbers each team's donations on a card in page order", async () => {
      const { service, captured } = await makeService([
        [
          activeCard({
            total: 60000,
            donations: [
              { amount: 10000, teamCode: 'dri', reason: 'a' },
              { amount: 20000, teamCode: 'vor', reason: 'b' },
              { amount: 30000, teamCode: 'dri', reason: 'c' },
            ],
          }),
        ],
      ]);

      await service.importBounties(options());

      expect(captured.map((b) => b.externalIds[0]?.externalId)).toEqual([
        '4482-dri-1',
        '4482-vor-1',
        '4482-dri-2',
      ]);
    });

    it('skips a donation and reports it when the paying team has no team era to fall back to', async () => {
      const { service, mocks, captured } = await makeService([[paidCard()]]);
      mocks.teamEra.resolve.mockImplementation((request) =>
        Promise.resolve(request.teamCode === 'zhu' ? undefined : 600),
      );

      await service.importBounties(options());

      expect(captured.map((b) => b.externalIds[0]?.externalId)).toEqual([
        '27-vor-1',
      ]);
      expect(resultArgs(mocks.resultSpy).errors).toEqual([
        expect.objectContaining({
          item: { pid: '27', team: 'zhu' },
          message: expect.stringMatching(/"zhu".*player 27/v) as unknown,
        }),
      ]);
    });

    it('imports a paid card with no donations as one claimed bounty with no paying team', async () => {
      const { service, mocks, captured } = await makeService([
        [paidCard({ pid: '27', total: 50000, donations: [] })],
      ]);

      await service.importBounties(options());

      expect(captured).toEqual([
        {
          playerId: 9002,
          payingTeamEraId: null,
          amount: 50000,
          reason: '...',
          outcome: 'claimed',
          settledAt: new Date(Date.UTC(2015, 10, 20)),
          claimingTeamEraId: 504,
          claimingMatchId: MATCH_DB_ID,
          claimingPlayerId: null,
          externalIds: bblId('27-unknown-1'),
        },
      ]);
      expect(resultArgs(mocks.resultSpy).errors).toEqual([]);
    });

    it('settles an active card with no donations like any other active card', async () => {
      const { service, captured } = await makeService([
        [activeCard({ total: 30000, donations: [] })],
      ]);

      await service.importBounties(options());

      expect(captured).toEqual([
        expect.objectContaining({
          playerId: 9001,
          payingTeamEraId: null,
          amount: 30000,
          outcome: 'escaped_era_ended',
          externalIds: bblId('4482-unknown-1'),
        }),
      ]);
    });

    it('looks up no paying team era for a card with no donations', async () => {
      const { service, mocks } = await makeService([
        [paidCard({ total: 50000, donations: [] })],
      ]);

      await service.importBounties(options());

      const asked = mocks.teamEra.resolve.mock.calls.map(
        ([request]) => request.teamCode,
      );
      expect(asked).toEqual(['fro']);
    });

    it('skips a card with no donations when its player was not imported', async () => {
      const { service, mocks, captured } = await makeService([
        [paidCard({ pid: '5555', total: 50000, donations: [] })],
      ]);

      await service.importBounties(options());

      expect(captured).toEqual([]);
      expect(resultArgs(mocks.resultSpy).errors).toEqual([
        expect.objectContaining({ item: { pid: '5555' } }),
      ]);
    });

    it('reports a card whose donations do not add up to its total, and imports them as listed', async () => {
      const { service, mocks, captured } = await makeService([
        [activeCard({ total: 90000 })],
      ]);

      await service.importBounties(options());

      expect(captured).toHaveLength(1);
      expect(resultArgs(mocks.resultSpy).errors).toEqual([
        expect.objectContaining({
          item: { pid: '4482' },
          message: expect.stringMatching(/70000.*90000/v) as unknown,
        }),
      ]);
    });

    it('skips a card and reports it when its player was not imported', async () => {
      const { service, mocks, captured } = await makeService([
        [activeCard({ pid: '5555' })],
      ]);

      await service.importBounties(options());

      expect(captured).toEqual([]);
      expect(resultArgs(mocks.resultSpy).errors).toEqual([
        expect.objectContaining({
          item: { pid: '5555' },
          message: expect.stringMatching(
            /player 5555.*not imported/v,
          ) as unknown,
        }),
      ]);
    });
  });

  describe('the run', () => {
    it('sends identical payloads on a second run', async () => {
      const { service, captured } = await makeService([
        [activeCard()],
        [paidCard()],
      ]);

      await service.importBounties(options());
      const first = [...captured];
      captured.length = 0;
      await service.importBounties(options());

      expect(captured).toEqual(first);
      expect(first).toHaveLength(3);
    });

    it('sends an identical payer-less payload on a second run', async () => {
      const { service, captured } = await makeService([
        [activeCard({ total: 30000, donations: [] })],
      ]);

      await service.importBounties(options());
      const first = [...captured];
      captured.length = 0;
      await service.importBounties(options());

      expect(captured).toEqual(first);
      expect(first).toEqual([
        expect.objectContaining({
          payingTeamEraId: null,
          externalIds: bblId('4482-unknown-1'),
        }),
      ]);
    });

    it('sends every bounty through one batch, flushed once at the end, and counts what both imported', async () => {
      const { service, mocks, batch } = await makeService([[paidCard()]]);
      mocks.bountiesImport.addToBatch.mockResolvedValue(0);
      mocks.bountiesImport.flushBatch.mockResolvedValue(2);

      await service.importBounties(options());

      const { imported, errors } = resultArgs(mocks.resultSpy);
      expect(mocks.bountiesImport.createBatch).toHaveBeenCalledTimes(1);
      expect(mocks.bountiesImport.createBatch).toHaveBeenCalledWith(errors);
      expect(mocks.bountiesImport.flushBatch).toHaveBeenCalledTimes(1);
      expect(mocks.bountiesImport.flushBatch).toHaveBeenCalledWith(batch);
      expect(imported).toBe(2);
    });

    it('reads both bounty pages', async () => {
      const { service, mocks, pages } = await makeService([
        [activeCard()],
        [paidCard()],
      ]);

      await service.importBounties(options());

      expect(mocks.sourceReader.pages).toHaveBeenCalledWith('bo');
      expect(mocks.parser.parseBountyPage.mock.calls.map(([p]) => p)).toEqual(
        pages,
      );
    });

    it('records a page the parser cannot read and goes on with the next page', async () => {
      const { service, mocks, captured, pages } = await makeService([
        [activeCard()],
        [paidCard()],
      ]);
      const failure = new Error('no player link');
      mocks.parser.parseBountyPage.mockImplementationOnce(() => {
        throw failure;
      });

      await service.importBounties(options());

      expect(mocks.pageParseError.build).toHaveBeenCalledWith(
        defined(pages[0]).params,
        'bounty',
        failure,
      );
      expect(resultArgs(mocks.resultSpy).errors).toEqual([
        CANNED_PAGE_PARSE_ERROR,
      ]);
      expect(captured).toHaveLength(2);
    });

    it('flushes the batch even when sending a bounty throws', async () => {
      const { service, mocks } = await makeService([[activeCard()]]);
      mocks.bountiesImport.addToBatch.mockRejectedValue(new Error('boom'));

      await expect(service.importBounties(options())).rejects.toThrow('boom');
      expect(mocks.bountiesImport.flushBatch).toHaveBeenCalledTimes(1);
    });

    it('records the bootstrap failure and imports nothing when the external system cannot be upserted', async () => {
      const { service, mocks } = await makeService([[activeCard()]]);
      const error = {
        item: { externalSystems: [BBL_EXTERNAL_SYSTEM_NAME] },
        message: 'Failed to upsert external system: down',
      };
      mocks.bootstrap.bootstrap.mockResolvedValue({ ok: false, error });

      await service.importBounties(options());

      expect(resultArgs(mocks.resultSpy).errors).toEqual([error]);
      expect(mocks.parser.parseBountyPage).not.toHaveBeenCalled();
      expect(mocks.bountiesImport.createBatch).not.toHaveBeenCalled();
    });

    it('returns the ImportResult built by ImportResultService unchanged', async () => {
      const { service, mocks } = await makeService([[activeCard()]]);

      const { result } = await service.importBounties(options());

      expect(result).toBe(defined(mocks.resultSpy.mock.results[0]).value);
    });
  });
});
