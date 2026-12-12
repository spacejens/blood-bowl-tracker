import { timingSafeEqual } from 'node:crypto';

import type { GameEventOrigin } from '@blood-bowl-tracker/domain-enums';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const BEARER_PREFIX = 'Bearer ';

/**
 * The network callers allowed to reach `/rpc`, each with the env var carrying
 * its bearer token and the game event origin attributed to everything it
 * writes. Adding a fourth network caller (a new `tools/import-*`) means adding
 * a fourth entry here plus the matching env var, and naming its game event
 * origin.
 */
const CALLERS: ReadonlyArray<{
  callerName: string;
  envVar: string;
  origin: GameEventOrigin;
}> = [
  {
    callerName: 'import-bbl',
    envVar: 'IMPORT_BBL_API_TOKEN',
    origin: 'bbl-import',
  },
  {
    callerName: 'import-tp',
    envVar: 'IMPORT_TP_API_TOKEN',
    origin: 'tp-import',
  },
  {
    callerName: 'import-manual',
    envVar: 'IMPORT_MANUAL_API_TOKEN',
    origin: 'manual-import',
  },
];

/** Outcome of validating an `Authorization` header against the known tokens. */
export type AuthenticationResult =
  | { authenticated: true; callerName: string; origin: GameEventOrigin }
  | { authenticated: false };

/**
 * Validates the `Authorization: Bearer <token>` header on RPC requests against
 * the tokens configured for each known importer tool. Authentication only —
 * every authenticated caller has the same access.
 */
@Injectable()
export class ApiTokenAuthService {
  private readonly logger = new Logger(ApiTokenAuthService.name);

  private readonly configured: ReadonlyArray<{
    callerName: string;
    origin: GameEventOrigin;
    token: Buffer;
  }>;

  constructor(configService: ConfigService) {
    this.configured = CALLERS.flatMap(({ callerName, envVar, origin }) => {
      const token = configService.get<string>(envVar);
      return token
        ? [{ callerName, origin, token: Buffer.from(token, 'utf8') }]
        : [];
    });
    if (this.configured.length === 0) {
      this.logger.warn(
        `No API tokens configured (${CALLERS.map((c) => c.envVar).join(', ')}) — every RPC request will be rejected with 401.`,
      );
    }
  }

  /**
   * Returns the caller matching the presented bearer token, or an
   * unauthenticated result when the header is absent, malformed, or carries a
   * token matching no configured caller.
   */
  authenticate(authorizationHeader: string | undefined): AuthenticationResult {
    if (authorizationHeader?.startsWith(BEARER_PREFIX) !== true) {
      return { authenticated: false };
    }
    const presented = Buffer.from(
      authorizationHeader.slice(BEARER_PREFIX.length),
      'utf8',
    );
    for (const caller of this.configured) {
      // timingSafeEqual throws on mismatched lengths, so the length has to be
      // checked first. Token length is not itself a secret.
      if (
        presented.length === caller.token.length &&
        timingSafeEqual(presented, caller.token)
      ) {
        return {
          authenticated: true,
          callerName: caller.callerName,
          origin: caller.origin,
        };
      }
    }
    return { authenticated: false };
  }
}
