import { RosterCopyPrecedenceService } from '@blood-bowl-tracker/import-shared';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { TpIdOrderService } from '@blood-bowl-tracker/read-tp-files';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { TpRosterCopy } from './tp-roster-copy-reader.service';
import { TpRosterCopySelectionService } from './tp-roster-copy-selection.service';

function copy(
  competition: string,
  finishedAt: number | undefined,
  playerIds: string[],
): TpRosterCopy {
  const rosterId = '164848';
  return {
    era: 'fourth-era',
    rosterId,
    source: `fourth-era/${competition}/rosters_${rosterId}.json`,
    finishedAt: finishedAt === undefined ? undefined : new Date(finishedAt),
    playerIds,
  };
}

describe('TpRosterCopySelectionService', () => {
  let service: TpRosterCopySelectionService;
  let precedence: RosterCopyPrecedenceService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      // Every collaborator is pure and dependency-free, so the cases assert
      // the whole rule.
      providers: [
        TpRosterCopySelectionService,
        RosterCopyPrecedenceService,
        TpIdOrderService,
        TpIdShapeService,
      ],
    }).compile();
    service = moduleRef.get(TpRosterCopySelectionService);
    precedence = moduleRef.get(RosterCopyPrecedenceService);
  });

  it('throws when no copy of a roster is chosen', () => {
    vi.spyOn(precedence, 'newest').mockReturnValue([]);

    expect(() =>
      service.select({ copies: [copy('a', 5, ['1'])], unreadable: [] }),
    ).toThrow('No copy was chosen of roster 164848 in fourth-era.');
  });

  it('picks the copy whose newest match finished last, and names who only older copies list', () => {
    expect(
      service.select({
        copies: [
          copy('chaos-cup-8', 100, ['1', '2463398']),
          copy('sasong-30', 300, ['1', '5']),
          copy('sasong-29', 200, ['7']),
        ],
        unreadable: [],
      }),
    ).toEqual([
      {
        era: 'fourth-era',
        rosterId: '164848',
        chosen: ['fourth-era/sasong-30/rosters_164848.json'],
        listed: ['1', '5'],
        listedElsewhere: ['7', '2463398'],
      },
    ]);
  });

  it('counts a copy with no finish instant as older than any with one', () => {
    const group = defined(
      service.select({
        copies: [copy('a', undefined, ['1']), copy('b', 5, ['2'])],
        unreadable: [],
      })[0],
    );

    expect(group.chosen).toEqual(['fourth-era/b/rosters_164848.json']);
    expect(group.listed).toEqual(['2']);
  });

  it('keeps every tied copy and lists only the players all of them list', () => {
    const group = defined(
      service.select({
        copies: [copy('b', 5, ['1', '2']), copy('a', 5, ['2', '3'])],
        unreadable: [],
      })[0],
    );

    expect(group.chosen).toEqual([
      'fourth-era/a/rosters_164848.json',
      'fourth-era/b/rosters_164848.json',
    ]);
    expect(group.listed).toEqual(['2']);
    expect(group.listedElsewhere).toEqual(['1', '3']);
  });

  it('ties copies that both have no finish instant', () => {
    const group = defined(
      service.select({
        copies: [copy('a', undefined, ['1']), copy('b', undefined, ['1'])],
        unreadable: [],
      })[0],
    );

    expect(group.chosen).toHaveLength(2);
    expect(group.listed).toEqual(['1']);
  });

  it('leaves a group with an unreadable copy undetermined', () => {
    expect(
      service.select({
        copies: [copy('a', 5, ['2', '1'])],
        unreadable: [{ era: 'fourth-era', rosterId: '164848' }],
      }),
    ).toEqual([
      {
        era: 'fourth-era',
        rosterId: '164848',
        chosen: [],
        listed: [],
        listedElsewhere: ['1', '2'],
      },
    ]);
  });

  it('keeps a group whose only copy is unreadable, empty', () => {
    expect(
      service.select({
        copies: [],
        unreadable: [{ era: 'third-era', rosterId: '9' }],
      }),
    ).toEqual([
      {
        era: 'third-era',
        rosterId: '9',
        chosen: [],
        listed: [],
        listedElsewhere: [],
      },
    ]);
  });

  it('groups by era directory and roster id, ordered by era then TP id order', () => {
    const groups = service.select({
      copies: [
        { ...copy('a', 1, ['1']), rosterId: '10' },
        { ...copy('a', 1, ['2']), rosterId: '9' },
        { ...copy('a', 1, ['3']), rosterId: '9', era: 'third-era' },
      ],
      unreadable: [],
    });

    expect(groups.map((g) => [g.era, g.rosterId])).toEqual([
      ['fourth-era', '9'],
      ['fourth-era', '10'],
      ['third-era', '9'],
    ]);
  });

  it('orders rosters of one era by TP id order when they arrive in that order', () => {
    const groups = service.select({
      copies: [
        { ...copy('a', 1, ['1']), rosterId: '9' },
        { ...copy('a', 1, ['2']), rosterId: '10' },
        { ...copy('a', 1, ['3']), rosterId: '100' },
      ],
      unreadable: [],
    });

    expect(groups.map((g) => g.rosterId)).toEqual(['9', '10', '100']);
  });

  it('orders rosters of one era numeric ids first, then UUIDs', () => {
    const at = (rosterId: string): TpRosterCopy => ({
      era: 'fourth-era',
      rosterId,
      source: `fourth-era/c/rosters_${rosterId}.json`,
      finishedAt: new Date(1),
      playerIds: ['1'],
    });

    const groups = service.select({
      copies: [
        at('bdc37d92-e867-4968-b3aa-ced1ff984414'),
        at('167599'),
        at('9'),
      ],
      unreadable: [],
    });

    expect(groups.map((group) => group.rosterId)).toEqual([
      '9',
      '167599',
      'bdc37d92-e867-4968-b3aa-ced1ff984414',
    ]);
  });

  describe('a team read under its numeric id and under its UUID', () => {
    const uuid = 'bdc37d92-e867-4968-b3aa-ced1ff984414';
    const uuidCopy = (
      finishedAt: number,
      playerIds: string[],
    ): TpRosterCopy => ({
      era: 'fourth-era',
      rosterId: uuid,
      legacyId: '164848',
      source: `fourth-era/new/rosters_${uuid}.json`,
      finishedAt: new Date(finishedAt),
      playerIds,
    });

    it('groups both under the old numeric id and picks the newest copy', () => {
      const groups = service.select({
        copies: [copy('old', 300, ['1', '2']), uuidCopy(100, ['1'])],
        unreadable: [],
      });

      expect(groups).toEqual([
        {
          era: 'fourth-era',
          rosterId: '164848',
          chosen: ['fourth-era/old/rosters_164848.json'],
          listed: ['1', '2'],
          listedElsewhere: [],
        },
      ]);
    });

    it('picks the UUID copy when it is the newer one', () => {
      const groups = service.select({
        copies: [copy('old', 100, ['1', '2']), uuidCopy(300, ['1'])],
        unreadable: [],
      });

      expect(groups).toEqual([
        {
          era: 'fourth-era',
          rosterId: '164848',
          chosen: [`fourth-era/new/rosters_${uuid}.json`],
          listed: ['1'],
          listedElsewhere: ['2'],
        },
      ]);
    });

    it('marks the group undetermined for an unreadable copy of a UUID a readable copy names', () => {
      const groups = service.select({
        copies: [copy('old', 100, ['1']), uuidCopy(300, ['1'])],
        unreadable: [{ era: 'fourth-era', rosterId: uuid }],
      });

      expect(groups).toEqual([
        {
          era: 'fourth-era',
          rosterId: '164848',
          chosen: [],
          listed: [],
          listedElsewhere: ['1'],
        },
      ]);
    });

    it('leaves an unreadable UUID copy no readable copy names in a group of its own', () => {
      const groups = service.select({
        copies: [copy('old', 100, ['1'])],
        unreadable: [{ era: 'fourth-era', rosterId: uuid }],
      });

      expect(groups.map((group) => group.rosterId)).toEqual(['164848', uuid]);
    });

    it.each([
      ['the copy naming the old id first', true],
      ['the copy naming no old id first', false],
    ])(
      'groups copies of one UUID of which only some name the old id, %s',
      (_label, namingFirst) => {
        const naming = {
          ...uuidCopy(100, ['1']),
          source: 'fourth-era/a/x.json',
        };
        const { legacyId: _unnamed, ...plainCopy } = uuidCopy(300, ['1']);
        const plain = { ...plainCopy, source: 'fourth-era/b/x.json' };

        const groups = service.select({
          copies: namingFirst ? [naming, plain] : [plain, naming],
          unreadable: [],
        });

        expect(groups).toEqual([
          {
            era: 'fourth-era',
            rosterId: '164848',
            chosen: ['fourth-era/b/x.json'],
            listed: ['1'],
            listedElsewhere: [],
          },
        ]);
      },
    );

    it('keys a UUID claimed with different old ids by the lowest, in either order', () => {
      const claiming = (legacyId: string): TpRosterCopy => ({
        ...uuidCopy(100, ['1']),
        legacyId,
        source: `fourth-era/${legacyId}/x.json`,
      });

      for (const copies of [
        [claiming('164848'), claiming('170000')],
        [claiming('170000'), claiming('164848')],
      ]) {
        expect(
          service.select({ copies, unreadable: [] }).map((g) => g.rosterId),
        ).toEqual(['164848']);
      }
    });
  });
});
