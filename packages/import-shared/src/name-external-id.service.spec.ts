import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { NameExternalIdService } from './name-external-id.service';

describe('NameExternalIdService', () => {
  let service: NameExternalIdService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [NameExternalIdService],
    }).compile();
    service = moduleRef.get(NameExternalIdService);
  });

  it('returns the bare name for a coach', () => {
    expect(service.forCoach('Ada Lovelace')).toBe('Ada Lovelace');
  });

  it('returns the bare name for a competition group', () => {
    expect(service.forCompetitionGroup('Stunty Leeg')).toBe('Stunty Leeg');
  });

  it('returns the bare name for an era', () => {
    expect(service.forEra('Season 12')).toBe('Season 12');
  });

  it('returns the bare name for a league', () => {
    expect(service.forLeague('My League')).toBe('My League');
  });

  it('returns the bare name for a rules set', () => {
    expect(service.forRulesSet('CRP')).toBe('CRP');
  });

  it('returns the bare name for a skill', () => {
    expect(service.forSkill('Dodge')).toBe('Dodge');
  });

  it.each([
    ['The Reikland Reavers', 'the reikland reavers'],
    ['BEEFCAKE BULLIES', 'beefcake bullies'],
    ['ÅKERBY ÄLVOR & ÖRNAR', 'åkerby älvor & örnar'],
    ['40 grinders', '40 grinders'],
    ['ΟΔΟΣ', 'οδοσ'],
    ['οδος', 'οδοσ'],
    ['İSTANBUL', 'i\u0307stanbul'],
  ])('returns the lower-case name for a team, %s', (name, expected) => {
    expect(service.forTeam(name)).toBe(expected);
  });

  it('returns the bare name for a race', () => {
    expect(service.forRace('Necromantic Horror')).toBe('Necromantic Horror');
  });

  it('returns the bare name for a star position', () => {
    expect(service.forStarPosition('Griff Oberwald')).toBe('Griff Oberwald');
  });

  it('scopes a regular position id by race name', () => {
    expect(service.forPosition('Necromantic Horror', 'Zombie')).toBe(
      'Necromantic Horror: Zombie',
    );
  });
});
