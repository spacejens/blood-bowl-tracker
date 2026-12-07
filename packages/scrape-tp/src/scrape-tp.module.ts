import { Module } from '@nestjs/common';

import { TpFetcherService } from './tp-fetcher.service';
import { TpGateService } from './tp-gate.service';
import { TpPowChallengeService } from './tp-pow-challenge.service';
import { TpRetryAfterService } from './tp-retry-after.service';

/**
 * TP fetching. `TpGateService` is provided here and not exported: one
 * instance per application, shared by every session `TpFetcherService`
 * creates, however many modules import this one.
 */
@Module({
  providers: [
    TpGateService,
    TpRetryAfterService,
    TpPowChallengeService,
    TpFetcherService,
  ],
  exports: [TpFetcherService],
})
export class ScrapeTpModule {}
