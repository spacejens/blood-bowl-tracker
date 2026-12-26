import type { ApiClient } from '@blood-bowl-tracker/api-client';
import { API_CLIENT } from '@blood-bowl-tracker/api-client';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import { ImportRunnerService } from './import-runner.service';
import { TrophyAwardsImportService } from './trophy-awards-import.service';

describe('TrophyAwardsImportService', () => {
  let service: TrophyAwardsImportService;
  let client: DeepMockProxy<ApiClient>;
  let runner: MockProxy<ImportRunnerService>;

  beforeEach(async () => {
    client = mockDeep<ApiClient>();
    runner = mock<ImportRunnerService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        TrophyAwardsImportService,
        { provide: API_CLIENT, useValue: client },
        { provide: ImportRunnerService, useValue: runner },
      ],
    }).compile();
    service = moduleRef.get(TrophyAwardsImportService);
  });

  const data = {
    trophyId: 1,
    competitionId: 2,
    teamEraId: 3,
    playerId: 4,
  };

  it('calls the API client through the runner upsert callback', async () => {
    runner.recordUpsertResult.mockResolvedValue(undefined);

    await service.upsert(data, []);

    await defined(runner.recordUpsertResult.mock.calls[0])[0].upsert();
    expect(client.trophyAwards.upsert).toHaveBeenCalledWith(data);
  });

  it('names the trophy, competition and recipient in its error message', async () => {
    runner.recordUpsertResult.mockResolvedValue(undefined);

    await service.upsert(data, []);

    const options = defined(runner.recordUpsertResult.mock.calls[0])[0];
    expect(options.buildErrorMessage(new Error('boom'))).toBe(
      'Failed to import trophy award (trophy 1, competition 2, team era 3, player 4): boom',
    );
    expect(options.buildErrorMessage('plain string')).toBe(
      'Failed to import trophy award (trophy 1, competition 2, team era 3, player 4): plain string',
    );
  });

  it('says the team era is derived when the award omits one', async () => {
    runner.recordUpsertResult.mockResolvedValue(undefined);

    await service.upsert({ trophyId: 1, competitionId: 2, playerId: 4 }, []);

    const options = defined(runner.recordUpsertResult.mock.calls[0])[0];
    expect(options.buildErrorMessage(new Error('boom'))).toBe(
      'Failed to import trophy award (trophy 1, competition 2, team era ' +
        'derived from the player, player 4): boom',
    );
  });

  it('says "no player" for a team award', async () => {
    runner.recordUpsertResult.mockResolvedValue(undefined);

    await service.upsert({ ...data, playerId: null }, []);

    const options = defined(runner.recordUpsertResult.mock.calls[0])[0];
    expect(options.buildErrorMessage(new Error('boom'))).toBe(
      'Failed to import trophy award (trophy 1, competition 2, team era 3, no player): boom',
    );
  });
});
