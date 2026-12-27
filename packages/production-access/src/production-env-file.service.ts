import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  ENV_PRODUCTION_PATH,
  GitRootsService,
} from '@blood-bowl-tracker/dev-workflow-shared';
import { Injectable } from '@nestjs/common';
import { parse } from 'dotenv';

/**
 * Production's secrets for the CLI packages, read from the gitignored
 * `apps/discord-bot/.env.production` of the checkout this process runs in,
 * so a CLI never accepts them as an argument or setting of its own. What a
 * caller then does with a returned value, such as handing it to a
 * subprocess, is up to that caller. Parsed with dotenv, the parser `@nestjs/config` gives the bot itself, so
 * a CLI reads the same value the app does. Every error names the file and
 * the variable, never the value.
 */
@Injectable()
export class ProductionEnvFileService {
  constructor(private readonly gitRoots: GitRootsService) {}

  async readValue(name: string): Promise<string> {
    const { worktreeRoot } = await this.gitRoots.resolve();
    const envPath = join(worktreeRoot, ENV_PRODUCTION_PATH);
    if (!existsSync(envPath)) {
      throw new Error(
        `${ENV_PRODUCTION_PATH} not found in this checkout. It is gitignored ` +
          'and lives in the main checkout: create it there (see ' +
          'docs/discord-bot/production-configuration.md) or, from a ' +
          'worktree, copy it in (see .claude/skills/deploy-production/SKILL.md).',
      );
    }
    const values = parse(readFileSync(envPath, 'utf8'));
    const value = Object.hasOwn(values, name) ? values[name] : undefined;
    if (value === undefined) {
      throw new Error(`${ENV_PRODUCTION_PATH} does not set ${name}.`);
    }
    return value;
  }

  /**
   * Production's connection string, refused unless it is a `postgres://` or
   * `postgresql://` URL. This is the one place that check lives.
   */
  async readDatabaseUrl(): Promise<string> {
    const value = await this.readValue('DATABASE_URL');
    if (!/^postgres(ql)?:\/\//v.test(value)) {
      throw new Error(
        `DATABASE_URL in ${ENV_PRODUCTION_PATH} is empty or not a ` +
          'postgres:// or postgresql:// connection string; aborting without connecting.',
      );
    }
    return value;
  }
}
