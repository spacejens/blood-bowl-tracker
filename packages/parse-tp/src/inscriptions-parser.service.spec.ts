import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { InscriptionsParserService } from './inscriptions-parser.service';
import { TpIdShapeService } from './tp-id-shape.service';

describe('InscriptionsParserService', () => {
  let service: InscriptionsParserService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      // The id shaper is pure and dependency-free, so it is passed real.
      providers: [InscriptionsParserService, TpIdShapeService],
    }).compile();
    service = moduleRef.get(InscriptionsParserService);
  });

  it('flattens every category into one TpCoach[] with trimmed names', () => {
    const result = service.parseCoaches({
      '22494': [
        {
          player: {
            id: '17cc91d4-aaf6-45c9-134d-08dacad31bb4',
            userNameToShow: 'Andreas Gunnarsson ',
            nafNumber: 19767,
          },
        },
      ],
      '22495': [
        {
          player: {
            id: 'bbbb2222-aaf6-45c9-134d-08dacad31bb4',
            userNameToShow: 'Second Coach',
            nafNumber: 100,
          },
        },
      ],
    });

    expect(result).toEqual([
      {
        id: '17cc91d4-aaf6-45c9-134d-08dacad31bb4',
        name: 'Andreas Gunnarsson',
        nafNumber: 19767,
      },
      {
        id: 'bbbb2222-aaf6-45c9-134d-08dacad31bb4',
        name: 'Second Coach',
        nafNumber: 100,
      },
    ]);
  });

  it('omits nafNumber when the player has none', () => {
    const result = service.parseCoaches({
      '1': [
        {
          player: {
            id: 'no-naf-id',
            userNameToShow: 'No Naf Coach',
          },
        },
      ],
    });

    expect(result).toEqual([{ id: 'no-naf-id', name: 'No Naf Coach' }]);
    expect(result[0]).not.toHaveProperty('nafNumber');
  });

  it('drops extra unrecognized fields on the entry and player, not rejecting them', () => {
    const result = service.parseCoaches({
      '1': [
        {
          state: 7,
          inscriptionDate: '2021-01-01',
          player: {
            id: 'id-1',
            userNameToShow: 'Coach',
            nafNumber: 5,
            nafUser: 'moldline',
            nafVerified: true,
            country: 'SE',
            language: 'en',
          },
          roster: { teamName: 'X' },
        },
      ],
    });

    expect(result).toEqual([{ id: 'id-1', name: 'Coach', nafNumber: 5 }]);
  });

  it('keeps duplicate ids across categories (dedup is the importer job)', () => {
    const result = service.parseCoaches({
      '1': [{ player: { id: 'dup', userNameToShow: 'A' } }],
      '2': [{ player: { id: 'dup', userNameToShow: 'A' } }],
    });

    expect(result).toHaveLength(2);
    expect(result[0]?.id).toBe('dup');
    expect(result[1]?.id).toBe('dup');
  });

  it('returns an empty array for an empty inscriptions object', () => {
    expect(service.parseCoaches({})).toEqual([]);
  });

  it('throws naming the field when player.id is missing', () => {
    expect(() =>
      service.parseCoaches({ '1': [{ player: { userNameToShow: 'A' } }] }),
    ).toThrow(/id/v);
  });

  it('throws naming the field when player.userNameToShow is missing', () => {
    expect(() =>
      service.parseCoaches({ '1': [{ player: { id: 'x' } }] }),
    ).toThrow(/userNameToShow/v);
  });

  it('throws when nafNumber is present but not a number', () => {
    expect(() =>
      service.parseCoaches({
        '1': [{ player: { id: 'x', userNameToShow: 'A', nafNumber: 'nope' } }],
      }),
    ).toThrow(/nafNumber/v);
  });

  it('throws when a category value is not an array', () => {
    expect(() => service.parseCoaches({ '1': { not: 'an array' } })).toThrow();
  });

  it('throws when the body is not an object', () => {
    expect(() => service.parseCoaches(null)).toThrow();
    expect(() => service.parseCoaches('not json')).toThrow();
  });

  it('reads each inscription with its team, in either id format', () => {
    const content = {
      '22494': [
        {
          id: 181278,
          player: { id: 'g2', userNameToShow: 'B' },
          roster: { id: 164848 },
        },
      ],
      '26674': [
        {
          id: 240132,
          player: { id: 'g1', userNameToShow: 'A' },
          roster: { id: 'bdc37d92-e867-4968-b3aa-ced1ff984414' },
        },
      ],
    };

    expect(service.parseInscriptionTeams(content)).toEqual([
      { inscriptionId: 181278, rosterId: '164848' },
      {
        inscriptionId: 240132,
        rosterId: 'bdc37d92-e867-4968-b3aa-ced1ff984414',
      },
    ]);
    expect(service.parseRosterIds(content)).toEqual([
      '164848',
      'bdc37d92-e867-4968-b3aa-ced1ff984414',
    ]);
  });

  it('reads an inscription with no id as its team alone', () => {
    const content = {
      '1': [{ player: { id: 'g', userNameToShow: 'A' }, roster: { id: 1 } }],
    };

    expect(service.parseInscriptionTeams(content)).toEqual([{ rosterId: '1' }]);
    expect(service.parseRosterIds(content)).toEqual(['1']);
  });

  it('rejects an inscription id that is not an integer', () => {
    expect(() =>
      service.parseInscriptionTeams({
        '1': [{ id: 'x', roster: { id: 1 } }],
      }),
    ).toThrow(/Invalid TP inscriptions JSON: 1\.0\.id/v);
  });

  describe('parseRosterIds', () => {
    it("lists every registration's roster id across categories, keeping duplicates", () => {
      expect(
        service.parseRosterIds({
          '22308': [
            {
              id: 181001,
              roster: { id: 163386, teamName: 'Ruddalen Rotters' },
            },
            { id: 181002, roster: { id: 179769 } },
          ],
          '22309': [{ id: 181003, roster: { id: 163386 } }],
        }),
      ).toEqual(['163386', '179769', '163386']);
    });

    it('returns an empty list for a body with no registrations', () => {
      expect(service.parseRosterIds({ '22308': [] })).toEqual([]);
    });

    it('throws naming the field when a registration has no roster id', () => {
      expect(() =>
        service.parseRosterIds({ '22308': [{ id: 181001, roster: {} }] }),
      ).toThrow(/22308\.0\.roster\.id/v);
    });
  });
});
