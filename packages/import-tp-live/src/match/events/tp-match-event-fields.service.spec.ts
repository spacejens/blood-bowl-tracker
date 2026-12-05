import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpMatchEventFieldsService } from './tp-match-event-fields.service';

describe('TpMatchEventFieldsService', () => {
  let service: TpMatchEventFieldsService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpMatchEventFieldsService],
    }).compile();
    service = moduleRef.get(TpMatchEventFieldsService);
  });

  describe('resolveTeamEraId', () => {
    const teamErasByRosterId = new Map([
      [
        '10',
        [
          { id: 100, eraId: 1 },
          { id: 101, eraId: 2 },
        ],
      ],
    ]);

    it('picks the roster team era in the requested era', () => {
      expect(
        service.resolveTeamEraId({
          teamErasByRosterId,
          rosterId: '10',
          eraId: 2,
        }),
      ).toBe(101);
    });

    it('is undefined for an era the roster has no team era in', () => {
      expect(
        service.resolveTeamEraId({
          teamErasByRosterId,
          rosterId: '10',
          eraId: 3,
        }),
      ).toBeUndefined();
    });

    it('is undefined for an unknown roster', () => {
      expect(
        service.resolveTeamEraId({
          teamErasByRosterId,
          rosterId: '11',
          eraId: 1,
        }),
      ).toBeUndefined();
    });
  });

  describe('externalIdEntry', () => {
    it('keys an event without a suffix by its bare TP event id', () => {
      expect(service.externalIdEntry(3, 71)).toEqual({
        externalSystemId: 3,
        externalId: 'tp-71',
      });
    });

    it('appends the home or away suffix when given', () => {
      expect(service.externalIdEntry(3, 71, 'home').externalId).toBe(
        'tp-71-home',
      );
      expect(service.externalIdEntry(3, 71, 'away').externalId).toBe(
        'tp-71-away',
      );
    });
  });
});
