import type { IncomingMessage, ServerResponse } from 'node:http';

import type { NothingDeclared } from '@blood-bowl-tracker/api-contract';
import { GameEventOriginContextService } from '@blood-bowl-tracker/game-events';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { defined } from '@blood-bowl-tracker/test-support';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { isDefinedError, ORPCError } from '@orpc/server';
import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { ApiTokenAuthService } from './api-token-auth.service';
import { RpcMiddleware } from './rpc.middleware';
import { RPC_ROUTER } from './rpc-router.token';
import type { RpcRouterFactoryService } from './rpc-router-factory.service';

type RpcHandlerMock = Mock<
  (router: unknown, options: unknown) => { handle: Mock }
>;

// RPCHandler is replaced by a wrapper delegating to the current test's
// constructor mock, installed fresh in beforeEach, so mock.calls[0] is always
// this test's own construction.
const rpc = vi.hoisted(() => {
  const state: { current: RpcHandlerMock | undefined } = {
    current: undefined,
  };
  return {
    state,
    get: (): RpcHandlerMock => {
      if (!state.current) {
        throw new Error('RPCHandler mock was not installed for this test');
      }
      return state.current;
    },
  };
});

vi.mock('@orpc/server/node', () => ({
  // RpcMiddleware calls `new RPCHandler(...)`: a plain function (not an
  // arrow) that returns an object can be called with `new`.
  RPCHandler: function RPCHandler(
    router: unknown,
    options: unknown,
  ): { handle: Mock } {
    return rpc.get()(router, options);
  },
}));

