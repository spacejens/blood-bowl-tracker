import { Injectable, OnModuleDestroy } from '@nestjs/common';

import { TpImportShutdownService } from './tp-import/tp-import-shutdown.service';

/**
 * Lets running TP imports finish when the bot shuts down (`main.ts` enables
 * Nest's shutdown hooks, so SIGINT and SIGTERM start the shutdown).
 *
 * Provided in `AppModule` itself, deliberately, and as `onModuleDestroy`
 * rather than `beforeApplicationShutdown`. Nest runs every
 * `onModuleDestroy` before any `beforeApplicationShutdown`, module by
 * module from the root outward, with `@Global()` modules last. So this
 * runs first: before `AdvisoryLockModule` releases the leader lock (which
 * would let the standby open a second Discord session while this machine
 * still answers, and make this machine's lock health check exit it), and
 * before the global `DiscordClientModule` disconnects, so the interrupted
 * imports can still be reported in Discord.
 */
@Injectable()
export class ShutdownDrainService implements OnModuleDestroy {
  constructor(private readonly tpImportShutdown: TpImportShutdownService) {}

  async onModuleDestroy(): Promise<void> {
    await this.tpImportShutdown.drain();
  }
}
