import type { ImportError } from '@blood-bowl-tracker/api-contract';
import type {
  ActionType,
  ConsequenceType,
} from '@blood-bowl-tracker/domain-enums';
import type { TpInjuryType, TpMatchEvent } from '@blood-bowl-tracker/parse-tp';
import { defined } from '@blood-bowl-tracker/test-support';
import { beforeEach, describe, expect, it } from 'vitest';

import type { TpMatchEventKindBuildersService } from './tp-match-event-kind-builders.service';
import {
  ACTOR_LINE_UP_ID,
  ACTOR_PLAYER_ID,
  AWAY_ROSTER_ID,
  AWAY_TEAM_ERA_ID,
  buildOptions,
  HOME_ROSTER_ID,
  HOME_TEAM_ERA_ID,
  makeKindBuilders,
  MATCH_DB_ID,
  TP_SYSTEM_ID,
  UNKNOWN_LINE_UP_ID,
  UNKNOWN_ROSTER_ID,
  VICTIM_LINE_UP_ID,
  VICTIM_PLAYER_ID,
} from './tp-match-event-kind-builders.test-helpers';

type CasualtyEvent = Extract<TpMatchEvent, { type: 'casualty_caused' }>;
type InjuryEvent = Extract<TpMatchEvent, { type: 'injury' }>;

function touchdown(options: {
  tpEventId: number;
  lineUpId: number;
  rosterId: string;
  starPoints?: number;
}): Extract<TpMatchEvent, { type: 'touchdown' }> {
  return { type: 'touchdown', instant: 'x', ...options };
}

function sentOff(options: {
  tpEventId: number;
  lineUpId: number;
  rosterId: string;
  starPoints?: number;
}): Extract<TpMatchEvent, { type: 'sent_off' }> {
  return { type: 'sent_off', instant: 'x', ...options };
}

function casualtyCaused(options: {
  tpEventId: number;
  lineUpId: number;
  rosterId: string;
  starPoints?: number;
}): CasualtyEvent {
  return { type: 'casualty_caused', instant: 'x', turnNumber: 5, ...options };
}

function foulEvent(options: {
  tpEventId: number;
  lineUpId: number;
  rosterId: string;
  starPoints?: number;
}): Extract<TpMatchEvent, { type: 'foul' }> {
  return { type: 'foul', instant: 'x', turnNumber: 5, ...options };
}

function injury(options: {
  tpEventId: number;
  lineUpId: number;
  rosterId: string;
  turnRosterId?: string;
  injuryType: TpInjuryType;
  starPoints?: number;
}): InjuryEvent {
  return { type: 'injury', instant: 'x', turnNumber: 5, ...options };
}

/**
 * Gameplay event construction: the simple single-actor actions, sent_off,
 * standalone casualty_caused, and injury (including its three
 * action-credit branches and the two injury-type mapping tables).
 * Administrative events are covered in
 * `tp-match-event-kind-builders-admin.spec.ts`.
 */
