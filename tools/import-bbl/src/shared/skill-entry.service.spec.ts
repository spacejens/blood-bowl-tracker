import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { SkillEntryService } from './skill-entry.service';

describe('SkillEntryService', () => {
  let service: SkillEntryService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [SkillEntryService],
    }).compile();
    service = moduleRef.get(SkillEntryService);
  });

  it('passes a plain skill name through', () => {
    expect(service.resolveSkillRefs('Block')).toEqual([{ name: 'Block' }]);
  });

  it('splits a trailing parenthetical into an attribute value', () => {
    expect(service.resolveSkillRefs('Loner (4+)')).toEqual([
      { name: 'Loner', attributeValue: '4+' },
    ]);
  });

  it('splits a parenthetical with no space before it', () => {
    expect(service.resolveSkillRefs('Mighty Blow(+1)')).toEqual([
      { name: 'Mighty Blow', attributeValue: '+1' },
    ]);
  });

  it('treats an entry with text after the closing paren as a bare name', () => {
    expect(service.resolveSkillRefs('Loner (4+) extra')).toEqual([
      { name: 'Loner (4+) extra' },
    ]);
  });

  it('treats an entry with a line break before a parenthetical as a bare name', () => {
    expect(service.resolveSkillRefs('Loner\nBlock (x)')).toEqual([
      { name: 'Loner\nBlock (x)' },
    ]);
  });

  it('repairs a known garbled entry with a missing open paren', () => {
    expect(service.resolveSkillRefs('Secret Weapon 6+)')).toEqual([
      { name: 'Secret Weapon', attributeValue: '6+' },
    ]);
  });

  it('splits a known garbled entry that joined two skills', () => {
    expect(service.resolveSkillRefs('Leap Right Stuff')).toEqual([
      { name: 'Leap' },
      { name: 'Right Stuff' },
    ]);
  });

  it('drops a known garbled fragment that carries no skill', () => {
    expect(service.resolveSkillRefs('included in his price)')).toEqual([]);
  });

  it('splits the missing-comma entry into two skills', () => {
    expect(service.resolveSkillRefs('Really Stupid.Throw Team-Mate')).toEqual([
      { name: 'Really Stupid' },
      { name: 'Throw Team-Mate' },
    ]);
  });

  // This is not the player's real "Stunty" skill entry -- it's the front
  // half of a `<br>`-separated annotation ("Note: comes with Brick Far'th,
  // included in his price)") that BBL's own comma-splitting tore into two
  // garbled fragments; the real "Stunty" skill always appears earlier in
  // the same list as its own, well-formed entry.
  it('drops the other half of the torn Stunty annotation fragment', () => {
    expect(
      service.resolveSkillRefs("Stunty(Note: comes with Brick Far'th"),
    ).toEqual([]);
  });
});
