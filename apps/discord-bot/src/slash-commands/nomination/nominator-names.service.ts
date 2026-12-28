import { UserDisplayNameService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';

import { DatabaseTimeoutService } from '../../database-timeout.service';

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

  /**
   * Names by user id, looked up in parallel, once per distinct id. Each lookup
   * may take `timeoutMs`; with no time left, nobody is looked up.
   */
  async resolve(
    userIds: string[],
    guildId: string | null,
    timeoutMs: number,
  ): Promise<Map<string, string>> {
    const distinct = [...new Set(userIds)];
    if (timeoutMs <= 0) {
      for (const userId of distinct) {
        this.logger.warn(
          `No time left to look up the display name of Discord user ${userId}`,
        );
      }
      return new Map();
    }
    const found = await Promise.all(
      distinct.map(async (userId) => {
        const name = await this.lookUp(userId, {
          guildId,
          timeoutMs,
        });
        return name === undefined ? [] : [[userId, name] as const];
      }),
    );
    return new Map(found.flat());
  }

  private async lookUp(
    userId: string,
    { guildId, timeoutMs }: { guildId: string | null; timeoutMs: number },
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
      timeoutMs,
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
