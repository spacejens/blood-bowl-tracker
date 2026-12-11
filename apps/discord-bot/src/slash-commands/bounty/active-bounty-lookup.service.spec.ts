import {
  BountyNotActiveError,
  BountyNotFoundError,
} from '@blood-bowl-tracker/game-data';
import type { LabelledBounty } from '@blood-bowl-tracker/game-data-queries';
import { BountiesQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { ActiveBountyLookupService } from './active-bounty-lookup.service';
import { BountyOptionIdService } from './bounty-option-id.service';

const ACTIVE: LabelledBounty = {
  id: 7,
  playerId: 2,
  playerName: 'Grim',
  payingTeamName: 'Reavers',
  amount: 50000,
  reason: 'Killed our thrower',
  outcome: 'active',
};

describe('ActiveBountyLookupService', () => {
  let service: ActiveBountyLookupService;
  let queries: MockProxy<BountiesQueriesService>;

  beforeEach(async () => {
    queries = mock<BountiesQueriesService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ActiveBountyLookupService,
        BountyOptionIdService,
        { provide: BountiesQueriesService, useValue: queries },
      ],
    }).compile();
    service = moduleRef.get(ActiveBountyLookupService);
  });

  it('finds an active bounty by its autocomplete id', async () => {
    queries.findLabelledById.mockResolvedValue(ACTIVE);

    await expect(service.find('7')).resolves.toEqual({ bounty: ACTIVE });
    expect(queries.findLabelledById).toHaveBeenCalledWith(7);
  });

  it('reports a typed value that is not an id as not found, without querying', async () => {
    await expect(service.find('Grim')).resolves.toEqual({
      error: 'bountyNotFound',
    });
    expect(queries.findLabelledById).not.toHaveBeenCalled();
  });

  it('reports an unknown id as not found', async () => {
    queries.findLabelledById.mockResolvedValue(undefined);

    await expect(service.find('99')).resolves.toEqual({
      error: 'bountyNotFound',
    });
  });

  it('reports a settled bounty as not active', async () => {
    queries.findLabelledById.mockResolvedValue({
      ...ACTIVE,
      outcome: 'removed',
    });

    await expect(service.find('7')).resolves.toEqual({
      error: 'bountyNotActive',
    });
  });

  it('maps the store’s typed errors to error kinds and nothing else', () => {
    expect(service.errorKindOf(new BountyNotFoundError('x'))).toBe(
      'bountyNotFound',
    );
    expect(service.errorKindOf(new BountyNotActiveError('x'))).toBe(
      'bountyNotActive',
    );
    expect(service.errorKindOf(new Error('db down'))).toBeUndefined();
  });
});
