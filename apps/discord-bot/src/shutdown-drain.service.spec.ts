import { Global, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { ShutdownDrainService } from './shutdown-drain.service';
import { TpImportShutdownService } from './tp-import/tp-import-shutdown.service';

/** The order the stand-ins below were destroyed in; reset per test. */
const destroyed: string[] = [];

@Injectable()
class LockStandIn implements OnModuleDestroy {
  onModuleDestroy(): void {
    destroyed.push('leader lock');
  }
}

/** Stands in for `AdvisoryLockModule`: a module `AppModule` imports. */
@Module({ providers: [LockStandIn] })
class LockStandInModule {}

@Injectable()
class ClientStandIn implements OnModuleDestroy {
  onModuleDestroy(): void {
    destroyed.push('discord client');
  }
}

/** Stands in for `DiscordClientModule`: a `@Global()` module. */
@Global()
@Module({ providers: [ClientStandIn], exports: [ClientStandIn] })
class ClientStandInModule {}

describe('ShutdownDrainService', () => {
  let tpImportShutdown: MockProxy<TpImportShutdownService>;

  beforeEach(() => {
    destroyed.length = 0;
    tpImportShutdown = mock<TpImportShutdownService>();
    tpImportShutdown.drain.mockImplementation(() => {
      destroyed.push('drain');
      return Promise.resolve();
    });
  });

  it('drains running TP imports when the module is destroyed, waiting for the drain', async () => {
    let finishDrain!: () => void;
    tpImportShutdown.drain.mockReturnValue(
      new Promise<void>((resolve) => {
        finishDrain = resolve;
      }),
    );
    const moduleRef = await Test.createTestingModule({
      providers: [
        ShutdownDrainService,
        { provide: TpImportShutdownService, useValue: tpImportShutdown },
      ],
    }).compile();
    let done = false;
    const destroying = moduleRef
      .get(ShutdownDrainService)
      .onModuleDestroy()
      .then(() => {
        done = true;
      });
    await new Promise((resolve) => setImmediate(resolve));
    expect(done).toBe(false);
    finishDrain();
    await destroying;

    expect(tpImportShutdown.drain).toHaveBeenCalledTimes(1);
    expect(done).toBe(true);
  });

  it('drains before an imported module and a global module are destroyed', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [LockStandInModule, ClientStandInModule],
      providers: [
        ShutdownDrainService,
        { provide: TpImportShutdownService, useValue: tpImportShutdown },
      ],
    }).compile();
    await moduleRef.init();

    await moduleRef.close();

    expect(destroyed).toEqual(['drain', 'leader lock', 'discord client']);
  });
});
