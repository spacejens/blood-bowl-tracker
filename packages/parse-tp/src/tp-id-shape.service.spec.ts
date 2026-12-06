import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { TpIdShapeService } from './tp-id-shape.service';

const TEAM_UUID = 'bdc37d92-e867-4968-b3aa-ced1ff984414';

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

    it('keeps a numeric string as written', () => {
      expect(ids.normalize('566088')).toBe('566088');
    });

    it('keeps a 32-digit numeric string as written', () => {
      const digits = '12345678901234567890123456789012';
      expect(ids.normalize(digits)).toBe(digits);
      expect(ids.isLegacyNumeric(ids.normalize(digits))).toBe(true);
    });
  });

  describe('normalizeEventRosterId', () => {
    it('writes a numeric id as its decimal string', () => {
      expect(ids.normalizeEventRosterId(163386)).toBe('163386');
    });

    it('hyphenates a UUID given as 32 hex digits, lower-cased', () => {
      expect(
        ids.normalizeEventRosterId('BDC37D92E8674968B3AACED1FF984414'),
      ).toBe('bdc37d92-e867-4968-b3aa-ced1ff984414');
    });

    it('hyphenates 32 bare hex digits even when all of them are digits', () => {
      expect(
        ids.normalizeEventRosterId('12345678901234567890123456789012'),
      ).toBe('12345678-9012-3456-7890-123456789012');
    });

    it('keeps a hyphenated UUID, lower-cased', () => {
      expect(ids.normalizeEventRosterId(TEAM_UUID.toUpperCase())).toBe(
        TEAM_UUID,
      );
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

  describe('legacyIdsByUuid', () => {
    it('maps a UUID to the old id any of its copies names', () => {
      expect(
        ids.legacyIdsByUuid([
          { id: TEAM_UUID },
          { id: TEAM_UUID, legacyId: '220540' },
          { id: '163386', legacyId: '163999' },
        ]),
      ).toEqual(new Map([[TEAM_UUID, '220540']]));
    });

    it.each([
      ['the lower one first', ['220540', '230000']],
      ['the higher one first', ['230000', '220540']],
    ])(
      'keeps the lowest of several claimed old ids, given %s',
      (_label, claims) => {
        const teams = claims.map((legacyId) => ({ id: TEAM_UUID, legacyId }));

        expect(ids.legacyIdsByUuid(teams).get(TEAM_UUID)).toBe('220540');
      },
    );
  });

  describe('teamKey', () => {
    it('keys a numeric-id team by its own id, whatever the aliases say', () => {
      expect(ids.teamKey('163386', new Map([['163386', '163999']]))).toBe(
        '163386',
      );
    });

    it('keys a UUID team by its old numeric id', () => {
      expect(ids.teamKey(TEAM_UUID, new Map([[TEAM_UUID, '220540']]))).toBe(
        '220540',
      );
    });

    it('keys a UUID team with no old numeric id by its UUID', () => {
      expect(ids.teamKey(TEAM_UUID, new Map())).toBe(TEAM_UUID);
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
      ['12345678-1234-4abc-8def-123456789abc.png'],
      ['12345678-1234-4ABC-8DEF-123456789ABC_x3.avif'],
    ])('reads nothing from %s', (imageFile) => {
      expect(ids.legacyIdFromImageFile(imageFile)).toBeUndefined();
    });
  });
});
