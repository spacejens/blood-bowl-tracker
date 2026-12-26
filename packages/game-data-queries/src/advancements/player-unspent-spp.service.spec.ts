import type {
  KnownUnspentSpp,
  ModelledUnspentSpp,
} from '@blood-bowl-tracker/game-data';
import { UnspentSppService } from '@blood-bowl-tracker/game-data';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { PlayerUnspentSppService } from './player-unspent-spp.service';
import type { SettledUnspentSpp } from './player-unspent-spp.types';
import { StoredUnspentSppSettlementService } from './stored-unspent-spp-settlement.service';

const RANGE: KnownUnspentSpp = {
  status: 'known',
  totalSpp: 30,
  advancementsGained: 2,
  spentMin: 7,
  spentMax: 26,
  unspentMin: 4,
  unspentMax: 23,
  cheapestNextCost: 6,
  coversAnother: 'maybe',
};

const MODELLED: ModelledUnspentSpp = {
  pricingModel: 'kind_priced',
  result: RANGE,
  storedUnspentSpp: 10,
  nextCosts: [6, 8],
};

const SETTLED: SettledUnspentSpp = {
  ...RANGE,
  storedVerdict: 'settled',
  storedUnspentSpp: 10,
};

describe('PlayerUnspentSppService', () => {
  let service: PlayerUnspentSppService;
  let unspentSpp: MockProxy<UnspentSppService>;
  let settlement: MockProxy<StoredUnspentSppSettlementService>;

  beforeEach(async () => {
    unspentSpp = mock<UnspentSppService>();
    settlement = mock<StoredUnspentSppSettlementService>();
    settlement.settle.mockReturnValue(SETTLED);
    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayerUnspentSppService,
        { provide: UnspentSppService, useValue: unspentSpp },
        { provide: StoredUnspentSppSettlementService, useValue: settlement },
      ],
    }).compile();
    service = moduleRef.get(PlayerUnspentSppService);
  });

  it('settles the modelled range against the stored figure', async () => {
    unspentSpp.modelledForPlayers.mockResolvedValue(new Map([[1, MODELLED]]));

    expect(await service.forPlayer(1)).toBe(SETTLED);
    // No total override: the stored total is what the player has.
    expect(unspentSpp.modelledForPlayers).toHaveBeenCalledWith([1]);
    expect(settlement.settle).toHaveBeenCalledWith(RANGE, {
      stored: 10,
      nextCosts: [6, 8],
    });
  });

  it('passes an unknown result through without settling it', async () => {
    const unknown = { status: 'unknown', reason: 'star_player' } as const;
    unspentSpp.modelledForPlayers.mockResolvedValue(
      new Map([
        [
          1,
          {
            pricingModel: undefined,
            result: unknown,
            storedUnspentSpp: 10,
            nextCosts: [],
          },
        ],
      ]),
    );

    expect(await service.forPlayer(1)).toEqual(unknown);
    expect(settlement.settle).not.toHaveBeenCalled();
  });

  it('returns undefined for a player that does not exist', async () => {
    unspentSpp.modelledForPlayers.mockResolvedValue(new Map());

    expect(await service.forPlayer(5)).toBeUndefined();
  });

  it('keys a batch by player id', async () => {
    unspentSpp.modelledForPlayers.mockResolvedValue(
      new Map([
        [1, MODELLED],
        [2, MODELLED],
      ]),
    );

    expect(await service.forPlayers([1, 2, 3])).toEqual(
      new Map([
        [1, SETTLED],
        [2, SETTLED],
      ]),
    );
    expect(unspentSpp.modelledForPlayers).toHaveBeenCalledTimes(1);
  });
});