describe('TpMatchEventKindBuildersService gameplay events', () => {
  let service: TpMatchEventKindBuildersService;

  beforeEach(async () => {
    service = await makeKindBuilders();
  });

  describe('buildSimpleActionEvent', () => {
    it('emits one action event with the resolved acting team-era, player and external id', () => {
      const events = service.buildSimpleActionEvent(
        buildOptions({
          event: touchdown({
            tpEventId: 1,
            lineUpId: ACTOR_LINE_UP_ID,
            rosterId: HOME_ROSTER_ID,
          }),
        }),
        'touchdown',
      );

      expect(events).toEqual([
        {
          matchId: MATCH_DB_ID,
          actionType: 'touchdown',
          actingTeamEraId: HOME_TEAM_ERA_ID,
          actingPlayerId: ACTOR_PLAYER_ID,
          externalIds: [{ externalSystemId: TP_SYSTEM_ID, externalId: 'tp-1' }],
        },
      ]);
    });

    it('uses the actionType it is given, not the event type', () => {
      const events = service.buildSimpleActionEvent(
        buildOptions({
          event: touchdown({
            tpEventId: 2,
            lineUpId: ACTOR_LINE_UP_ID,
            rosterId: HOME_ROSTER_ID,
          }),
        }),
        'mvp_award',
      );

      expect(events[0]?.actionType).toBe('mvp_award');
    });

    it('omits actingTeamEraId for a rosterId with no team era in this era', () => {
      const events = service.buildSimpleActionEvent(
        buildOptions({
          event: touchdown({
            tpEventId: 3,
            lineUpId: ACTOR_LINE_UP_ID,
            rosterId: UNKNOWN_ROSTER_ID,
          }),
        }),
        'touchdown',
      );
      const data = defined(events[0]);

      expect(data.actingTeamEraId).toBeUndefined();
      expect(data.actingPlayerId).toBe(ACTOR_PLAYER_ID);
    });

    it('omits actingPlayerId and records a warning for a lineUpId with no imported id', () => {
      const errors: ImportError[] = [];
      const events = service.buildSimpleActionEvent(
        buildOptions({
          event: touchdown({
            tpEventId: 4,
            lineUpId: UNKNOWN_LINE_UP_ID,
            rosterId: HOME_ROSTER_ID,
          }),
          errors,
        }),
        'touchdown',
      );
      const data = defined(events[0]);

      expect(data.actingPlayerId).toBeUndefined();
      expect(data.actingTeamEraId).toBe(HOME_TEAM_ERA_ID);
      expect(errors).toHaveLength(1);
      expect(errors[0]?.kind).toBe('warning');
      expect(errors[0]?.message).toContain('no imported id');
      expect(errors[0]?.item).toEqual({
        match: MATCH_DB_ID,
        lineUpId: UNKNOWN_LINE_UP_ID,
      });
    });

    it("carries TP's reported starPoints onto the event as sppValue", () => {
      const events = service.buildSimpleActionEvent(
        buildOptions({
          event: touchdown({
            tpEventId: 5,
            lineUpId: ACTOR_LINE_UP_ID,
            rosterId: HOME_ROSTER_ID,
            starPoints: 3,
          }),
        }),
        'touchdown',
      );

      expect(events[0]).toMatchObject({ sppValue: 3 });
    });

    it('carries a reported starPoints of 0 through as sppValue 0', () => {
      const events = service.buildSimpleActionEvent(
        buildOptions({
          event: touchdown({
            tpEventId: 6,
            lineUpId: ACTOR_LINE_UP_ID,
            rosterId: HOME_ROSTER_ID,
            starPoints: 0,
          }),
        }),
        'touchdown',
      );

      expect(events[0]).toMatchObject({ sppValue: 0 });
    });

    it('omits sppValue entirely when TP reported no starPoints', () => {
      const events = service.buildSimpleActionEvent(
        buildOptions({
          event: touchdown({
            tpEventId: 7,
            lineUpId: ACTOR_LINE_UP_ID,
            rosterId: HOME_ROSTER_ID,
          }),
        }),
        'touchdown',
      );

      expect(events[0]).not.toHaveProperty('sppValue');
    });

    it('never asks the server to compute an spp value for a TP event', () => {
      const events = service.buildSimpleActionEvent(
        buildOptions({
          event: touchdown({
            tpEventId: 8,
            lineUpId: ACTOR_LINE_UP_ID,
            rosterId: HOME_ROSTER_ID,
            starPoints: 3,
          }),
        }),
        'touchdown',
      );

      expect(events[0]).not.toHaveProperty('computeSppValue');
    });

    it.each(['throw_team_mate', 'catch'] as const)(
      'builds a %s event carrying TP’s own reported starPoints as sppValue',
      (type) => {
        const [event] = service.buildSimpleActionEvent(
          buildOptions({
            event: {
              type,
              tpEventId: 9,
              instant: 'x',
              lineUpId: ACTOR_LINE_UP_ID,
              rosterId: HOME_ROSTER_ID,
              starPoints: 1,
            },
          }),
          type,
        );

        expect(event).toMatchObject({ actionType: type, sppValue: 1 });
      },
    );
  });

  describe('buildSentOffEvent', () => {
    it('emits a consequence-side event with the resolved team-era and player, and no action side', () => {
      const events = service.buildSentOffEvent(
        buildOptions({
          event: sentOff({
            tpEventId: 10,
            lineUpId: ACTOR_LINE_UP_ID,
            rosterId: HOME_ROSTER_ID,
          }),
        }),
      );

      expect(events).toEqual([
        {
          matchId: MATCH_DB_ID,
          consequenceType: 'sent_off',
          consequenceTeamEraId: HOME_TEAM_ERA_ID,
          consequencePlayerId: ACTOR_PLAYER_ID,
          externalIds: [
            { externalSystemId: TP_SYSTEM_ID, externalId: 'tp-10' },
          ],
        },
      ]);
      expect(defined(events[0]).actionType).toBeUndefined();
    });

    it('never writes sppValue, even when TP reports starPoints on the event', () => {
      const events = service.buildSentOffEvent(
        buildOptions({
          event: sentOff({
            tpEventId: 12,
            lineUpId: ACTOR_LINE_UP_ID,
            rosterId: HOME_ROSTER_ID,
            starPoints: 0,
          }),
        }),
      );
      const data = defined(events[0]);

      // A sent_off event has no acting player -- only a consequencePlayerId
      // -- so it cannot own an SPP award attributed to an actor.
      expect(data.sppValue).toBeUndefined();
    });

    it('omits the unresolved team-era and player, recording a warning for the player', () => {
      const errors: ImportError[] = [];
      const events = service.buildSentOffEvent(
        buildOptions({
          event: sentOff({
            tpEventId: 11,
            lineUpId: UNKNOWN_LINE_UP_ID,
            rosterId: UNKNOWN_ROSTER_ID,
          }),
          errors,
        }),
      );
      const data = defined(events[0]);

      expect(data.consequenceTeamEraId).toBeUndefined();
      expect(data.consequencePlayerId).toBeUndefined();
      expect(errors).toHaveLength(1);
    });
  });

  describe('buildCasualtyCausedEvent', () => {
    it('emits a standalone casualty action crediting the acting player and their team-era', () => {
      const events = service.buildCasualtyCausedEvent(
        buildOptions({
          event: casualtyCaused({
            tpEventId: 20,
            lineUpId: ACTOR_LINE_UP_ID,
            rosterId: HOME_ROSTER_ID,
          }),
        }),
      );

      expect(events).toEqual([
        {
          matchId: MATCH_DB_ID,
          actionType: 'casualty',
          actingTeamEraId: HOME_TEAM_ERA_ID,
          actingPlayerId: ACTOR_PLAYER_ID,
          externalIds: [
            { externalSystemId: TP_SYSTEM_ID, externalId: 'tp-20' },
          ],
        },
      ]);
    });

    it('omits the unresolved team-era and player, recording a warning for the player', () => {
      const errors: ImportError[] = [];
      const events = service.buildCasualtyCausedEvent(
        buildOptions({
          event: casualtyCaused({
            tpEventId: 21,
            lineUpId: UNKNOWN_LINE_UP_ID,
            rosterId: UNKNOWN_ROSTER_ID,
          }),
          errors,
        }),
      );
      const data = defined(events[0]);

      expect(data.actingTeamEraId).toBeUndefined();
      expect(data.actingPlayerId).toBeUndefined();
      expect(errors).toHaveLength(1);
    });
  });

  describe('buildInjuryEvent', () => {
    it('credits the paired casualty attacker and buckets the severity on the action side', () => {
      const paired = casualtyCaused({
        tpEventId: 30,
        lineUpId: ACTOR_LINE_UP_ID,
        rosterId: HOME_ROSTER_ID,
      });
      const events = service.buildInjuryEvent(
        buildOptions({
          event: injury({
            tpEventId: 31,
            lineUpId: VICTIM_LINE_UP_ID,
            rosterId: AWAY_ROSTER_ID,
            turnRosterId: HOME_ROSTER_ID,
            injuryType: 'NigglingInjury',
          }),
          casualtyPairing: {
            casualtyByInjuryEventId: new Map([[31, paired]]),
            pairedCasualtyEventIds: new Set([30]),
          },
        }),
      );

      expect(events).toEqual([
        {
          matchId: MATCH_DB_ID,
          consequenceType: 'niggling_injury',
          consequenceTeamEraId: AWAY_TEAM_ERA_ID,
          consequencePlayerId: VICTIM_PLAYER_ID,
          actionType: 'serious_injury',
          actingTeamEraId: HOME_TEAM_ERA_ID,
          actingPlayerId: ACTOR_PLAYER_ID,
          externalIds: [
            { externalSystemId: TP_SYSTEM_ID, externalId: 'tp-30' },
            { externalSystemId: TP_SYSTEM_ID, externalId: 'tp-31' },
          ],
        },
      ]);
    });

    it('falls back to team-only credit when unpaired but the turn roster differs from the victim', () => {
      const events = service.buildInjuryEvent(
        buildOptions({
          event: injury({
            tpEventId: 32,
            lineUpId: VICTIM_LINE_UP_ID,
            rosterId: AWAY_ROSTER_ID,
            turnRosterId: HOME_ROSTER_ID,
            injuryType: 'Dead',
          }),
        }),
      );
      const data = defined(events[0]);

      expect(data.consequenceType).toBe('death');
      expect(data.consequenceTeamEraId).toBe(AWAY_TEAM_ERA_ID);
      expect(data.consequencePlayerId).toBe(VICTIM_PLAYER_ID);
      expect(data.actionType).toBe('death');
      expect(data.actingTeamEraId).toBe(HOME_TEAM_ERA_ID);
      expect(data.actingPlayerId).toBeUndefined();
      // Team-only credit names no specific action event, so there is no
      // second id to attach — unlike a paired casualty/foul.
      expect(data.externalIds).toEqual([
        { externalSystemId: TP_SYSTEM_ID, externalId: 'tp-32' },
      ]);
    });

    it('emits a consequence-only event when unpaired and the turn roster is the victim itself', () => {
      const events = service.buildInjuryEvent(
        buildOptions({
          event: injury({
            tpEventId: 33,
            lineUpId: VICTIM_LINE_UP_ID,
            rosterId: AWAY_ROSTER_ID,
            turnRosterId: AWAY_ROSTER_ID,
            injuryType: 'PA',
          }),
        }),
      );
      const data = defined(events[0]);

      expect(data.consequenceType).toBe('stat_reduction_pa');
      expect(data.actionType).toBeUndefined();
      expect(data.actingTeamEraId).toBeUndefined();
      expect(data.actingPlayerId).toBeUndefined();
    });

    it('emits a consequence-only event when unpaired and there is no turn roster at all', () => {
      const events = service.buildInjuryEvent(
        buildOptions({
          event: injury({
            tpEventId: 34,
            lineUpId: VICTIM_LINE_UP_ID,
            rosterId: AWAY_ROSTER_ID,
            injuryType: 'None',
          }),
        }),
      );
      const data = defined(events[0]);

      expect(data.consequenceType).toBe('badly_hurt');
      expect(data.actionType).toBeUndefined();
    });

    it('records a warning when the paired attacker lineUpId has no imported id', () => {
      const paired = casualtyCaused({
        tpEventId: 35,
        lineUpId: UNKNOWN_LINE_UP_ID,
        rosterId: HOME_ROSTER_ID,
      });
      const errors: ImportError[] = [];
      const events = service.buildInjuryEvent(
        buildOptions({
          event: injury({
            tpEventId: 36,
            lineUpId: VICTIM_LINE_UP_ID,
            rosterId: AWAY_ROSTER_ID,
            turnRosterId: HOME_ROSTER_ID,
            injuryType: 'MissNextGame',
          }),
          casualtyPairing: {
            casualtyByInjuryEventId: new Map([[36, paired]]),
            pairedCasualtyEventIds: new Set([35]),
          },
          errors,
        }),
      );
      const data = defined(events[0]);

      expect(data.actingTeamEraId).toBe(HOME_TEAM_ERA_ID);
      expect(data.actingPlayerId).toBeUndefined();
      expect(errors).toHaveLength(1);
      expect(errors[0]?.kind).toBe('warning');
    });

    it.each<[TpInjuryType, ConsequenceType, ActionType]>([
      ['None', 'badly_hurt', 'badly_hurt'],
      ['MissNextGame', 'miss_next_game', 'serious_injury'],
      ['NigglingInjury', 'niggling_injury', 'serious_injury'],
      ['Dead', 'death', 'death'],
      ['AV', 'stat_reduction_av', 'serious_injury'],
      ['ST', 'stat_reduction_st', 'serious_injury'],
      ['MA', 'stat_reduction_ma', 'serious_injury'],
      ['PA', 'stat_reduction_pa', 'serious_injury'],
      ['AG', 'stat_reduction_ag', 'serious_injury'],
    ])(
      'maps injuryType %s to consequence %s and action severity %s',
      (injuryType, consequenceType, actionType) => {
        const paired = casualtyCaused({
          tpEventId: 40,
          lineUpId: ACTOR_LINE_UP_ID,
          rosterId: HOME_ROSTER_ID,
        });
        const events = service.buildInjuryEvent(
          buildOptions({
            event: injury({
              tpEventId: 41,
              lineUpId: VICTIM_LINE_UP_ID,
              rosterId: AWAY_ROSTER_ID,
              turnRosterId: HOME_ROSTER_ID,
              injuryType,
            }),
            casualtyPairing: {
              casualtyByInjuryEventId: new Map([[41, paired]]),
              pairedCasualtyEventIds: new Set([40]),
            },
          }),
        );
        const data = defined(events[0]);

        expect(data.consequenceType).toBe(consequenceType);
        expect(data.actionType).toBe(actionType);
      },
    );

    it('emits ONE merged row with actionType foul when the injury is paired to a foul', () => {
      const paired = foulEvent({
        tpEventId: 50,
        lineUpId: ACTOR_LINE_UP_ID,
        rosterId: HOME_ROSTER_ID,
      });
      const events = service.buildInjuryEvent(
        buildOptions({
          event: injury({
            tpEventId: 51,
            lineUpId: VICTIM_LINE_UP_ID,
            rosterId: AWAY_ROSTER_ID,
            turnRosterId: HOME_ROSTER_ID,
            injuryType: 'Dead',
          }),
          foulPairing: {
            foulByInjuryEventId: new Map([[51, paired]]),
            pairedFoulEventIds: new Set([50]),
          },
        }),
      );

      expect(events).toEqual([
        {
          matchId: MATCH_DB_ID,
          consequenceType: 'death',
          consequenceTeamEraId: AWAY_TEAM_ERA_ID,
          consequencePlayerId: VICTIM_PLAYER_ID,
          actionType: 'foul',
          actingTeamEraId: HOME_TEAM_ERA_ID,
          actingPlayerId: ACTOR_PLAYER_ID,
          externalIds: [
            { externalSystemId: TP_SYSTEM_ID, externalId: 'tp-50' },
            { externalSystemId: TP_SYSTEM_ID, externalId: 'tp-51' },
          ],
        },
      ]);
    });

    it('uses the foul action type instead of the severity bucket for every injury type', () => {
      const paired = foulEvent({
        tpEventId: 52,
        lineUpId: ACTOR_LINE_UP_ID,
        rosterId: HOME_ROSTER_ID,
      });
      const events = service.buildInjuryEvent(
        buildOptions({
          event: injury({
            tpEventId: 53,
            lineUpId: VICTIM_LINE_UP_ID,
            rosterId: AWAY_ROSTER_ID,
            turnRosterId: HOME_ROSTER_ID,
            injuryType: 'None',
          }),
          foulPairing: {
            foulByInjuryEventId: new Map([[53, paired]]),
            pairedFoulEventIds: new Set([52]),
          },
        }),
      );
      const data = defined(events[0]);

      expect(data.consequenceType).toBe('badly_hurt');
      expect(data.actionType).toBe('foul');
    });

    it('records a warning when the paired fouler lineUpId has no imported id', () => {
      const paired = foulEvent({
        tpEventId: 54,
        lineUpId: UNKNOWN_LINE_UP_ID,
        rosterId: HOME_ROSTER_ID,
      });
      const errors: ImportError[] = [];
      const events = service.buildInjuryEvent(
        buildOptions({
          event: injury({
            tpEventId: 55,
            lineUpId: VICTIM_LINE_UP_ID,
            rosterId: AWAY_ROSTER_ID,
            turnRosterId: HOME_ROSTER_ID,
            injuryType: 'MissNextGame',
          }),
          foulPairing: {
            foulByInjuryEventId: new Map([[55, paired]]),
            pairedFoulEventIds: new Set([54]),
          },
          errors,
        }),
      );
      const data = defined(events[0]);

      expect(data.actionType).toBe('foul');
      expect(data.actingTeamEraId).toBe(HOME_TEAM_ERA_ID);
      expect(data.actingPlayerId).toBeUndefined();
      expect(errors).toHaveLength(1);
    });

    it('prefers the paired casualty over a paired foul when both are somehow present', () => {
      // Cannot happen by construction (correlateFouls only considers injuries
      // correlateCasualties left unattributed), but the precedence is pinned
      // so a future change to either pass cannot silently reclassify a
      // block-caused casualty as a foul.
      const pairedCasualty = casualtyCaused({
        tpEventId: 56,
        lineUpId: ACTOR_LINE_UP_ID,
        rosterId: HOME_ROSTER_ID,
      });
      const pairedFoul = foulEvent({
        tpEventId: 57,
        lineUpId: ACTOR_LINE_UP_ID,
        rosterId: AWAY_ROSTER_ID,
      });
      const events = service.buildInjuryEvent(
        buildOptions({
          event: injury({
            tpEventId: 58,
            lineUpId: VICTIM_LINE_UP_ID,
            rosterId: AWAY_ROSTER_ID,
            turnRosterId: HOME_ROSTER_ID,
            injuryType: 'NigglingInjury',
          }),
          casualtyPairing: {
            casualtyByInjuryEventId: new Map([[58, pairedCasualty]]),
            pairedCasualtyEventIds: new Set([56]),
          },
          foulPairing: {
            foulByInjuryEventId: new Map([[58, pairedFoul]]),
            pairedFoulEventIds: new Set([57]),
          },
        }),
      );
      const data = defined(events[0]);

      expect(data.actionType).toBe('serious_injury');
      expect(data.actingTeamEraId).toBe(HOME_TEAM_ERA_ID);
    });

    it("carries the paired casualty-causer's starPoints onto the merged injury row", () => {
      // The paired casualty_caused event is not emitted on its own — its SPP
      // belongs to the causer on the merged row, or the causer's total
      // silently loses it.
      const paired = casualtyCaused({
        tpEventId: 60,
        lineUpId: ACTOR_LINE_UP_ID,
        rosterId: HOME_ROSTER_ID,
        starPoints: 2,
      });
      const events = service.buildInjuryEvent(
        buildOptions({
          event: injury({
            tpEventId: 61,
            lineUpId: VICTIM_LINE_UP_ID,
            rosterId: AWAY_ROSTER_ID,
            turnRosterId: HOME_ROSTER_ID,
            injuryType: 'NigglingInjury',
          }),
          casualtyPairing: {
            casualtyByInjuryEventId: new Map([[61, paired]]),
            pairedCasualtyEventIds: new Set([60]),
          },
        }),
      );

      expect(events[0]).toMatchObject({ sppValue: 2 });
    });

    it('leaves sppValue unset on an unpaired injury with no acting player', () => {
      const events = service.buildInjuryEvent(
        buildOptions({
          event: injury({
            tpEventId: 62,
            lineUpId: VICTIM_LINE_UP_ID,
            rosterId: AWAY_ROSTER_ID,
            injuryType: 'None',
          }),
        }),
      );

      expect(events[0]).not.toHaveProperty('sppValue');
    });
  });
});
