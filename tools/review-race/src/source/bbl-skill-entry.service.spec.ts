import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { BblSkillEntryService } from './bbl-skill-entry.service';

describe('BblSkillEntryService', () => {
  let service: BblSkillEntryService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [BblSkillEntryService],
    }).compile();
    service = moduleRef.get(BblSkillEntryService);
  });

  it('splits a comma-separated cell into one ref per skill', () => {
    expect(service.parseCell('Block, Dodge, Tackle')).toEqual([
      { name: 'Block', attributeValue: undefined },
      { name: 'Dodge', attributeValue: undefined },
      { name: 'Tackle', attributeValue: undefined },
    ]);
  });

  it('splits a trailing parenthetical into an attribute value', () => {
    expect(service.parseCell('Loner (4+)')).toEqual([
      { name: 'Loner', attributeValue: '4+' },
    ]);
  });

  it('splits a parenthetical written without a space before it', () => {
    expect(service.parseCell('Mighty Blow(+1)')).toEqual([
      { name: 'Mighty Blow', attributeValue: '+1' },
    ]);
  });

  it('collapses non-breaking spaces and runs of whitespace', () => {
    expect(service.parseCell('Thick\u00a0Skull ,  Block')).toEqual([
      { name: 'Thick Skull', attributeValue: undefined },
      { name: 'Block', attributeValue: undefined },
    ]);
    expect(service.parseCell('Thick  \u00a0 Skull')).toEqual([
      { name: 'Thick Skull', attributeValue: undefined },
    ]);
  });

  it('returns no refs for a blank cell', () => {
    expect(service.parseCell('  ')).toEqual([]);
  });

  it('keeps a garbled entry verbatim rather than repairing it', () => {
    // The importer repairs known garbled entries; this tool must show what
    // the page actually says, because that repair is under review.
    expect(service.parseCell('Secret Weapon 6+)')).toEqual([
      { name: 'Secret Weapon 6+)', attributeValue: undefined },
    ]);
  });

  it('keeps an entry verbatim when text follows the closing parenthesis', () => {
    expect(service.parseCell('Loner (4+) extra')).toEqual([
      { name: 'Loner (4+) extra', attributeValue: undefined },
    ]);
  });
});
