import type { ImportError } from '@blood-bowl-tracker/import';
import { ImportResultService } from '@blood-bowl-tracker/import';
import type { TpRoster } from '@blood-bowl-tracker/parse-tp';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type { RosterEntry } from '../source/roster-collection.service';
import { TpTeamKeysService } from './tp-team-keys.service';

const UUID = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
const AWAY_UUID = 'f0000000-0000-4000-8000-000000000000';

function rosterEntry(
  id: string,
  legacyId?: string,
  { teamName = 'Team', coachTpId = 'coach-1' } = {},
): RosterEntry {
  const roster: TpRoster = {
    id,
    ...(legacyId === undefined ? {} : { legacyId }),
    teamName,
    teamRaceCode: 'Orc',
    raceName: 'Orc',
    coachTpId,
    coachName: 'Coach 1',
    positions: [],
    starPositions: [],
    players: [],
  };
  return { roster, era: 'Fourth era', competition: 'comp', content: {} };
}

describe('TpTeamKeysService', () => {
  let service: TpTeamKeysService;
  let errors: ImportError[];

  beforeEach(async () => {
    errors = [];
    const moduleRef = await Test.createTestingModule({
      providers: [
        TpTeamKeysService,
        // Pure and dependency-free (CLAUDE.md carve-out).
        TpIdShapeService,
        ImportResultService,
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
      expect(service.legacyIdsByUuid({ rosters, matches: [], errors })).toEqual(
        new Map([[UUID, '220540']]),
      );
    },
  );

  it('takes old ids from both sides of every match', () => {
    expect(
      service.legacyIdsByUuid({
        rosters: [rosterEntry(UUID)],
        errors,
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
        errors,
        matches: [{ homeTeamTpId: '163386', awayTeamTpId: '1' }],
      }),
    ).toEqual(new Map());
  });

  it('reports nothing when each UUID has its own old id and names match', () => {
    service.legacyIdsByUuid({
      rosters: [
        rosterEntry('220540', undefined, { teamName: 'Da Boyz' }),
        rosterEntry(UUID, '220540', { teamName: 'Da Boyz' }),
        rosterEntry(AWAY_UUID, '230000', { teamName: 'Other' }),
      ],
      matches: [],
      errors,
    });

    expect(errors).toEqual([]);
  });

  it('reports one old id claimed by two UUIDs, naming all of them', () => {
    const map = service.legacyIdsByUuid({
      rosters: [rosterEntry(AWAY_UUID, '220540'), rosterEntry(UUID)],
      matches: [
        { homeTeamTpId: UUID, homeTeamLegacyTpId: '220540', awayTeamTpId: '1' },
      ],
      errors,
    });

    expect(map).toEqual(
      new Map([
        [AWAY_UUID, '220540'],
        [UUID, '220540'],
      ]),
    );
    expect(errors).toEqual([
      {
        item: { legacyTpId: '220540', tpIds: [UUID, AWAY_UUID] },
        message: `TP teams ${UUID} and ${AWAY_UUID} both name old TP id 220540, so they are imported as one team`,
      },
    ]);
  });

  it('reports a UUID whose old id is a numeric roster with a different team name', () => {
    service.legacyIdsByUuid({
      rosters: [
        rosterEntry('220540', undefined, { teamName: 'Da Boyz' }),
        rosterEntry(UUID, '220540', { teamName: 'Elf Lords' }),
        rosterEntry(UUID, undefined, { teamName: 'Elf Kings' }),
      ],
      matches: [],
      errors,
    });

    expect(errors).toEqual([
      {
        item: { tpId: UUID, legacyTpId: '220540' },
        message: `TP team ${UUID} names old TP id 220540, but their roster copies share no team name (${UUID}: "Elf Kings", "Elf Lords"; 220540: "Da Boyz"), so they are imported as one team`,
      },
    ]);
  });

  it('reports a UUID whose old id is a numeric roster of another coach', () => {
    service.legacyIdsByUuid({
      rosters: [
        rosterEntry('220540', undefined, { coachTpId: 'coach-2' }),
        rosterEntry(UUID, '220540'),
      ],
      matches: [],
      errors,
    });

    expect(errors).toEqual([
      {
        item: { tpId: UUID, legacyTpId: '220540' },
        message: `TP team ${UUID} names old TP id 220540, but their roster copies share no coach (${UUID}: "Team"; 220540: "Team"), so they are imported as one team`,
      },
    ]);
  });

  it('reports a differing team name and coach in one error', () => {
    service.legacyIdsByUuid({
      rosters: [
        rosterEntry('220540', undefined, { teamName: 'A', coachTpId: 'c-2' }),
        rosterEntry(UUID, '220540', { teamName: 'B' }),
      ],
      matches: [],
      errors,
    });

    expect(errors.map((error) => error.message)).toEqual([
      `TP team ${UUID} names old TP id 220540, but their roster copies share no team name and no coach (${UUID}: "B"; 220540: "A"), so they are imported as one team`,
    ]);
  });

  it('reports no name clash when any name of the UUID matches the numeric roster', () => {
    service.legacyIdsByUuid({
      rosters: [
        rosterEntry('220540', undefined, { teamName: 'Da Boyz' }),
        rosterEntry(UUID, '220540', { teamName: 'Da Boyz' }),
        rosterEntry(UUID, undefined, { teamName: 'Da Boyz Reborn' }),
      ],
      matches: [],
      errors,
    });

    expect(errors).toEqual([]);
  });

  it('reports no name clash when the old id has no numeric roster copy', () => {
    service.legacyIdsByUuid({
      rosters: [rosterEntry(UUID, '220540', { teamName: 'Elf Lords' })],
      matches: [],
      errors,
    });

    expect(errors).toEqual([]);
  });
});
