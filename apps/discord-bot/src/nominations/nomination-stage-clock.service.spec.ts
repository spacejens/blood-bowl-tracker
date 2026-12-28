import { defined } from '@blood-bowl-tracker/test-support';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { NominationStageCheckService } from './nomination-stage-check.service';
import {
  NOMINATION_STAGE_CLOCK_CRON,
  NOMINATION_STAGE_CLOCK_JOB_NAME,
  NominationStageClockService,
} from './nomination-stage-clock.service';

describe('NominationStageClockService', () => {
  let service: NominationStageClockService;
  let stageCheck: MockProxy<NominationStageCheckService>;
  let registry: MockProxy<SchedulerRegistry>;

  beforeEach(async () => {
    stageCheck = mock<NominationStageCheckService>();
    stageCheck.check.mockResolvedValue(undefined);
    registry = mock<SchedulerRegistry>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationStageClockService,
        { provide: NominationStageCheckService, useValue: stageCheck },
        { provide: SchedulerRegistry, useValue: registry },
      ],
    }).compile();
    service = moduleRef.get(NominationStageClockService);
  });

  it('registers a five-minute cron job and runs one check immediately', async () => {
    service.start();

    expect(registry.addCronJob).toHaveBeenCalledTimes(1);
    expect(registry.addCronJob.mock.calls[0]?.[0]).toBe(
      NOMINATION_STAGE_CLOCK_JOB_NAME,
    );
    const job = defined(registry.addCronJob.mock.calls[0]?.[1]);
    expect(job.isActive).toBe(true);
    expect(job.cronTime.source).toBe(NOMINATION_STAGE_CLOCK_CRON);
    expect(job.cronTime.timeZone).toBe('UTC');
    void job.stop();
    await new Promise((resolve) => setImmediate(resolve));
    expect(stageCheck.check).toHaveBeenCalledTimes(1);
  });

  it('runs a check on each tick of the job', async () => {
    service.start();
    const job = defined(registry.addCronJob.mock.calls[0]?.[1]);
    void job.stop();

    await job.fireOnTick();

    expect(stageCheck.check).toHaveBeenCalledTimes(2);
  });
});
