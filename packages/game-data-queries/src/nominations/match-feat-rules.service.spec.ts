import type { ActionType } from '@blood-bowl-tracker/domain-enums';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import type {
  MatchFeat,
  MatchFeatEvent,
  MatchFeatFacts,
  MatchFeatPlayer,
} from './match-feat-rules.service';
import { MatchFeatRulesService } from './match-feat-rules.service';

/** Match team ids. */
const HOME = 10;
const AWAY = 20;

/** Players 1 and 2 play for the home team, 3 and 4 for the away team. */
const PLAYER = 1;
const TEAMMATE = 2;
const VICTIM = 3;
const OTHER_VICTIM = 4;

function event(overrides: Partial<MatchFeatEvent>): MatchFeatEvent {
  return {
    actionType: null,
    actingPlayerId: null,
    actingMatchTeamId: null,
    consequenceType: null,
    consequencePlayerId: null,
    consequenceMatchTeamId: null,
    sppValue: null,
    ...overrides,
  };
}

function did(actionType: ActionType, sppValue: number | null = null) {
  return event({
    actionType,
    actingPlayerId: PLAYER,
    actingMatchTeamId: HOME,
    sppValue,
  });
}

/** SPP for the home team, from an action that meets no feat by itself. */
function scored(playerId: number | null, spp: number): MatchFeatEvent {
  return event({
    actionType: 'completion',
    actingPlayerId: playerId,
    actingMatchTeamId: HOME,
    sppValue: spp,
  });
}

function mvp(playerId: number): MatchFeatEvent {
  return { ...scored(playerId, 4), actionType: 'mvp_award' };
}

/** A home player killing an away player. */
function killed(
  playerId: number,
  victimId: number | null,
  actionType: ActionType = 'death',
): MatchFeatEvent {
  return event({
    actionType,
    actingPlayerId: playerId,
    actingMatchTeamId: HOME,
    consequenceType: 'death',
    consequencePlayerId: victimId,
    consequenceMatchTeamId: AWAY,
  });
}

function player(
  id: number,
  overrides: Partial<MatchFeatPlayer> = {},
): MatchFeatPlayer {
  return {
    id,
    name: `Player ${id}`,
    isStarPlayer: false,
    careerSppBefore: undefined,
    ...overrides,
  };
}

const times = (count: number, item: MatchFeatEvent) =>
  Array.from({ length: count }, () => item);

