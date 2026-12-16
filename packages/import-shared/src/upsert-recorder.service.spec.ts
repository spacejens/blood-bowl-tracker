import type { ImportError } from '@blood-bowl-tracker/api-contract';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { UpsertRecorderService } from './upsert-recorder.service';

describe('UpsertRecorderService', () => {
  let recorder: UpsertRecorderService;
  let errors: ImportError[];

  beforeEach(async () => {
    errors = [];
    const moduleRef = await Test.createTestingModule({
      providers: [UpsertRecorderService],
    }).compile();
    recorder = moduleRef.get(UpsertRecorderService);
  });

  it("resolves to the call's own value and records nothing on success", async () => {
    await expect(
      recorder.record({
        run: () => Promise.resolve(42),
        item: { team: 1 },
        errors,
        buildErrorMessage: () => 'unused',
      }),
    ).resolves.toBe(42);
    expect(errors).toEqual([]);
  });

  it('records one error naming the item and resolves to undefined on a throw', async () => {
    await expect(
      recorder.record({
        run: () => Promise.reject(new Error('boom')),
        item: { team: 1 },
        errors,
        buildErrorMessage: (error) => `Failed: ${recorder.messageOf(error)}`,
      }),
    ).resolves.toBeUndefined();
    expect(errors).toEqual([{ item: { team: 1 }, message: 'Failed: boom' }]);
  });

  it("reads an Error's message and stringifies anything else", () => {
    expect(recorder.messageOf(new Error('boom'))).toBe('boom');
    expect(recorder.messageOf('down')).toBe('down');
  });

  describe('non-Error rejections', () => {
    it.each([
      ['a string', 'down'],
      ['a plain object', { reason: 'down' }],
    ])('records %s as data', async (_label, thrown) => {
      await recorder.record({
        run: () => Promise.reject(thrown as unknown as Error),
        item: 1,
        errors,
        buildErrorMessage: () => 'failed',
      });
      expect(errors).toEqual([{ item: 1, message: 'failed' }]);
    });
  });

  describe('transport classification', () => {
    const recordFailure = async (thrown: Error): Promise<ImportError[]> => {
      await recorder.record({
        run: () => Promise.reject(thrown),
        item: 1,
        errors,
        buildErrorMessage: () => 'failed',
      });
      return errors;
    };
    const withCode = (message: string, code: string): Error =>
      Object.assign(new Error(message), { code });
    const transport = [{ item: 1, message: 'failed', kind: 'transport' }];
    const data = [{ item: 1, message: 'failed' }];

    it("tags undici's bare fetch failed TypeError as transport", async () => {
      expect(await recordFailure(new TypeError('fetch failed'))).toEqual(
        transport,
      );
    });

    it('tags fetch failed carrying a network error cause as transport', async () => {
      const thrown = new TypeError('fetch failed', {
        cause: withCode('connect ECONNREFUSED 127.0.0.1:3000', 'ECONNREFUSED'),
      });
      expect(await recordFailure(thrown)).toEqual(transport);
    });

    it('tags a request timeout as transport', async () => {
      const timeout = Object.assign(
        new Error('The operation was aborted due to timeout'),
        { name: 'TimeoutError' },
      );
      expect(await recordFailure(timeout)).toEqual(transport);
    });

    it('tags a wrapper whose cause chain reaches a socket error as transport', async () => {
      const thrown = new Error(
        'Cannot parse response body, please check the response body and content-type.',
        {
          cause: new TypeError('terminated', {
            cause: withCode('other side closed', 'UND_ERR_SOCKET'),
          }),
        },
      );
      expect(await recordFailure(thrown)).toEqual(transport);
    });

    it('leaves an HTTP error status as data', async () => {
      const httpError = Object.assign(new Error('Internal server error'), {
        code: 'INTERNAL_SERVER_ERROR',
        status: 500,
      });
      expect(await recordFailure(httpError)).toEqual(data);
    });

    it('leaves an arbitrary Error as data', async () => {
      expect(await recordFailure(new Error('boom'))).toEqual(data);
    });

    it('leaves a TypeError with another message as data', async () => {
      expect(await recordFailure(new TypeError('x is not a function'))).toEqual(
        data,
      );
    });

    // A chain of `links` errors, the last one carrying the socket code.
    const chainEndingInSocketError = (links: number): Error => {
      let link = withCode('socket closed', 'ECONNRESET');
      for (let i = 1; i < links; i++) {
        link = new Error(`wrapper ${i}`, { cause: link });
      }
      return link;
    };

    it('tags a socket code at the fifth link of the cause chain as transport', async () => {
      expect(await recordFailure(chainEndingInSocketError(5))).toEqual(
        transport,
      );
    });

    it('does not look for a socket code beyond the fifth link', async () => {
      expect(await recordFailure(chainEndingInSocketError(6))).toEqual(data);
    });

    it('stops walking a cause chain that loops back on itself', async () => {
      const looping = new Error('loop');
      Object.assign(looping, { cause: looping });
      expect(await recordFailure(looping)).toEqual(data);
    });
  });
});
