import { DB } from '@blood-bowl-tracker/db';
import { mockDb } from '@blood-bowl-tracker/db/test-helpers';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { JourneymanLonerService } from '../player-skills/journeyman-loner.service';
import { PlayerCharacteristicsValidationService } from './player-characteristics-validation.service';
import { PlayerLastingInjuryValidationService } from './player-lasting-injury-validation.service';
import { PlayerStatusEventsService } from './player-status-events.service';
import { PlayersService } from './players.service';

async function makeService(rows: unknown[]) {
  const { db, chains } = mockDb(rows);
  const moduleRef = await Test.createTestingModule({
    providers: [
      PlayersService,
      {
        provide: PlayerCharacteristicsValidationService,
        useValue: mock<PlayerCharacteristicsValidationService>(),
      },
      {
        provide: PlayerLastingInjuryValidationService,
        useValue: mock<PlayerLastingInjuryValidationService>(),
      },
      {
        provide: JourneymanLonerService,
        useValue: mock<JourneymanLonerService>(),
      },
      {
        provide: PlayerStatusEventsService,
        useValue: mock<PlayerStatusEventsService>(),
      },
      { provide: DB, useValue: db },
    ],
  }).compile();
  return { service: moduleRef.get(PlayersService), chains };
}

describe('PlayersService.lookupBatch', () => {
  it('answers a found pair with the player id, team era and era', async () => {
    const { service } = await makeService([
      {
        externalSystemId: 1,
        externalId: '4482',
        id: 7,
        teamEraId: 40,
        eraId: 3,
      },
    ]);

    await expect(
      service.lookupBatch([{ externalSystemId: 1, externalId: '4482' }]),
    ).resolves.toEqual([{ found: true, id: 7, teamEraId: 40, eraId: 3 }]);
  });

  it('answers an unmatched pair with found: false', async () => {
    const { service } = await makeService([]);

    await expect(
      service.lookupBatch([{ externalSystemId: 1, externalId: 'ghost' }]),
    ).resolves.toEqual([{ found: false }]);
  });

  it('keeps answers aligned with the request order in a mixed batch', async () => {
    const { service } = await makeService([
      { externalSystemId: 1, externalId: '2', id: 22, teamEraId: 42, eraId: 4 },
      { externalSystemId: 1, externalId: '1', id: 11, teamEraId: 41, eraId: 3 },
    ]);

    await expect(
      service.lookupBatch([
        { externalSystemId: 1, externalId: '1' },
        { externalSystemId: 1, externalId: 'ghost' },
        { externalSystemId: 1, externalId: '2' },
      ]),
    ).resolves.toEqual([
      { found: true, id: 11, teamEraId: 41, eraId: 3 },
      { found: false },
      { found: true, id: 22, teamEraId: 42, eraId: 4 },
    ]);
  });

  it('does not match a pair from a different external system', async () => {
    const { service } = await makeService([
      {
        externalSystemId: 2,
        externalId: '4482',
        id: 7,
        teamEraId: 40,
        eraId: 3,
      },
    ]);

    await expect(
      service.lookupBatch([{ externalSystemId: 1, externalId: '4482' }]),
    ).resolves.toEqual([{ found: false }]);
  });

  it('answers the whole batch with one query joining players and team eras', async () => {
    const { service, chains } = await makeService([]);

    await service.lookupBatch([
      { externalSystemId: 1, externalId: '1' },
      { externalSystemId: 1, externalId: '2' },
    ]);

    expect(chains).toHaveLength(1);
    expect(chains[0]?.innerJoin).toHaveBeenCalledTimes(2);
  });

  it('returns an empty array without querying for an empty request', async () => {
    const { service, chains } = await makeService([]);

    await expect(service.lookupBatch([])).resolves.toEqual([]);
    expect(chains).toHaveLength(0);
  });
});
