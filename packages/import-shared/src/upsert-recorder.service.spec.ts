import {
  ApiUnreachableError,
  type ImportError,
} from '@blood-bowl-tracker/api-contract';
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
    // A chain of `links` errors, the last one carrying the socket code.
    const chainEndingInSocketError = (links: number): Error => {
      let link = withCode('socket closed', 'ECONNRESET');
      for (let i = 1; i < links; i++) {
        link = new Error(`wrapper ${i}`, { cause: link });
      }
      return link;
    };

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
      expect(await recordFailure(thrown)).toEqual([
        {
          item: 1,
          message:
            'failed (caused by: ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:3000)',
          kind: 'transport',
        },
      ]);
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
      expect(await recordFailure(thrown)).toEqual([
        {
          item: 1,
          message:
            'failed (caused by: terminated, caused by: UND_ERR_SOCKET: other side closed)',
          kind: 'transport',
        },
      ]);
    });

    // The shape oRPC's client throws for an HTTP error status: a string
    // `code` and a numeric `status`.
    const withStatus = (status: unknown, message = 'Service Unavailable') =>
      Object.assign(new Error(message), {
        code: 'SERVICE_UNAVAILABLE',
        status,
      });

    it.each([502, 503, 504])(
      'tags an HTTP %i that outlasted the retries as transport',
      async (status) => {
        expect(await recordFailure(withStatus(status))).toEqual([
          {
            item: 1,
            message: 'failed',
            kind: 'transport',
          },
        ]);
      },
    );

    it('tags a wrapper whose cause is a gateway status error as transport', async () => {
      const thrown = new Error('Failed to upsert external system "BBL"', {
        cause: withStatus(503),
      });
      expect(await recordFailure(thrown)).toEqual([
        {
          item: 1,
          message:
            'failed (caused by: SERVICE_UNAVAILABLE: Service Unavailable)',
          kind: 'transport',
        },
      ]);
    });

    it.each([500, 400, 404, 429])(
      'leaves an HTTP %i as data',
      async (status) => {
        expect(await recordFailure(withStatus(status))).toEqual(data);
      },
    );

    it('leaves a non-numeric gateway status as data', async () => {
      expect(await recordFailure(withStatus('503'))).toEqual(data);
    });

    it('leaves an arbitrary Error as data', async () => {
      expect(await recordFailure(new Error('boom'))).toEqual(data);
    });

    it('leaves a TypeError with another message as data', async () => {
      expect(await recordFailure(new TypeError('x is not a function'))).toEqual(
        data,
      );
    });

    it('tags a socket code at the fifth link of the cause chain as transport', async () => {
      expect(await recordFailure(chainEndingInSocketError(5))).toEqual([
        {
          item: 1,
          message:
            'failed (caused by: wrapper 3, caused by: wrapper 2, caused by: wrapper 1, caused by: ECONNRESET: socket closed)',
          kind: 'transport',
        },
      ]);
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

  describe('toImportError', () => {
    it('tags a transport failure and appends its cause to the message', () => {
      const thrown = new TypeError('fetch failed', {
        cause: Object.assign(new Error('read ECONNRESET'), {
          code: 'ECONNRESET',
        }),
      });

      expect(
        recorder.toImportError(thrown, {
          item: { kind: 'race' },
          message: 'Lookup failed: fetch failed',
        }),
      ).toEqual({
        item: { kind: 'race' },
        message:
          'Lookup failed: fetch failed (caused by: ECONNRESET: read ECONNRESET)',
        kind: 'transport',
      });
    });

    it('leaves any other failure a data error with its message unchanged', () => {
      expect(
        recorder.toImportError(new Error('boom'), {
          item: 1,
          message: 'Lookup failed: boom',
        }),
      ).toEqual({ item: 1, message: 'Lookup failed: boom' });
    });
  });

  describe('transportCauseSuffix', () => {
    const withCode = (message: string, code: string): Error =>
      Object.assign(new Error(message), { code });

    it('describes a socket error cause with its byte counts', () => {
      const socketError = Object.assign(
        withCode('other side closed', 'UND_ERR_SOCKET'),
        { socket: { bytesWritten: 210000, bytesRead: 0 } },
      );
      const thrown = new TypeError('fetch failed', { cause: socketError });
      expect(recorder.transportCauseSuffix(thrown)).toBe(
        ' (caused by: UND_ERR_SOCKET: other side closed [210000 bytes written, 0 read])',
      );
    });

    it('appends the suffix to the recorded message', async () => {
      const thrown = new TypeError('fetch failed', {
        cause: withCode('read ECONNRESET', 'ECONNRESET'),
      });
      await recorder.record({
        run: () => Promise.reject(thrown),
        item: { match: '303164' },
        errors,
        buildErrorMessage: (error) =>
          `Failed to import match 303164: ${recorder.messageOf(error)}`,
      });
      expect(errors).toEqual([
        {
          item: { match: '303164' },
          message:
            'Failed to import match 303164: fetch failed (caused by: ECONNRESET: read ECONNRESET)',
          kind: 'transport',
        },
      ]);
    });

    it('is empty for a transport failure without a cause', () => {
      expect(recorder.transportCauseSuffix(new TypeError('fetch failed'))).toBe(
        '',
      );
    });

    it('is empty for a transport failure whose cause is null', () => {
      expect(
        recorder.transportCauseSuffix(
          new TypeError('fetch failed', { cause: null }),
        ),
      ).toBe('');
    });

    it('is empty for a transport failure whose cause is not an object', () => {
      expect(
        recorder.transportCauseSuffix(
          new TypeError('fetch failed', { cause: 'socket hang up' }),
        ),
      ).toBe('');
    });

    it('is empty for a data failure, even one with a cause', () => {
      expect(
        recorder.transportCauseSuffix(
          new Error('bad request', { cause: new Error('validation') }),
        ),
      ).toBe('');
    });

    it('is empty for a non-Error rejection', () => {
      expect(recorder.transportCauseSuffix('down')).toBe('');
    });

    it('names a cause by its code alone when it has no message', () => {
      const thrown = new TypeError('fetch failed', {
        cause: { code: 'ECONNRESET' },
      });
      expect(recorder.transportCauseSuffix(thrown)).toBe(
        ' (caused by: ECONNRESET)',
      );
    });

    it('stringifies a cause with neither code nor message', () => {
      const thrown = new TypeError('fetch failed', { cause: {} });
      expect(recorder.transportCauseSuffix(thrown)).toBe(
        ' (caused by: [object Object])',
      );
    });

    it('omits byte counts when the socket does not report them', () => {
      const socketError = Object.assign(
        withCode('other side closed', 'UND_ERR_SOCKET'),
        { socket: { remoteAddress: '127.0.0.1' } },
      );
      const thrown = new TypeError('fetch failed', { cause: socketError });
      expect(recorder.transportCauseSuffix(thrown)).toBe(
        ' (caused by: UND_ERR_SOCKET: other side closed)',
      );
    });

    it('omits byte counts when the socket is null', () => {
      const socketError = Object.assign(
        withCode('other side closed', 'UND_ERR_SOCKET'),
        { socket: null },
      );
      const thrown = new TypeError('fetch failed', { cause: socketError });
      expect(recorder.transportCauseSuffix(thrown)).toBe(
        ' (caused by: UND_ERR_SOCKET: other side closed)',
      );
    });

    it('omits byte counts when only the written count is reported', () => {
      const socketError = Object.assign(
        withCode('other side closed', 'UND_ERR_SOCKET'),
        { socket: { bytesWritten: 210000 } },
      );
      const thrown = new TypeError('fetch failed', { cause: socketError });
      expect(recorder.transportCauseSuffix(thrown)).toBe(
        ' (caused by: UND_ERR_SOCKET: other side closed)',
      );
    });
  });

  describe('an unreachable API', () => {
    const unreachable = new ApiUnreachableError({
      consecutiveFailures: 3,
      cause: new TypeError('fetch failed'),
    });

    it('finds the error itself', () => {
      expect(recorder.findApiUnreachable(unreachable)).toBe(unreachable);
    });

    it('finds it in the cause chain', () => {
      const wrapped = new Error('Failed to upsert external system "BBL"', {
        cause: new Error('middle', { cause: unreachable }),
      });

      expect(recorder.findApiUnreachable(wrapped)).toBe(unreachable);
    });

    it.each([
      ['another error', new TypeError('fetch failed')],
      ['a non-object', 'plain'],
      ['undefined', undefined],
      ['null', null],
    ])('finds nothing in %s', (_label, thrown) => {
      expect(recorder.findApiUnreachable(thrown)).toBeUndefined();
    });

    it('still finds it four wrappers deep', () => {
      let deep: unknown = unreachable;
      for (let i = 0; i < 4; i++) {
        deep = new Error(`link ${i}`, { cause: deep });
      }

      expect(recorder.findApiUnreachable(deep)).toBe(unreachable);
    });

    it('stops looking after five links', () => {
      let deep: unknown = unreachable;
      for (let i = 0; i < 5; i++) {
        deep = new Error(`link ${i}`, { cause: deep });
      }

      expect(recorder.findApiUnreachable(deep)).toBeUndefined();
    });

    it('rethrowIfApiUnreachable throws the link it finds and ignores anything else', () => {
      let thrown: unknown;
      try {
        recorder.rethrowIfApiUnreachable(
          new Error('x', { cause: unreachable }),
        );
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBe(unreachable);
      expect(() => {
        recorder.rethrowIfApiUnreachable(new Error('x'));
      }).not.toThrow();
    });

    it('record rethrows it instead of recording an error', async () => {
      await expect(
        recorder.record({
          run: () => Promise.reject(unreachable),
          item: { id: 1 },
          errors,
          buildErrorMessage: () => 'unused',
        }),
      ).rejects.toBe(unreachable);
      expect(errors).toEqual([]);
    });

    it('record rethrows the ApiUnreachableError itself, not its wrapper, when it sits in a cause chain', async () => {
      const wrapper = new Error('Failed to upsert external system "BBL"', {
        cause: unreachable,
      });

      await expect(
        recorder.record({
          run: () => Promise.reject(wrapper),
          item: { id: 1 },
          errors,
          buildErrorMessage: () => 'unused',
        }),
      ).rejects.toBe(unreachable);
      expect(errors).toEqual([]);
    });

    it('record rethrows an ApiUnreachableError whose cause is a gateway status error', async () => {
      const gatewayUnreachable = new ApiUnreachableError({
        consecutiveFailures: 3,
        cause: Object.assign(
          new Error('the API answered HTTP 503 on every attempt'),
          { status: 503 },
        ),
      });

      await expect(
        recorder.record({
          run: () => Promise.reject(gatewayUnreachable),
          item: { id: 1 },
          errors,
          buildErrorMessage: () => 'unused',
        }),
      ).rejects.toBe(gatewayUnreachable);
      expect(errors).toEqual([]);
    });
  });
});
