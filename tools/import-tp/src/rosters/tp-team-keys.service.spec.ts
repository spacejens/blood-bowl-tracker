import type { TpRoster } from '@blood-bowl-tracker/parse-tp';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type { RosterEntry } from '../source/roster-collection.service';
import { TpTeamKeysService } from './tp-team-keys.service';

const UUID = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
const AWAY_UUID = 'f0000000-0000-4000-8000-000000000000';

function rosterEntry(id: string, legacyId?: string): RosterEntry {
  const roster: TpRoster = {
    id,
    ...(legacyId === undefined ? {} : { legacyId }),
    teamName: 'Team',
    teamRaceCode: 'Orc',
    raceName: 'Orc',
    coachTpId: 'coach-1',
    coachName: 'Coach 1',
    positions: [],
    starPositions: [],
    players: [],
  };
  return { roster, era: 'Fourth era', competition: 'comp', content: {} };
}

describe('TpTeamKeysService', () => {
  let service: TpTeamKeysService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpTeamKeysService,
        // Pure and dependency-free (CLAUDE.md carve-out).
        TpIdShapeService,
      ],
    }).compile();
    service = moduleRef.get(TpTeamKeysService);
  });

  it.each([
    [
      'the copy naming it first',
      [rosterEntry(UUID, '220540'), rosterEntry(UUID)],
    ],
    [
      'the copy naming it last',
      [rosterEntry(UUID), rosterEntry(UUID, '220540')],
    ],
  ])(
    'takes a UUID roster old id from any of its copies, %s',
    (_label, rosters) => {
      expect(service.legacyIdsByUuid({ rosters, matches: [] })).toEqual(
        new Map([[UUID, '220540']]),
      );
    },
  );

  it('takes old ids from both sides of every match', () => {
    expect(
      service.legacyIdsByUuid({
        rosters: [rosterEntry(UUID)],
        matches: [
          {
            homeTeamTpId: '163386',
            awayTeamTpId: UUID,
            awayTeamLegacyTpId: '220540',
          },
          {
            homeTeamTpId: AWAY_UUID,
            homeTeamLegacyTpId: '230000',
            awayTeamTpId: UUID,
          },
        ],
      }),
    ).toEqual(
      new Map([
        [UUID, '220540'],
        [AWAY_UUID, '230000'],
      ]),
    );
  });

  it('maps nothing for numeric-only data', () => {
    expect(
      service.legacyIdsByUuid({
        rosters: [rosterEntry('163386', '163999')],
        matches: [{ homeTeamTpId: '163386', awayTeamTpId: '1' }],
      }),
    ).toEqual(new Map());
  });
});
