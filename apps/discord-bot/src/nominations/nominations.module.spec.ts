import { DB, DbModule } from '@blood-bowl-tracker/db';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { NominationStagesService } from '@blood-bowl-tracker/game-data';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DiscordBotConfigModule } from '../discord-bot-config.module';
import { NominationStageCheckService } from './nomination-stage-check.service';
import { NominationsModule } from './nominations.module';

const HOUR_MS = 60 * 60 * 1000;

/**
 * The check and its timer across a deploy, through the real
 * `NominationsModule` (per CLAUDE.md's module-composition exception) and Nest's
 * own startup and shutdown hooks. Only the database and what is stored in it
 * are mocked.
 */
describe('NominationsModule across a deploy', () => {
  let stages: MockProxy<NominationStagesService>;

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-28T12:00:00Z') });
    stages = mock<NominationStagesService>();
    stages.advance.mockResolvedValue({ graceStarted: [], votingStarted: [] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function start() {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        DiscordBotConfigModule,
        DbModule.forRootAsync({ useFactory: () => 'unused' }),
        NominationsModule,
      ],
    })
      .overrideProvider(DB)
      .useValue(mockDb().db)
      .overrideProvider(NominationStagesService)
      .useValue(stages)
      .compile();
    await moduleRef.init();
    return {
      moduleRef,
      stageCheck: moduleRef.get(NominationStageCheckService),
    };
  }

  it('re-arms a stored pending deadline on the first check after a start', async () => {
    stages.nextGraceEnd.mockResolvedValueOnce(new Date(Date.now() + HOUR_MS));
    const { moduleRef, stageCheck } = await start();

    await stageCheck.check();
    await vi.advanceTimersByTimeAsync(HOUR_MS - 1);
    expect(stages.advance).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(stages.advance).toHaveBeenCalledTimes(2);
    await moduleRef.close();
  });

  it('runs the next check after one stalls', async () => {
    stages.advance.mockReturnValueOnce(Promise.withResolvers<never>().promise);
    const { moduleRef, stageCheck } = await start();

    const checks = [stageCheck.check(), stageCheck.check()];
    await vi.advanceTimersByTimeAsync(30_000);
    await Promise.all(checks);

    expect(stages.advance).toHaveBeenCalledTimes(2);
    await moduleRef.close();
  });

  it('cancels the armed timer on shutdown', async () => {
    stages.nextGraceEnd.mockResolvedValue(new Date(Date.now() + HOUR_MS));
    const { moduleRef, stageCheck } = await start();
    await stageCheck.check();
    expect(vi.getTimerCount()).toBe(1);

    await moduleRef.close();

    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['succeeds', 'fails'] as const)(
    'arms nothing when a check in flight during shutdown %s',
    async (ending) => {
      const reading = Promise.withResolvers<Date>();
      stages.nextGraceEnd.mockReturnValue(reading.promise);
      const { moduleRef, stageCheck } = await start();
      const checked = stageCheck.check();
      await vi.waitFor(() => {
        expect(stages.nextGraceEnd).toHaveBeenCalled();
      });

      await moduleRef.close();
      if (ending === 'succeeds') {
        reading.resolve(new Date(Date.now() + HOUR_MS));
      } else {
        reading.reject(new Error('connection closed'));
      }
      await checked;

      expect(vi.getTimerCount()).toBe(0);
    },
  );
});
