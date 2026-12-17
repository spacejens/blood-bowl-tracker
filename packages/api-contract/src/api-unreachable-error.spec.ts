import { describe, expect, it } from 'vitest';

import { ApiUnreachableError } from './api-unreachable-error';
import * as indexModule from './index';

describe('ApiUnreachableError', () => {
  it('names the count in its message and keeps the last failure as its cause', () => {
    const cause = new TypeError('fetch failed');

    const error = new ApiUnreachableError({ consecutiveFailures: 3, cause });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ApiUnreachableError');
    expect(error.consecutiveFailures).toBe(3);
    expect(error.cause).toBe(cause);
    expect(error.message).toBe(
      'The API could not be reached after 3 consecutive requests that had used all their retries',
    );
  });

  it('is exported from the package entry point', () => {
    expect(indexModule.ApiUnreachableError).toBe(ApiUnreachableError);
  });
});
