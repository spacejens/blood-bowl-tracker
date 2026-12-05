import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpIdShapeService } from './tp-id-shape.service';

describe('TpIdShapeService', () => {
  let ids: TpIdShapeService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [TpIdShapeService],
    }).compile();
    ids = moduleRef.get(TpIdShapeService);
  });

  describe('normalize', () => {
    it('writes a numeric id as its decimal string', () => {
      expect(ids.normalize(163386)).toBe('163386');
    });

    it('keeps a hyphenated UUID, lower-cased', () => {
      expect(ids.normalize('BDC37D92-E867-4968-B3AA-CED1FF984414')).toBe(
        'bdc37d92-e867-4968-b3aa-ced1ff984414',
      );
    });

    it('hyphenates a UUID given as 32 hex digits, as match events give it', () => {
      expect(ids.normalize('bdc37d92e8674968b3aaced1ff984414')).toBe(
        'bdc37d92-e867-4968-b3aa-ced1ff984414',
      );
    });

    it('keeps a numeric string as written', () => {
      expect(ids.normalize('566088')).toBe('566088');
    });
  });

  describe('isLegacyNumeric', () => {
    it.each([
      ['566088', true],
      ['bdc37d92-e867-4968-b3aa-ced1ff984414', false],
      ['0', false],
      ['012', false],
      ['', false],
    ])('%s -> %s', (id, expected) => {
      expect(ids.isLegacyNumeric(id)).toBe(expected);
    });
  });

  describe('teamKey', () => {
    it('keys a numeric-id team by its own id, whatever its image file names', () => {
      expect(ids.teamKey({ id: '163386', legacyId: '163999' })).toBe('163386');
    });

    it('keys a UUID team by its old numeric id', () => {
      expect(
        ids.teamKey({
          id: 'bdc37d92-e867-4968-b3aa-ced1ff984414',
          legacyId: '220540',
        }),
      ).toBe('220540');
    });

    it('keys a UUID team with no old numeric id by its UUID', () => {
      expect(ids.teamKey({ id: 'bdc37d92-e867-4968-b3aa-ced1ff984414' })).toBe(
        'bdc37d92-e867-4968-b3aa-ced1ff984414',
      );
    });
  });

  describe('legacyIdFromImageFile', () => {
    it.each([
      ['220540_x3_2ytqr45g0a33.avif', '220540'],
      ['167599-wtyewp1m.2ep.png', '167599'],
    ])('reads the old numeric id from %s', (imageFile, expected) => {
      expect(ids.legacyIdFromImageFile(imageFile)).toBe(expected);
    });

    it.each([
      [undefined],
      [null],
      [''],
      ['default.png'],
      ['220540.png'],
      ['0123_x.png'],
    ])('reads nothing from %s', (imageFile) => {
      expect(ids.legacyIdFromImageFile(imageFile)).toBeUndefined();
    });
  });
});
