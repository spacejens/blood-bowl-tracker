import {
  BountyNotActiveError,
  BountyNotFoundError,
} from '@blood-bowl-tracker/game-data';
import type { LabelledBounty } from '@blood-bowl-tracker/game-data-queries';
import { BountiesQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';

import { BountyOptionIdService } from './bounty-option-id.service';
import type { BountyErrorKind } from './bounty-reply.service';

/**
 * Resolves `/editbounty`'s and `/removebounty`'s `bounty` option to the
 * active bounty it names, and maps the store's typed errors (a bounty settled
 * between lookup and change) to the same error kinds.
 */
@Injectable()
export class ActiveBountyLookupService {
  constructor(
    private readonly queries: BountiesQueriesService,
    private readonly optionId: BountyOptionIdService,
  ) {}

  async find(
    value: string,
  ): Promise<{ bounty: LabelledBounty } | { error: BountyErrorKind }> {
    const id = this.optionId.parse(value);
    if (id === undefined) {
      return { error: 'bountyNotFound' };
    }
    const bounty = await this.queries.findLabelledById(id);
    if (bounty === undefined) {
      return { error: 'bountyNotFound' };
    }
    if (bounty.outcome !== 'active') {
      return { error: 'bountyNotActive' };
    }
    return { bounty };
  }

  errorKindOf(error: unknown): BountyErrorKind | undefined {
    if (error instanceof BountyNotFoundError) {
      return 'bountyNotFound';
    }
    if (error instanceof BountyNotActiveError) {
      return 'bountyNotActive';
    }
    return undefined;
  }
}
