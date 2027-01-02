import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type { TpFeedHistoryFiring } from '../read-tp-feed-history/tp-feed-history-index.service';
import { FeedRosterLinkService } from './feed-roster-link.service';
import { candidate, teamPlayer } from './fill-plan.test-helpers';
import {
  type DepartureInput,
  PlayerDepartureService,
} from './player-departure.service';

const at = (day: string): Date => new Date(`${day}T19:00:00+00:00`);

/** Flame (Gnoblar Lineman) of roster 24801, fired on 1 April 2024. */
function firing(
  overrides: Partial<TpFeedHistoryFiring> = {},
): TpFeedHistoryFiring {
  return {
    messageId: '1057968552151359501',
    link: 'https://discord.com/channels/1/2/1057968552151359501',
    timestamp: at('2024-04-01'),
    teamName: 'Firestarters',
    playerNumber: '13',
    playerName: 'Flame',
    position: 'Gnoblar Lineman',
    rosterLink: 'https://tourplay.net/en/blood-bowl/roster/24801',
    ...overrides,
  };
}

/** Retired Flame, last named in a match on 1 March 2024, and the post of his firing. */
function departureInput(
  overrides: Partial<DepartureInput> = {},
): DepartureInput {
  return {
    candidates: [candidate({ status: 'retired' })],
    deathTimes: [],
    lastNamedTimes: [{ playerId: 1, lastNamedAt: at('2024-03-01') }],
    fired: [firing()],
    rosters: [{ teamId: 20, rosterId: '24801' }],
    players: [teamPlayer()],
    ...overrides,
  };
}

describe('PlayerDepartureService', () => {
  let service: PlayerDepartureService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      // FeedRosterLinkService is a pure chain: passed real.
      providers: [
        PlayerDepartureService,
        FeedRosterLinkService,
        TpIdShapeService,
      ],
    }).compile();
    service = moduleRef.get(PlayerDepartureService);
  });

  describe('by death', () => {
    const deathTimes = [{ playerId: 1, diedAt: at('2024-03-15') }];

    it.each(['dead', null] as const)(
      'takes the death time with a stored status of %s, whatever was posted',
      (status) => {
        expect(
          service.find(
            departureInput({ candidates: [candidate({ status })], deathTimes }),
          ),
        ).toEqual(new Map([[1, at('2024-03-15')]]));
      },
    );

    it.each(['active', 'temporarily_retired'] as const)(
      'takes no time with a stored status of %s, which contradicts both',
      (status) => {
        expect(
          service.find(
            departureInput({ candidates: [candidate({ status })], deathTimes }),
          ),
        ).toEqual(new Map());
      },
    );

    it('takes the firing, not the death, with a stored status of retired', () => {
      expect(service.find(departureInput({ deathTimes }))).toEqual(
        new Map([[1, at('2024-04-01')]]),
      );
    });
  });

  describe('by firing', () => {
    it("takes the post's time", () => {
      expect(service.find(departureInput())).toEqual(
        new Map([[1, at('2024-04-01')]]),
      );
    });

    it('takes the latest of several posts, whatever their order', () => {
      expect(
        service.find(
          departureInput({
            fired: [
              firing({ timestamp: at('2024-05-01') }),
              firing(),
              firing({ timestamp: at('2024-02-01') }),
            ],
          }),
        ),
      ).toEqual(new Map([[1, at('2024-05-01')]]));
    });

    it('tells a player from others of the team by name and position', () => {
      expect(
        service.find(
          departureInput({
            players: [
              teamPlayer(),
              teamPlayer({ playerId: 2, playerName: 'Ember' }),
              teamPlayer({ playerId: 3, positionName: 'Ogre Blocker' }),
              teamPlayer({ playerId: 4, teamId: 21 }),
            ],
          }),
        ),
      ).toEqual(new Map([[1, at('2024-04-01')]]));
    });

    it.each<[string, Partial<DepartureInput>]>([
      ['nothing was posted', { fired: [] }],
      [
        'the post names another player',
        { fired: [firing({ playerName: 'Ember' })] },
      ],
      [
        'the post names another position',
        { fired: [firing({ position: 'Ogre Blocker' })] },
      ],
      [
        'the roster is no stored team',
        { rosters: [{ teamId: 20, rosterId: '99' }] },
      ],
      [
        'the roster link cannot be read',
        { fired: [firing({ rosterLink: 'https://tourplay.net/en' })] },
      ],
      [
        'a team mate shares his name and position',
        { players: [teamPlayer(), teamPlayer({ playerId: 2 })] },
      ],
      [
        'a namesake is on another team with that roster id',
        {
          rosters: [
            { teamId: 20, rosterId: '24801' },
            { teamId: 21, rosterId: '24801' },
          ],
          players: [teamPlayer(), teamPlayer({ playerId: 2, teamId: 21 })],
        },
      ],
      [
        'a later match names him',
        {
          lastNamedTimes: [{ playerId: 1, lastNamedAt: at('2024-04-02') }],
        },
      ],
      [
        'a match played at the time of the post names him',
        {
          lastNamedTimes: [{ playerId: 1, lastNamedAt: at('2024-04-01') }],
        },
      ],
      ['no last appearance is known', { lastNamedTimes: [] }],
      [
        'the time of one of his posts cannot be read',
        { fired: [firing(), firing({ timestamp: new Date('not a date') })] },
      ],
    ])('takes no time when %s', (_name, overrides) => {
      expect(service.find(departureInput(overrides))).toEqual(new Map());
    });
  });
});