describe('MatchFeatRulesService', () => {
  let service: MatchFeatRulesService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [MatchFeatRulesService],
    }).compile();
    service = moduleRef.get(MatchFeatRulesService);
  });

  /** The feats of `PLAYER`; a draw between ordinary players by default. */
  function featsOf(
    events: MatchFeatEvent[],
    facts: Partial<MatchFeatFacts> = {},
  ): MatchFeat[] {
    const found = service.evaluate({
      events,
      players: [PLAYER, TEAMMATE, VICTIM, OTHER_VICTIM].map((id) => player(id)),
      winningMatchTeamId: null,
      ...facts,
    });
    return found.find(({ playerId }) => playerId === PLAYER)?.feats ?? [];
  }

  describe('carried_the_win', () => {
    const won = { winningMatchTeamId: HOME };

    it('is met by the only earner of 6 SPP for the winner', () => {
      expect(featsOf([scored(PLAYER, 2), scored(PLAYER, 4)], won)).toEqual([
        { kind: 'carried_the_win', spp: 6 },
      ]);
    });

    it('needs 6 SPP', () => {
      expect(featsOf([scored(PLAYER, 5)], won)).toEqual([]);
    });

    it.each([
      ['a draw', null],
      ['a loss', AWAY],
    ])('is not met in %s', (_, winningMatchTeamId) => {
      expect(featsOf([scored(PLAYER, 6)], { winningMatchTeamId })).toEqual([]);
    });

    it('is not met when a teammate earned SPP', () => {
      expect(featsOf([scored(PLAYER, 6), scored(TEAMMATE, 1)], won)).toEqual(
        [],
      );
    });

    it('is not met when an unknown player earned SPP', () => {
      expect(featsOf([scored(PLAYER, 6), scored(null, 1)], won)).toEqual([]);
    });

    it('is not met when a star teammate earned SPP', () => {
      expect(
        featsOf([scored(PLAYER, 6), scored(TEAMMATE, 1)], {
          ...won,
          players: [player(PLAYER), player(TEAMMATE, { isStarPlayer: true })],
        }),
      ).toEqual([]);
    });

    it('is met whatever the losing team earned', () => {
      expect(
        featsOf(
          [
            scored(PLAYER, 6),
            { ...scored(VICTIM, 9), actingMatchTeamId: AWAY },
          ],
          won,
        ),
      ).toEqual([{ kind: 'carried_the_win', spp: 6 }]);
    });

    it('is not met in a draw by SPP for an unknown team', () => {
      expect(
        featsOf([{ ...scored(PLAYER, 6), actingMatchTeamId: null }]),
      ).toEqual([]);
    });

    it('counts only what the player earned for the winner', () => {
      expect(
        featsOf(
          [
            scored(PLAYER, 5),
            { ...scored(PLAYER, 1), actingMatchTeamId: null },
            scored(TEAMMATE, 1),
          ],
          won,
        ),
      ).toEqual([]);
    });

    it('reports only what the player earned for the winner', () => {
      expect(
        featsOf(
          [
            scored(PLAYER, 6),
            { ...scored(PLAYER, 1), actingMatchTeamId: null },
          ],
          won,
        ),
      ).toEqual([{ kind: 'carried_the_win', spp: 6 }]);
    });

    it("ignores a teammate's MVP award", () => {
      expect(featsOf([scored(PLAYER, 6), mvp(TEAMMATE)], won)).toEqual([
        { kind: 'carried_the_win', spp: 6 },
      ]);
    });

    it('does not count an own MVP award', () => {
      expect(featsOf([scored(PLAYER, 5), mvp(PLAYER)], won)).toEqual([]);
    });
  });

  describe('big_haul', () => {
    it('is met by 12 SPP', () => {
      expect(featsOf([scored(PLAYER, 5), scored(PLAYER, 7)])).toEqual([
        { kind: 'big_haul', spp: 12 },
      ]);
    });

    it('needs 12 SPP', () => {
      expect(featsOf([scored(PLAYER, 11)])).toEqual([]);
    });

    it('does not count an MVP award', () => {
      expect(featsOf([scored(PLAYER, 11), mvp(PLAYER)])).toEqual([]);
    });

    it('counts SPP recorded without an action', () => {
      expect(featsOf([{ ...scored(PLAYER, 12), actionType: null }])).toEqual([
        { kind: 'big_haul', spp: 12 },
      ]);
    });
  });

  describe('touchdowns', () => {
    it('is met by 4', () => {
      expect(featsOf(times(4, did('touchdown')))).toEqual([
        { kind: 'touchdowns', count: 4 },
      ]);
    });

    it('needs 4', () => {
      expect(featsOf(times(3, did('touchdown')))).toEqual([]);
    });
  });

  describe('casualties', () => {
    const three = [did('casualty'), did('badly_hurt'), did('serious_injury')];

    it('is met by 4, whatever their severity', () => {
      expect(featsOf([...three, did('death')])).toEqual([
        { kind: 'casualties', count: 4 },
      ]);
    });

    it('does not count a foul that caused one', () => {
      expect(
        featsOf([
          ...three,
          {
            ...killed(PLAYER, VICTIM, 'foul'),
            consequenceType: 'badly_hurt',
          },
        ]),
      ).toEqual([]);
    });
  });

  describe('kills', () => {
    const TWO_KILLS = [{ kind: 'kills', count: 2 }];

    it('is met by 2 victims', () => {
      expect(
        featsOf([killed(PLAYER, VICTIM), killed(PLAYER, OTHER_VICTIM)]),
      ).toEqual(TWO_KILLS);
    });

    it('counts a kill by a foul', () => {
      expect(
        featsOf([killed(PLAYER, VICTIM), killed(PLAYER, OTHER_VICTIM, 'foul')]),
      ).toEqual(TWO_KILLS);
    });

    it('counts each unnamed victim as another one', () => {
      expect(featsOf([killed(PLAYER, null), killed(PLAYER, null)])).toEqual(
        TWO_KILLS,
      );
    });

    it('needs 2', () => {
      expect(featsOf([killed(PLAYER, VICTIM)])).toEqual([]);
    });

    it('counts a victim once', () => {
      expect(featsOf([killed(PLAYER, VICTIM), killed(PLAYER, VICTIM)])).toEqual(
        [],
      );
    });

    it.each<[string, Partial<MatchFeatEvent>]>([
      ['a prevented death', { consequenceType: 'casualty_avoided' }],
      ['a death with no recorded consequence', { consequenceType: null }],
      ['a teammate', { consequenceMatchTeamId: HOME }],
      ['a victim of an unknown team', { consequenceMatchTeamId: null }],
      ['a killer of an unknown team', { actingMatchTeamId: null }],
    ])('does not count %s', (_, overrides) => {
      expect(
        featsOf([
          killed(PLAYER, VICTIM),
          { ...killed(PLAYER, OTHER_VICTIM), ...overrides },
        ]),
      ).toEqual([]);
    });
  });

  describe('all_rounder', () => {
    const all: ActionType[] = ['touchdown', 'completion', 'casualty'];

    it('is met by a touchdown, a completion and a casualty', () => {
      expect(featsOf(all.map((type) => did(type)))).toEqual([
        { kind: 'all_rounder' },
      ]);
    });

    it.each(all)('is not met without a %s', (missing) => {
      expect(
        featsOf(
          all.filter((type) => type !== missing).map((type) => did(type)),
        ),
      ).toEqual([]);
    });
  });

  describe('interception_and_touchdown', () => {
    it('is met by both', () => {
      expect(featsOf([did('interception'), did('touchdown')])).toEqual([
        { kind: 'interception_and_touchdown' },
      ]);
    });

    it.each<{ types: ActionType[] }>([
      { types: ['interception'] },
      { types: ['deflection', 'touchdown'] },
    ])('is not met by $types', ({ types }) => {
      expect(featsOf(types.map((type) => did(type)))).toEqual([]);
    });
  });

  describe('died_a_hero', () => {
    const died = (id: number) =>
      event({
        actionType: 'death',
        actingPlayerId: VICTIM,
        actingMatchTeamId: AWAY,
        consequenceType: 'death',
        consequencePlayerId: id,
        consequenceMatchTeamId: HOME,
      });

    it('is met by dying with 5 SPP', () => {
      expect(featsOf([scored(PLAYER, 5), died(PLAYER)])).toEqual([
        { kind: 'died_a_hero', spp: 5 },
      ]);
    });

    it('needs 5 SPP', () => {
      expect(featsOf([scored(PLAYER, 4), died(PLAYER)])).toEqual([]);
    });

    it('does not count an MVP award', () => {
      expect(featsOf([scored(PLAYER, 4), mvp(PLAYER), died(PLAYER)])).toEqual(
        [],
      );
    });

    it('is not met when another player died', () => {
      expect(featsOf([scored(PLAYER, 5), died(TEAMMATE)])).toEqual([]);
    });

    it('is not met by a lesser injury', () => {
      expect(
        featsOf([
          scored(PLAYER, 5),
          { ...died(PLAYER), consequenceType: 'badly_hurt' },
        ]),
      ).toEqual([]);
    });
  });

  describe('veteran_slayer', () => {
    const killing = (...victims: MatchFeatPlayer[]) =>
      featsOf(
        victims.map(({ id }) => killed(PLAYER, id)),
        { players: [player(PLAYER), ...victims] },
      );

    it('is met by a victim with 31 career SPP', () => {
      expect(killing(player(VICTIM, { careerSppBefore: 31 }))).toEqual([
        { kind: 'veteran_slayer', victimName: 'Player 3', careerSpp: 31 },
      ]);
    });

    it.each([30, undefined])(
      'is not met by a victim with %s',
      (careerSppBefore) => {
        expect(killing(player(VICTIM, { careerSppBefore }))).toEqual([]);
      },
    );

    it('names every victim who meets it', () => {
      expect(
        killing(
          player(VICTIM, { careerSppBefore: 31 }),
          player(OTHER_VICTIM, { careerSppBefore: 60 }),
        ),
      ).toEqual([
        { kind: 'kills', count: 2 },
        { kind: 'veteran_slayer', victimName: 'Player 3', careerSpp: 31 },
        { kind: 'veteran_slayer', victimName: 'Player 4', careerSpp: 60 },
      ]);
    });
  });

  describe('star_slayer', () => {
    it('is met by a star victim, not by a star who lived', () => {
      expect(
        featsOf([killed(PLAYER, VICTIM)], {
          players: [
            player(PLAYER),
            player(VICTIM, { isStarPlayer: true }),
            player(OTHER_VICTIM, { isStarPlayer: true }),
          ],
        }),
      ).toEqual([{ kind: 'star_slayer', victimName: 'Player 3' }]);
    });

    it('is not met by an ordinary victim', () => {
      expect(featsOf([killed(PLAYER, VICTIM)])).toEqual([]);
    });
  });

  describe('a player who meets everything', () => {
    const events = [
      ...times(4, did('touchdown', 3)),
      ...times(4, did('casualty')),
      did('completion'),
      did('interception'),
      killed(PLAYER, VICTIM),
      killed(PLAYER, OTHER_VICTIM),
      event({ consequenceType: 'death', consequencePlayerId: PLAYER }),
    ];
    const victims = [
      player(VICTIM, { careerSppBefore: 31, isStarPlayer: true }),
      player(OTHER_VICTIM),
    ];

    it('gets the feats in the declared order', () => {
      expect(
        featsOf(events, {
          players: [player(PLAYER), ...victims],
          winningMatchTeamId: HOME,
        }),
      ).toEqual([
        { kind: 'carried_the_win', spp: 12 },
        { kind: 'big_haul', spp: 12 },
        { kind: 'touchdowns', count: 4 },
        { kind: 'casualties', count: 6 },
        { kind: 'kills', count: 2 },
        { kind: 'all_rounder' },
        { kind: 'interception_and_touchdown' },
        { kind: 'died_a_hero', spp: 12 },
        { kind: 'veteran_slayer', victimName: 'Player 3', careerSpp: 31 },
        { kind: 'star_slayer', victimName: 'Player 3' },
      ]);
    });

    it('is left out when a star player', () => {
      expect(
        service.evaluate({
          events,
          players: [player(PLAYER, { isStarPlayer: true }), ...victims],
          winningMatchTeamId: HOME,
        }),
      ).toEqual([]);
    });
  });

  it('returns only the players with a feat, in the order given', () => {
    const touchdowns = (actingPlayerId: number) =>
      times(4, { ...did('touchdown'), actingPlayerId });

    expect(
      service.evaluate({
        events: [...touchdowns(VICTIM), ...touchdowns(PLAYER)],
        players: [player(PLAYER), player(TEAMMATE), player(VICTIM)],
        winningMatchTeamId: null,
      }),
    ).toEqual([
      { playerId: PLAYER, feats: [{ kind: 'touchdowns', count: 4 }] },
      { playerId: VICTIM, feats: [{ kind: 'touchdowns', count: 4 }] },
    ]);
  });
});
