import { players } from '@blood-bowl-tracker/db';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { FillCharacteristicNamesService } from '@blood-bowl-tracker/manual-batch';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { renderedWhere, renderSql } from './fill-query.test-helpers';
import { FillRowShapesService } from './fill-row-shapes.service';
import { LastingInjuryRepairQueriesService } from './lasting-injury-repair-queries.service';

const FORMATS = {
  moveFormat: 'bare',
  strengthFormat: 'bare',
  agilityFormat: 'plus',
  passingFormat: 'absent',
  armourFormat: 'plus',
} as const;
const PLAYER = {
  playerId: 5,
  tpId: '929761',
  positionId: 30,
  eraId: 4,
  move: 6,
  strength: 3,
  agility: 3,
  passing: null,
  armour: 8,
};

describe('LastingInjuryRepairQueriesService', () => {
  let service: LastingInjuryRepairQueriesService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      // FillRowShapesService is a pure chain: passed real.
      providers: [
        LastingInjuryRepairQueriesService,
        FillRowShapesService,
        FillCharacteristicNamesService,
      ],
    }).compile();
    service = moduleRef.get(LastingInjuryRepairQueriesService);
  });

  it("resolves the rules set as PositionRulesSetsService.findCharacteristicsContext does: the last-listed with the position's row", async () => {
    const { db, chains } = mockDb(
      [PLAYER, { ...PLAYER, playerId: 6, tpId: '929762', eraId: 9 }],
      [
        { playerId: 5, characteristic: 'MA' },
        { playerId: 5, characteristic: 'AV' },
      ],
      [
        {
          eraRulesSetId: 12,
          eraId: 4,
          rulesSetId: 8,
          ...FORMATS,
          agilityFormat: 'bare',
        },
        { eraRulesSetId: 11, eraId: 4, rulesSetId: 7, ...FORMATS },
      ],
      [
        {
          positionId: 30,
          rulesSetId: 7,
          move: 6,
          strength: 3,
          agility: 3,
          passing: null,
          armour: 9,
        },
      ],
    );

    await expect(service.candidates(db)).resolves.toEqual([
      {
        player: { system: 'tourplay.net', id: '929761' },
        line: { ma: 6, st: 3, ag: 3, pa: null, av: 8 },
        increases: ['ma', 'av'],
        context: {
          formats: {
            ma: 'bare',
            st: 'bare',
            ag: 'plus',
            pa: 'absent',
            av: 'plus',
          },
          baseline: { ma: 6, st: 3, ag: 3, pa: null, av: 9 },
        },
      },
      {
        player: { system: 'tourplay.net', id: '929762' },
        line: { ma: 6, st: 3, ag: 3, pa: null, av: 8 },
        increases: [],
        context: undefined,
      },
    ]);

    const playersWhere = renderedWhere(defined(chains[0]));
    expect(playersWhere.sql).toContain('not (');
    expect(playersWhere.sql).toContain('"players"."move_reduction_count" = $');
    expect(playersWhere.sql).toContain(
      '"players"."armour_reduction_count" = $',
    );
    expect(playersWhere.params).toEqual(
      expect.arrayContaining(['tourplay.net', false, 'stat_reduction_ma']),
    );
    const increases = renderedWhere(defined(chains[1]));
    expect(increases.sql).toContain(
      '"player_advancements"."characteristic" is not null',
    );
    expect(increases.params).toEqual(
      expect.arrayContaining([5, 6, false, 'characteristic']),
    );
    expect(renderedWhere(defined(chains[2])).params).toEqual([4, 9]);
    expect(db.selectDistinctOn).toHaveBeenCalledWith(
      [players.id],
      expect.anything(),
    );
    const selected = defined(
      (db.select as unknown as { mock: { calls: unknown[][] } }).mock
        .calls[0]?.[0],
    ) as { characteristic: unknown };
    expect(renderSql(selected.characteristic).sql).toContain(
      '"player_advancements"."characteristic"',
    );
    expect(renderedWhere(defined(chains[3])).params).toEqual([30, 8, 7]);
  });

  it("ignores another position's start line under the same rules set", async () => {
    const { db } = mockDb(
      [PLAYER],
      [],
      [{ eraRulesSetId: 11, eraId: 4, rulesSetId: 7, ...FORMATS }],
      [
        {
          positionId: 31,
          rulesSetId: 7,
          move: 5,
          strength: 4,
          agility: 4,
          passing: null,
          armour: 10,
        },
        {
          positionId: 30,
          rulesSetId: 7,
          move: 6,
          strength: 3,
          agility: 3,
          passing: null,
          armour: 9,
        },
      ],
    );

    const [candidate] = await service.candidates(db);

    expect(candidate?.context?.baseline).toEqual({
      ma: 6,
      st: 3,
      ag: 3,
      pa: null,
      av: 9,
    });
  });

  it('falls back to the last-listed rules set with no start line when none has a row for the position', async () => {
    const { db } = mockDb(
      [PLAYER],
      [],
      [
        {
          eraRulesSetId: 12,
          eraId: 4,
          rulesSetId: 8,
          ...FORMATS,
          agilityFormat: 'bare',
        },
        { eraRulesSetId: 11, eraId: 4, rulesSetId: 7, ...FORMATS },
      ],
      [],
    );

    const [candidate] = await service.candidates(db);

    expect(candidate?.context).toEqual({
      formats: { ma: 'bare', st: 'bare', ag: 'bare', pa: 'absent', av: 'plus' },
      baseline: undefined,
    });
  });

  it('reads nothing further when no player was found', async () => {
    const { db, chains } = mockDb([]);

    await expect(service.candidates(db)).resolves.toEqual([]);

    expect(chains).toHaveLength(1);
  });

  it('reads no start lines when the eras list no rules set', async () => {
    const { db, chains } = mockDb([PLAYER], [], []);

    await expect(service.candidates(db)).resolves.toMatchObject([
      { context: undefined },
    ]);

    expect(chains).toHaveLength(3);
  });
});
