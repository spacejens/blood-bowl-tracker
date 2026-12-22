import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { RosterParserService } from './roster-parser.service';
import { TpIdShapeService } from './tp-id-shape.service';
import { TpSkillRefMapperService } from './tp-skill-ref-mapper.service';

const ZERO = { MA: 0, ST: 0, AG: 0, PA: 0, AV: 0 };

/** A roster whose players carry the given `attributeModifiers`, in order. */
function rosterBody(modifiers: unknown[]): Record<string, unknown> {
  return {
    id: 123,
    teamName: 'The Dwarf Team',
    teamRace: 'Dwarf_BB2025',
    player: { applicationUserId: 'guid-coach-1', userNameToShow: 'Coach One' },
    lineUps: modifiers.map((attributeModifiers, index) => ({
      id: 1000 + index,
      name: `Dwarf ${index}`,
      number: index + 1,
      lineUpMasterId: 952,
      rosterId: 123,
      position: 'Dwarf Lineman',
      totalStarPlayerPoints: 6,
      ...(attributeModifiers === undefined ? {} : { attributeModifiers }),
    })),
    rosterMaster: { name: 'Dwarf', starPlayersMasters: [], lineUpMasters: [] },
  };
}

describe('RosterParserService characteristic modifiers', () => {
  let service: RosterParserService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      // Both collaborators are pure and dependency-free (CLAUDE.md carve-out).
      providers: [
        RosterParserService,
        TpSkillRefMapperService,
        TpIdShapeService,
      ],
    }).compile();
    service = moduleRef.get(RosterParserService);
  });

  const modifiersOf = (modifiers: unknown[]) =>
    service
      .parse(rosterBody(modifiers))
      .players.map((player) => player.characteristicModifiers);

  it('counts improvements and reductions per characteristic', () => {
    expect(
      modifiersOf([
        [
          { attribute: 'MA', value: 1 },
          { attribute: 'MA', value: 1 },
          { attribute: 'AG', value: 1 },
          { attribute: 'ST', value: -1 },
          { attribute: 'PA', value: -1 },
          { attribute: 'AV', value: -1 },
          { attribute: 'AV', value: -1 },
        ],
      ]),
    ).toEqual([
      {
        increases: { ...ZERO, MA: 2, AG: 1 },
        reductions: { ...ZERO, ST: 1, PA: 1, AV: 2 },
      },
    ]);
  });

  it('never nets an improvement against a reduction of the same characteristic', () => {
    expect(
      modifiersOf([
        [
          { attribute: 'AV', value: 1 },
          { attribute: 'AV', value: -1 },
        ],
      ]),
    ).toEqual([
      { increases: { ...ZERO, AV: 1 }, reductions: { ...ZERO, AV: 1 } },
    ]);
  });

  it('gives zero counts to a player without the list when another one has it', () => {
    expect(modifiersOf([undefined, [{ attribute: 'ST', value: 1 }]])).toEqual([
      { increases: ZERO, reductions: ZERO },
      { increases: { ...ZERO, ST: 1 }, reductions: ZERO },
    ]);
  });

  it('takes an empty list as the roster stating its modifiers', () => {
    expect(modifiersOf([[], undefined])).toEqual([
      { increases: ZERO, reductions: ZERO },
      { increases: ZERO, reductions: ZERO },
    ]);
  });

  it('gives no counts when no player of the roster has the list', () => {
    expect(modifiersOf([undefined, undefined])).toEqual([undefined, undefined]);
  });

  it('takes a null list as absent', () => {
    expect(modifiersOf([null, null])).toEqual([undefined, undefined]);
    expect(modifiersOf([null, []])).toEqual([
      { increases: ZERO, reductions: ZERO },
      { increases: ZERO, reductions: ZERO },
    ]);
  });

  it.each([
    ['attribute', { attribute: 'XX', value: 1 }],
    ['value', { attribute: 'MA', value: 2 }],
    ['value', { attribute: 'MA', value: 0 }],
  ])('rejects a roster with an unrecognised %s: %o', (field, modifier) => {
    expect(() => service.parse(rosterBody([[modifier]]))).toThrow(
      `lineUps.0.attributeModifiers.0.${field}`,
    );
  });
});
