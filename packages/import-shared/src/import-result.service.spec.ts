import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ImportResultService } from './import-result.service';

describe('ImportResultService', () => {
  let service: ImportResultService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [ImportResultService],
    }).compile();
    service = moduleRef.get(ImportResultService);
  });

  describe('error', () => {
    it('copies the item and message', () => {
      expect(
        service.error({ item: { id: 1 }, message: 'Unknown team' }),
      ).toEqual({ item: { id: 1 }, message: 'Unknown team' });
    });
  });

  describe('warning', () => {
    it('copies the item and message and marks it a warning', () => {
      expect(
        service.warning({ item: { pid: 'p1' }, message: 'No player' }),
      ).toEqual({ item: { pid: 'p1' }, message: 'No player', kind: 'warning' });
    });
  });

  describe('result', () => {
    it('creates a successful result', () => {
      const result = service.result({ imported: 5, errors: [] });
      expect(result).toEqual({ success: true, imported: 5, errors: [] });
    });

    it('creates a failed result when errors are present', () => {
      const error = service.error({ item: { id: 1 }, message: 'Unknown team' });
      const result = service.result({ imported: 0, errors: [error] });
      expect(result.success).toBe(false);
      expect(result.errors).toEqual([error]);
    });
  });

  describe('orderProblemErrors', () => {
    it('turns each order problem into an import error naming the player', () => {
      expect(
        service.orderProblemErrors([
          {
            playerId: 3,
            name: 'Karcheres',
            problem: 'has 7 paid advancements; at most 6 can be checked',
          },
        ]),
      ).toEqual([
        {
          item: { playerId: 3 },
          message:
            'Rechecking the confirmed advancement order of Karcheres (player 3) against his stored SPP failed: has 7 paid advancements; at most 6 can be checked',
        },
      ]);
    });

    it('returns no errors for no problems', () => {
      expect(service.orderProblemErrors([])).toEqual([]);
    });
  });
});
