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
    expect(service.parseCell('Thick Skull ,  Block')).toEqual([
      { name: 'Thick Skull', attributeValue: undefined },
      { name: 'Block', attributeValue: undefined },
    ]);
  });

  it('turns a non-breaking space inside a skill name into a plain space', () => {
    expect(service.parseCell('Mighty\u00a0Blow')).toEqual([
      { name: 'Mighty Blow', attributeValue: undefined },
    ]);
  });

  it('collapses a run of spaces inside a skill name to one', () => {
    expect(service.parseCell('Thick   Skull')).toEqual([
      { name: 'Thick Skull', attributeValue: undefined },
    ]);
  });

  it('keeps text after a closing parenthesis verbatim instead of splitting a value off', () => {
    expect(service.parseCell('Loner (4+) extra')).toEqual([
      { name: 'Loner (4+) extra', attributeValue: undefined },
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
});