describe('RpcMiddleware', () => {
  let middleware: RpcMiddleware;
  let auth: MockProxy<ApiTokenAuthService>;
  let errorLog: MockProxy<ErrorLogService>;
  let originContext: MockProxy<GameEventOriginContextService>;
  let rpcHandler: RpcHandlerMock;
  // Initialized here only so TypeScript infers the callable mock type;
  // reassigned fresh per test in beforeEach.
  let handle = vi.fn();
  let next = vi.fn();

  interface StandardHandleResult {
    matched: boolean;
    response?: unknown;
  }

  type RpcInterceptor = (options: {
    prefix: string;
    context: NothingDeclared;
    request: { method: string; url: URL };
    next: () => Promise<StandardHandleResult>;
  }) => Promise<StandardHandleResult>;

  // The interceptor is passed as the 2nd constructor arg to RPCHandler:
  //   new RPCHandler(router, { interceptors: [fn] })
  // RPCHandler is mocked, so its recorded call args expose the array.
  const getInterceptor = (): RpcInterceptor => {
    expect(rpcHandler).toHaveBeenCalledTimes(1);
    const options = defined(rpcHandler.mock.calls[0])[1] as {
      interceptors: RpcInterceptor[];
    };
    return defined(options.interceptors[0]);
  };

  const makeRequest = (): { method: string; url: URL } => ({
    method: 'POST',
    url: new URL('http://localhost/rpc/coaches/upsert'),
  });

  beforeEach(async () => {
    handle = vi.fn();
    rpcHandler = vi.fn(() => ({ handle }));
    rpc.state.current = rpcHandler;
    next = vi.fn();
    auth = mock<ApiTokenAuthService>();
    errorLog = mock<ErrorLogService>();
    originContext = mock<GameEventOriginContextService>();
    originContext.run.mockImplementation((_origin, work) => work());
    auth.authenticate.mockReturnValue({
      authenticated: true,
      callerName: 'import-bbl',
      origin: 'bbl-import',
    });
    const moduleRef = await Test.createTestingModule({
      providers: [
        RpcMiddleware,
        { provide: ApiTokenAuthService, useValue: auth },
        { provide: ErrorLogService, useValue: errorLog },
        { provide: GameEventOriginContextService, useValue: originContext },
        {
          provide: RPC_ROUTER,
          useValue: {} as ReturnType<RpcRouterFactoryService['build']>,
        },
      ],
    }).compile();
    middleware = moduleRef.get(RpcMiddleware);
  });

  afterEach(() => {
    rpc.state.current = undefined;
    // Only undoes the Logger.prototype spies (vi.spyOn on a real prototype),
    // so the next test's vi.spyOn creates fresh spies with no earlier calls.
    vi.restoreAllMocks();
  });

  it('delegates /rpc requests to the oRPC handler and does not call next() when matched', async () => {
    handle.mockResolvedValue({ matched: true });
    const req = {
      method: 'POST',
      url: '/rpc/coaches/upsert',
      headers: { authorization: 'Bearer bbl-secret' },
    } as unknown as IncomingMessage;
    const res = mock<ServerResponse>();

    await middleware.use(req, res, next);

    expect(handle).toHaveBeenCalledWith(req, res, {
      prefix: '/rpc',
      context: {},
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('runs the oRPC handler inside the origin context of the authenticated caller', async () => {
    auth.authenticate.mockReturnValue({
      authenticated: true,
      callerName: 'import-tp',
      origin: 'tp-import',
    });
    let insideRun = false;
    originContext.run.mockImplementation(async (_origin, work) => {
      insideRun = true;
      try {
        return await work();
      } finally {
        insideRun = false;
      }
    });
    let handledInsideRun = false;
    handle.mockImplementation(() => {
      handledInsideRun = insideRun;
      return Promise.resolve({ matched: true });
    });
    const req = {
      method: 'POST',
      url: '/rpc/coaches/upsert',
      headers: { authorization: 'Bearer tp-secret' },
    } as unknown as IncomingMessage;

    await middleware.use(req, mock<ServerResponse>(), next);

    expect(originContext.run).toHaveBeenCalledWith(
      'tp-import',
      expect.any(Function),
    );
    expect(handledInsideRun).toBe(true);
  });

  it('calls next() when the oRPC handler reports no match', async () => {
    handle.mockResolvedValue({ matched: false });
    const req = {
      method: 'POST',
      url: '/rpc/unknown',
      headers: { authorization: 'Bearer bbl-secret' },
    } as unknown as IncomingMessage;
    const res = mock<ServerResponse>();

    await middleware.use(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
  });

  it('calls next() immediately without invoking the handler for non-/rpc requests', async () => {
    const req = {
      method: 'GET',
      url: '/',
      headers: { authorization: 'Bearer bbl-secret' },
    } as unknown as IncomingMessage;
    const res = mock<ServerResponse>();

    await middleware.use(req, res, next);

    expect(handle).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('falls back to req.originalUrl for the /rpc prefix check, since Express rewrites req.url to "/" for path-mounted wildcard middleware', async () => {
    handle.mockResolvedValue({ matched: true });
    const req = {
      method: 'POST',
      url: '/',
      originalUrl: '/rpc/coaches/upsert',
      headers: { authorization: 'Bearer bbl-secret' },
    } as unknown as IncomingMessage & { originalUrl: string };
    const res = mock<ServerResponse>();

    await middleware.use(req, res, next);

    expect(handle).toHaveBeenCalledWith(req, res, {
      prefix: '/rpc',
      context: {},
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('logs unhandled errors through ErrorLogService with method and path, then rethrows unchanged', async () => {
    const boom = new Error('database exploded');
    next.mockRejectedValue(boom);

    const interceptor = getInterceptor();

    await expect(
      interceptor({
        prefix: '/rpc',
        context: {},
        request: makeRequest(),
        next,
      }),
    ).rejects.toBe(boom);

    expect(errorLog.logError).toHaveBeenCalledTimes(1);
    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.any(Logger),
      'Unhandled error handling RPC request POST /rpc/coaches/upsert',
      boom,
    );
  });

  it('logs defined errors at warn level with method, path, and message (no stack), then rethrows unchanged', async () => {
    const warnSpy = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const conflict = new ORPCError('CONFLICT', {
      defined: true,
      message: 'Coach already exists',
    });
    // Sanity-check the fixture actually reads as a defined error.
    expect(isDefinedError(conflict)).toBe(true);
    next.mockRejectedValue(conflict);

    const interceptor = getInterceptor();

    await expect(
      interceptor({
        prefix: '/rpc',
        context: {},
        request: makeRequest(),
        next,
      }),
    ).rejects.toBe(conflict);

    expect(errorLog.logError).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const [message] = warnSpy.mock.calls[0] as [string];
    expect(message).toContain('POST');
    expect(message).toContain('/rpc/coaches/upsert');
    expect(message).toContain('Coach already exists');
  });

  it('passes the next() result through unchanged and logs nothing on success', async () => {
    const warnSpy = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const result = { matched: true, response: { status: 200 } };
    next.mockResolvedValue(result);

    const interceptor = getInterceptor();

    await expect(
      interceptor({
        prefix: '/rpc',
        context: {},
        request: makeRequest(),
        next,
      }),
    ).resolves.toBe(result);

    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorLog.logError).not.toHaveBeenCalled();
  });

  it('passes the Authorization header to ApiTokenAuthService and invokes the handler when it authenticates', async () => {
    handle.mockResolvedValue({ matched: true });
    const req = {
      method: 'POST',
      url: '/rpc/coaches/upsert',
      headers: { authorization: 'Bearer bbl-secret' },
    } as unknown as IncomingMessage;
    const res = mock<ServerResponse>();

    await middleware.use(req, res, next);

    expect(auth.authenticate).toHaveBeenCalledWith('Bearer bbl-secret');
    expect(handle).toHaveBeenCalledTimes(1);
  });

  it('responds 401 and never invokes the oRPC handler when authentication fails', async () => {
    const warnSpy = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    auth.authenticate.mockReturnValue({ authenticated: false });
    const req = {
      method: 'POST',
      url: '/rpc/coaches/upsert',
      headers: {},
    } as unknown as IncomingMessage;
    const res = {
      setHeader: vi.fn(),
      end: vi.fn(),
    } as unknown as ServerResponse;

    await middleware.use(req, res, next);

    expect(handle).not.toHaveBeenCalled();
    expect(originContext.run).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
    expect(res.setHeader).toHaveBeenCalledWith(
      'Content-Type',
      'application/json',
    );
    expect(res.end).toHaveBeenCalledWith(
      JSON.stringify({ error: 'Unauthorized' }),
    );
    const [message] = warnSpy.mock.calls[0] as [string];
    expect(message).toContain('POST');
    expect(message).toContain('/rpc/coaches/upsert');
  });

  it('does not authenticate non-/rpc requests', async () => {
    const req = {
      method: 'GET',
      url: '/',
      headers: {},
    } as unknown as IncomingMessage;
    const res = mock<ServerResponse>();

    await middleware.use(req, res, next);

    expect(auth.authenticate).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });
});
