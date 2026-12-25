import { Test } from '@nestjs/testing';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { TpGateService } from './tp-gate.service';
import { TpRetryAfterService } from './tp-retry-after.service';

/** The gate under test and the mocks it was built with. */
export interface TpGateHarness {
  gate: TpGateService;
  /** Unstubbed, `pauseMs` returns undefined: no usable Retry-After. */
  retryAfter: MockProxy<TpRetryAfterService>;
}

/** Compiles a fresh gate, the only real provider, with fresh mocks. */
export async function compileGate(): Promise<TpGateHarness> {
  const retryAfter = mock<TpRetryAfterService>();
  const moduleRef = await Test.createTestingModule({
    providers: [
      TpGateService,
      { provide: TpRetryAfterService, useValue: retryAfter },
    ],
  }).compile();
  return { gate: moduleRef.get(TpGateService), retryAfter };
}
