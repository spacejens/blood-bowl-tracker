import { randomUUID } from 'node:crypto';
import {
  link,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';

import { GitRootsService } from '@blood-bowl-tracker/dev-workflow-shared';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { SnowflakeOrderService } from './snowflake-order.service';
import type {
  TpFeedHistoryEvidence,
  TpFeedHistoryIndex,
} from './tp-feed-history-index.service';
import { tpFeedHistoryEvidenceSchema } from './tp-feed-history-reports.schema';
import { TpFeedMessage, tpFeedMessageSchema } from './tp-feed-message.schema';

/** Gitignored; symlinked back to the main checkout from every worktree. */
export const TP_FEED_HISTORY_DATA_DIR = 'tools/import-manual-planner-cli/data';

/** How far a channel's history has been read, saved after every page. */
export interface TpFeedHistoryState {
  readonly guildId: string;
  /** The newest message id fetched, or null before anything was fetched. */
  readonly newestId: string | null;
  /** The oldest message id fetched, or null before anything was fetched. */
  readonly oldestId: string | null;
  readonly reachedStart: boolean;
  /**
   * Whether "Fired" messages were saved for everything read so far. A history
   * read without them has to be read again, since only saved messages are kept.
   */
  readonly includesFired: boolean;
}

const stateSchema = z.object({
  guildId: z.string(),
  newestId: z.string().nullable(),
  oldestId: z.string().nullable(),
  reachedStart: z.boolean(),
  includesFired: z.boolean().default(false),
});

/**
 * The saved TP feed history of one channel: `messages/<id>.json` (raw
 * advancement and "Fired" messages, written once and never overwritten), `state.json`,
 * and the regenerated `reports.json` and `unparsed.json`. `reports.json` is
 * also read back for the fill generator.
 */
@Injectable()
export class TpFeedHistoryStoreService {
  private root?: Promise<string>;

  constructor(
    private readonly gitRoots: GitRootsService,
    private readonly snowflakes: SnowflakeOrderService,
  ) {}

  async directory(channelId: string): Promise<string> {
    if (!/^\d+$/v.test(channelId)) {
      throw new Error(`Invalid Discord channel id: ${channelId}`);
    }
    this.root ??= this.gitRoots
      .resolve()
      .then(({ worktreeRoot }) => join(worktreeRoot, TP_FEED_HISTORY_DATA_DIR));
    return join(await this.root, `tp-feed-${channelId}`);
  }

  async readState(channelId: string): Promise<TpFeedHistoryState | undefined> {
    const path = join(await this.directory(channelId), 'state.json');
    let text: string;
    try {
      text = await readFile(path, 'utf8');
    } catch (error) {
      if (this.errorCode(error) === 'ENOENT') return undefined;
      throw error;
    }
    const parsed = stateSchema.safeParse(this.parseJson(text, path));
    if (!parsed.success) {
      throw new Error(
        `${path} is not a valid TP feed history state file: ${parsed.error.message}`,
      );
    }
    return parsed.data;
  }

  async writeState(
    channelId: string,
    state: TpFeedHistoryState,
  ): Promise<void> {
    await this.writeJson(await this.directory(channelId), 'state.json', state);
  }

  async saveMessage(
    channelId: string,
    message: TpFeedMessage,
  ): Promise<boolean> {
    const dir = join(await this.directory(channelId), 'messages');
    await mkdir(dir, { recursive: true });
    const temp = join(dir, `.${message.id}.${randomUUID()}.tmp`);
    try {
      await writeFile(temp, `${JSON.stringify(message, null, 2)}\n`, 'utf8');
      await link(temp, join(dir, `${message.id}.json`));
      return true;
    } catch (error) {
      if (this.errorCode(error) === 'EEXIST') return false;
      throw error;
    } finally {
      await rm(temp, { force: true });
    }
  }

  async readMessages(channelId: string): Promise<TpFeedMessage[]> {
    const dir = join(await this.directory(channelId), 'messages');
    let names: string[];
    try {
      names = await readdir(dir);
    } catch (error) {
      if (this.errorCode(error) === 'ENOENT') return [];
      throw error;
    }
    const messages: TpFeedMessage[] = [];
    for (const name of names.filter((n) => /^\d+\.json$/v.test(n))) {
      const path = join(dir, name);
      const parsed = tpFeedMessageSchema.safeParse(
        this.parseJson(await readFile(path, 'utf8'), path),
      );
      if (!parsed.success) {
        throw new Error(
          `${path} is not a valid saved TP feed message: ${parsed.error.message}`,
        );
      }
      messages.push(parsed.data);
    }
    return messages.sort((a, b) => this.snowflakes.compare(a.id, b.id));
  }

  async writeIndex(
    channelId: string,
    index: TpFeedHistoryIndex,
  ): Promise<void> {
    const dir = await this.directory(channelId);
    const { reports, fired, unparsed } = index;
    await this.writeJson(dir, 'reports.json', { reports, fired });
    await this.writeJson(dir, 'unparsed.json', unparsed);
  }

  /** The saved `reports.json`; an error when it is missing or not valid. */
  async readReports(channelId: string): Promise<TpFeedHistoryEvidence> {
    const path = join(await this.directory(channelId), 'reports.json');
    let text: string;
    try {
      text = await readFile(path, 'utf8');
    } catch (error) {
      if (this.errorCode(error) === 'ENOENT') {
        throw new Error(
          `${path} does not exist; run read-tp-feed-history ${channelId} first.`,
          { cause: error },
        );
      }
      throw error;
    }
    const parsed = tpFeedHistoryEvidenceSchema.safeParse(
      this.parseJson(text, path),
    );
    if (!parsed.success) {
      throw new Error(
        `${path} is not a valid TP feed reports file: ${parsed.error.message}; ` +
          `run read-tp-feed-history ${channelId} again.`,
      );
    }
    return parsed.data;
  }

  private async writeJson(
    dir: string,
    name: string,
    value: unknown,
  ): Promise<void> {
    await mkdir(dir, { recursive: true });
    const temp = join(dir, `.${name}.${randomUUID()}.tmp`);
    try {
      await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
      await rename(temp, join(dir, name));
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
  }

  private parseJson(text: string, path: string): unknown {
    try {
      return JSON.parse(text) as unknown;
    } catch (error) {
      throw new Error(
        `${path} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  private errorCode(error: unknown): string | undefined {
    return error instanceof Error
      ? (error as NodeJS.ErrnoException).code
      : undefined;
  }
}
