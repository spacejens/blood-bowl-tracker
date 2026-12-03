import { firstCallArg } from '@blood-bowl-tracker/db/test-helpers';

/**
 * The keys of the field-selection object a drizzle `select` / `selectDistinct`
 * mock was called with. The keys are what the service reads back from each
 * result row, so asserting them pins that the query selects what is consumed.
 */
export function selectedKeys(selectMock: unknown, callIndex = 0): string[] {
  return Object.keys(firstCallArg(selectMock, callIndex) as object);
}
