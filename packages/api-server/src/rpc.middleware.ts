import type { IncomingMessage, ServerResponse } from 'node:http';

import type { NothingDeclared } from '@blood-bowl-tracker/api-contract';
import { GameEventOriginContextService } from '@blood-bowl-tracker/game-events';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import type { NestMiddleware } from '@nestjs/common';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { isDefinedError } from '@orpc/server';
import { RPCHandler } from '@orpc/server/node';

import { ApiTokenAuthService } from './api-token-auth.service';
import { RPC_ROUTER } from './rpc-router.token';
import type { RpcRouterFactoryService } from './rpc-router-factory.service';

const RPC_PREFIX = '/rpc';

@Injectable()
export class RpcMiddleware implements NestMiddleware {
  private readonly handler: RPCHandler<NothingDeclared>;

  private readonly logger = new Logger(RpcMiddleware.name);

  constructor(
    @Inject(RPC_ROUTER)
    router: ReturnType<RpcRouterFactoryService['build']>,
    private readonly auth: ApiTokenAuthService,
    private readonly errorLog: ErrorLogService,
    private readonly originContext: GameEventOriginContextService,
  ) {
    this.handler = new RPCHandler(router, {
      interceptors: [
        async (opts) => {
          try {
            return await opts.next();
          } catch (err) {
            const location = `${opts.request.method} ${opts.request.url.pathname}`;
            // Read through an alias: `isDefinedError` narrows `err` itself to
            // `never`, as `err` is `unknown`.
            const thrown = err;
            if (isDefinedError(err)) {
              // Defined errors (e.g. CONFLICT) are expected business
              // outcomes, not bugs — warn with the message, no stack.
              this.logger.warn(
                `Defined error handling RPC request ${location}: ${thrown instanceof Error ? thrown.message : String(thrown)}`,
              );
            } else {
              this.errorLog.logError(
                this.logger,
                `Unhandled error handling RPC request ${location}`,
                err,
              );
            }
            throw err;
          }
        },
      ],
    });
  }

  async use(
    req: IncomingMessage,
    res: ServerResponse,
    next: (err?: unknown) => void,
  ): Promise<void> {
    // NestJS registers this middleware via `forRoutes('*splat')`, which Express
    // implements as a path-mounted `app.use('*splat', ...)`. Express rewrites
    // `req.url` to be relative to the matched mount segment for path-mounted
    // middleware, and since the wildcard consumes the entire path, `req.url`
    // becomes `/` here regardless of the real request path. The original path
    // survives on `req.originalUrl` (this `req` is actually an Express
    // `Request` at runtime even though it's typed as Node's `IncomingMessage`).
    // oRPC's own Node adapter already falls back the same way internally
    // (`req.originalUrl ?? req.url`), so mirror that here for the prefix check.
    const url =
      (req as IncomingMessage & { originalUrl?: string }).originalUrl ??
      req.url;
    if (!url?.startsWith(RPC_PREFIX)) {
      next();
      return;
    }
    // Authenticate before the oRPC handler sees the request: an unauthorized
    // caller must not be able to reach any procedure. The caller is unknown by
    // definition on failure, so only the method and path are logged.
    const auth = this.auth.authenticate(req.headers.authorization);
    if (!auth.authenticated) {
      this.logger.warn(
        `Rejected unauthenticated RPC request ${req.method ?? 'UNKNOWN'} ${url}`,
      );
      res.statusCode = 401;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }
    // Every game event published while serving this request is attributed
    // to the importer that sent it.
    const { matched } = await this.originContext.run(auth.origin, () =>
      this.handler.handle(req, res, { prefix: RPC_PREFIX, context: {} }),
    );
    if (!matched) next();
  }
}
