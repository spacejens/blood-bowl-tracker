import { Test } from '@nestjs/testing';

import { TpGateService } from './tp-gate.service';

/** The gate under test and the mocks it was built with. */
export type TpGateHarness = {
  gate: TpGateService;
};

/** Compiles a fresh gate, as the only real provider. */
export async function compileGate(): Promise<TpGateHarness> {
  const moduleRef = await Test.createTestingModule({
    providers: [TpGateService],
  }).compile();
  return { gate: moduleRef.get(TpGateService) };
}
