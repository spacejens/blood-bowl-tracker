import { DB, DbModule } from '@blood-bowl-tracker/db';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import {
  BotIdentityService,
  ChannelMessageService,
} from '@blood-bowl-tracker/discord-client';
import {
  LeaderNominationRecordsService,
  NominationAnnouncementRecordsService,
  NominationStagesService,
  NominationVoteClosingService,
} from '@blood-bowl-tracker/game-data';
import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DiscordBotConfigModule } from '../discord-bot-config.module';
import { NominationAnnouncementsService } from './nomination-announcements.service';
import { NominationPostsModule } from './nomination-posts.module';
import { NominationPostsService } from './nomination-posts.service';
import { NominationStageCheckService } from './nomination-stage-check.service';
import { NominationsModule } from './nominations.module';

const HOUR_MS = 60 * 60 * 1000;

/**
 * Stands in for the app's `DiscordClientModule`, whose REST client keeps
 * timers of its own that would count among the ones asserted on here.
 */
@Global()
@Module({
  providers: [
    {
      provide: ChannelMessageService,
      useFactory: () => mock<ChannelMessageService>(),
    },
    {
      provide: BotIdentityService,
      useFactory: () => mock<BotIdentityService>(),
    },
  ],
  exports: [ChannelMessageService, BotIdentityService],
})
class StubDiscordClientModule {}

/** Stands in for the posts, whose insights graph the check does not touch. */
@Module({
  providers: [
    {
      provide: NominationPostsService,
      useFactory: () => mock<NominationPostsService>(),
    },
  ],
  exports: [NominationPostsService],
})
class StubNominationPostsModule {}

/**
 * The check and its timer across a deploy, through the real
 * `NominationsModule` (per CLAUDE.md's module-composition exception) and Nest's
 * own startup and shutdown hooks. Only the database, what is stored in it and
 * Discord are mocked.
 */
describe('NominationsModule across a deploy', () => {
  let stages: MockProxy<NominationStagesService>;
  let announcements: MockProxy<NominationAnnouncementRecordsService>;
  let closing: MockProxy<NominationVoteClosingService>;
  let leaderRecords: MockProxy<LeaderNominationRecordsService>;

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-28T12:00:00Z') });
    stages = mock<NominationStagesService>();
    stages.startGracePeriods.mockResolvedValue([]);
    stages.startVoting.mockResolvedValue([]);
    leaderRecords = mock<LeaderNominationRecordsService>();
    leaderRecords.due.mockResolvedValue([]);
    announcements = mock<NominationAnnouncementRecordsService>();
    announcements.due.mockResolvedValue([]);
    closing = mock<NominationVoteClosingService>();
    closing.dueCompetitionIds.mockResolvedValue([]);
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
        StubDiscordClientModule,
        NominationsModule,
      ],
      providers: [
        // Resolves only what the module exports, as the root module does.
        {
          provide: 'ROOT_ANNOUNCEMENTS',
          useFactory: (announcements: NominationAnnouncementsService) =>
            announcements,
          inject: [NominationAnnouncementsService],
        },
      ],
    })
      .overrideModule(NominationPostsModule)
      .useModule(StubNominationPostsModule)
      .overrideProvider(LeaderNominationRecordsService)
      .useValue(leaderRecords)
      .overrideProvider(DB)
      .useValue(mockDb().db)
      .overrideProvider(NominationStagesService)
      .useValue(stages)
      .overrideProvider(NominationAnnouncementRecordsService)
      .useValue(announcements)
      .overrideProvider(NominationVoteClosingService)
      .useValue(closing)
      .compile();
    await moduleRef.init();
    return {
      moduleRef,
      stageCheck: moduleRef.get(NominationStageCheckService),
      announcer:
        moduleRef.get<NominationAnnouncementsService>('ROOT_ANNOUNCEMENTS'),
    };
  }

  it('re-arms a stored pending deadline on the first check after a start', async () => {
    stages.nextDeadline.mockResolvedValueOnce(new Date(Date.now() + HOUR_MS));
    const { moduleRef, stageCheck } = await start();

    await stageCheck.check();
    await vi.advanceTimersByTimeAsync(HOUR_MS - 1);
    expect(stages.startGracePeriods).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(stages.startGracePeriods).toHaveBeenCalledTimes(2);
    await moduleRef.close();
  });

  it('runs the next check after one stalls', async () => {
    stages.startGracePeriods.mockReturnValueOnce(
      Promise.withResolvers<never>().promise,
    );
    const { moduleRef, stageCheck } = await start();

    const checks = [stageCheck.check(), stageCheck.check()];
    await vi.advanceTimersByTimeAsync(30_000);
    await Promise.all(checks);

    expect(stages.startGracePeriods).toHaveBeenCalledTimes(2);
    await moduleRef.close();
  });

  it('looks for announcements again five minutes after failing to', async () => {
    announcements.due.mockRejectedValueOnce(new Error('db down'));
    const { moduleRef, stageCheck } = await start();

    await stageCheck.check();
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);

    expect(announcements.due).toHaveBeenCalledTimes(2);
    await moduleRef.close();
  });

  it('tries failed leader nominations again after five minutes, not at once', async () => {
    leaderRecords.due.mockResolvedValueOnce([32]);
    leaderRecords.store.mockRejectedValueOnce(new Error('db down'));
    stages.nextDeadline.mockResolvedValue(undefined);
    const { moduleRef, stageCheck } = await start();

    await stageCheck.check();
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000 - 1);
    expect(leaderRecords.due).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(leaderRecords.due).toHaveBeenCalledTimes(2);
    await moduleRef.close();
  });

  it('claims nothing in a check once the root has stopped claiming', async () => {
    announcements.due.mockResolvedValue([
      { kind: 'opening', competitionId: 32, competitionName: 'Season 32' },
    ]);
    const { moduleRef, stageCheck, announcer } = await start();

    announcer.stopClaiming();
    await stageCheck.check();

    expect(announcements.due).not.toHaveBeenCalled();
    expect(announcements.claim).not.toHaveBeenCalled();
    await moduleRef.close();
  });

  it('cancels the armed timer on shutdown', async () => {
    stages.nextDeadline.mockResolvedValue(new Date(Date.now() + HOUR_MS));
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
      stages.nextDeadline.mockReturnValue(reading.promise);
      const { moduleRef, stageCheck } = await start();
      const checked = stageCheck.check();
      await vi.waitFor(() => {
        expect(stages.nextDeadline).toHaveBeenCalled();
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
