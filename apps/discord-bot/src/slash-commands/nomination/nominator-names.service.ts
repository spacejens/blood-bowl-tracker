import { UserDisplayNameService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { DatabaseTimeoutService } from '../../database-timeout.service';

/**
 * How long one name lookup may take. Autocomplete must be answered within
 * Discord's 3 seconds, which the nominations query shares.
 */
const LOOKUP_TIMEOUT_MS = 1_500;

/**
 * The display names of the people behind nominations, for suggestions. A
 * lookup that fails or takes too long is logged and left out of the result.
 */
@Injectable()
export class NominatorNamesService {
  private readonly logger = new Logger(NominatorNamesService.name);

  constructor(
    private readonly displayNames: UserDisplayNameService,
    private readonly timeout: DatabaseTimeoutService,
    private readonly errorLog: ErrorLogService,
  ) {}

  /** Names by user id, looked up in parallel, once per distinct id. */
  async resolve(
    userIds: string[],
    guildId: string | null,
  ): Promise<Map<string, string>> {
    const found = await Promise.all(
      [...new Set(userIds)].map(async (userId) => {
        const name = await this.lookUp(userId, guildId);
        return name === undefined ? [] : [[userId, name] as const];
      }),
    );
    return new Map(found.flat());
  }

  private async lookUp(
    userId: string,
    guildId: string | null,
  ): Promise<string | undefined> {
    const work = this.displayNames
      .displayName(userId, guildId)
      .catch((error: unknown) => {
        this.errorLog.logWarn(
          this.logger,
          `Failed to look up the display name of Discord user ${userId}`,
          error,
        );
        return undefined;
      });
    // `null` marks a timeout, apart from the `undefined` of a logged failure.
    const name = await this.timeout.run<string | null | undefined>(
      work,
      null,
      LOOKUP_TIMEOUT_MS,
    );
    if (name === null) {
      this.logger.warn(
        `Timed out looking up the display name of Discord user ${userId}`,
      );
      return undefined;
    }
    return name;
  }
}
