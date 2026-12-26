/**
 * The given value, or an error when it is `undefined`. For tests that read an
 * array element, a mock call or a record entry and then use it: a missing
 * value fails the test here instead of further on. `null` is a value and is
 * returned as it is.
 */
export function defined<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error('Expected a value, but got undefined.');
  }
  return value;
}
