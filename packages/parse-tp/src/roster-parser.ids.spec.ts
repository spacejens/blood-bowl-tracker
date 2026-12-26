import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { RosterParserService } from './roster-parser.service';
import { TpIdShapeService } from './tp-id-shape.service';
import { TpSkillRefMapperService } from './tp-skill-ref-mapper.service';

const UUID = 'bdc37d92-e867-4968-b3aa-ced1ff984414';

function rosterBody(
  id: number | string,
  imageFile?: string,
): Record<string, unknown> {
  return {
    id,
    ...(imageFile === undefined ? {} : { imageFile }),
    teamName: 'Toltorp Titans',
    teamRace: 'Ogre_BB2025',
    player: { applicationUserId: 'guid-coach-1', userNameToShow: 'Coach' },
    lineUps: [
      {
        id: 3415743,
        name: 'Dadd Firebranch',
        number: 3,
        lineUpMasterId: 999,
        rosterId: id,
        position: 'Ogre Runt Punter',
        totalStarPlayerPoints: 4,
      },
    ],
    rosterMaster: { name: 'Ogre', starPlayersMasters: [], lineUpMasters: [] },
  };
}

describe('RosterParserService ids', () => {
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

  it('reads an old numeric roster id as its decimal string, with no legacy id', () => {
    const roster = service.parse(rosterBody(167599, '167599-wtyewp1m.2ep.png'));

    expect(roster.id).toBe('167599');
    expect(roster.legacyId).toBeUndefined();
    expect(roster.players[0]?.rosterId).toBe('167599');
  });

  it('reads a UUID roster id, with the old numeric id from its image file', () => {
    const roster = service.parse(
      rosterBody(UUID, '220540_x3_2ytqr45g0a33.avif'),
    );

    expect(roster.id).toBe(UUID);
    expect(roster.legacyId).toBe('220540');
    expect(roster.players[0]?.rosterId).toBe(UUID);
  });

  it('has no legacy id for a UUID roster without a numbered image', () => {
    expect(service.parse(rosterBody(UUID)).legacyId).toBeUndefined();
  });

  it('rejects a roster id given as 32 bare hex digits', () => {
    expect(() => service.parse(rosterBody(UUID.replaceAll('-', '')))).toThrow();
  });
});
