import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import type { AutoDeferralService } from './auto-deferral.service';

/**
 * Test-only helper. Do not import from production code.
 *
 * An `AutoDeferralService` mock for a dispatcher spec that is not about slow
 * handlers: `run` returns what the handler it is given returns, as if the
 * handler had finished in time.
 */
export function inTimeAutoDeferral(): MockProxy<AutoDeferralService> {
  const autoDeferral = mock<AutoDeferralService>();
  autoDeferral.run.mockImplementation((_interaction, work) => work());
  return autoDeferral;
}
