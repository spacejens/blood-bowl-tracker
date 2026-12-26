import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  ACTION_CATEGORY,
  CONSEQUENCE_CATEGORY,
  MatchEventCorrelationService,
} from './match-event-correlation.service';
import { makeEvents } from './match-event-correlation.test-helpers';

describe('MatchEventCorrelationService candidate selection', () => {
  let service: MatchEventCorrelationService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [MatchEventCorrelationService],
    }).compile();
    service = moduleRef.get(MatchEventCorrelationService);
  });

  describe('combineOccurrences', () => {
    it('lists a team code once when two source pages share it', () => {
      const combined = service.combineOccurrences(
        makeEvents({ bblId: '89', homeTeamId: 'hme', awayTeamId: 'awy' }),
        makeEvents({ bblId: '90', homeTeamId: 'hme', awayTeamId: 'oth' }),
      );

      expect(combined.teamCodes).toEqual(['hme', 'awy', 'oth']);
    });
  });

  describe('correlateEvents', () => {
    it('does not merge a casualty with a consequence on the same team', () => {
      const combined = service.combineOccurrences(
        makeEvents({
          actions: [{ actionType: 'death', side: 'home', pid: 'a' }],
          consequences: [{ consequenceType: 'death', side: 'home', pid: 'v' }],
        }),
      );

      expect(service.correlateEvents(combined)).toEqual([
        {
          actionType: 'death',
          actingTeamCode: 'hme',
          actingSourceBblId: '89',
          actingPid: 'a',
        },
        {
          consequenceType: 'death',
          consequenceTeamCode: 'hme',
          consequenceSourceBblId: '89',
          consequencePid: 'v',
        },
      ]);
    });

    it('does not merge a consequence with an action of another team that is not a casualty', () => {
      const combined = service.combineOccurrences(
        makeEvents({
          actions: [{ actionType: 'touchdown', side: 'home', pid: 'a' }],
          consequences: [{ consequenceType: 'death', side: 'away', pid: 'v' }],
        }),
      );

      const events = service.correlateEvents(combined);

      expect(events).toHaveLength(2);
      expect(events[0]).toMatchObject({ actionType: 'touchdown' });
      expect(defined(events[0]).consequenceType).toBeUndefined();
      expect(events[1]).toMatchObject({ consequenceType: 'death' });
      expect(defined(events[1]).actionType).toBeUndefined();
    });

    it('does not merge a death action with a consequence of another severity', () => {
      const combined = service.combineOccurrences(
        makeEvents({
          actions: [{ actionType: 'death', side: 'home', pid: 'a' }],
          consequences: [
            { consequenceType: 'badly_hurt', side: 'away', pid: 'v' },
          ],
        }),
      );

      const events = service.correlateEvents(combined);

      expect(events).toHaveLength(2);
      expect(events[0]).toMatchObject({ actionType: 'death' });
      expect(defined(events[0]).consequenceType).toBeUndefined();
      expect(events[1]).toMatchObject({ consequenceType: 'badly_hurt' });
      expect(defined(events[1]).actionType).toBeUndefined();
    });

    it('drops a whole pairing when only some of its consequences are also claimed by another team', () => {
      // hme has two identical death actions and two candidate consequences
      // (v2 on awy, v1 on h2). awy has one death action whose only candidate
      // is v1, which hme also claims.
      const combined = service.combineOccurrences(
        makeEvents({
          bblId: '89',
          actions: [
            { actionType: 'death', side: 'home', pid: 'k' },
            { actionType: 'death', side: 'home', pid: 'k' },
            { actionType: 'death', side: 'away', pid: 'z' },
          ],
          consequences: [{ consequenceType: 'death', side: 'away', pid: 'v2' }],
        }),
        makeEvents({
          bblId: '90',
          homeTeamId: 'h2',
          awayTeamId: 'a2',
          consequences: [{ consequenceType: 'death', side: 'home', pid: 'v1' }],
        }),
      );

      const events = service.correlateEvents(combined);

      expect(events).toHaveLength(5);
      expect(
        events.filter(
          (e) => e.actionType !== undefined && e.consequenceType !== undefined,
        ),
      ).toEqual([]);
    });
  });
});

describe('ACTION_CATEGORY', () => {
  it('maps every action type to its external-id slug', () => {
    expect(ACTION_CATEGORY).toEqual({
      touchdown: 'td',
      completion: 'completion',
      interception: 'interception',
      deflection: 'deflection',
      foul: 'foul',
      mvp_award: 'mvp',
      casualty: 'cas',
      badly_hurt: 'badly-hurt',
      serious_injury: 'serious',
      death: 'death',
      inducements: 'inducements',
      winnings: 'winnings',
      fan_factor: 'fan-factor',
      journeymen_signings: 'journeyman',
      prayers_to_nuffle: 'prayers',
      secret_objective: 'secret-objective',
      successful_landing: 'landing',
      throw_team_mate: 'throw-team-mate',
      catch: 'catch',
    });
  });
});

describe('CONSEQUENCE_CATEGORY', () => {
  it('maps every consequence type to its external-id slug', () => {
    expect(CONSEQUENCE_CATEGORY).toEqual({
      casualty: 'cas',
      badly_hurt: 'badly-hurt',
      serious_injury: 'serious',
      miss_next_game: 'miss-next-game',
      niggling_injury: 'niggling',
      stat_reduction_ma: 'stat-ma',
      stat_reduction_st: 'stat-st',
      stat_reduction_ag: 'stat-ag',
      stat_reduction_av: 'stat-av',
      stat_reduction_pa: 'stat-pa',
      death: 'death',
      sent_off: 'sent-off',
      expensive_mistake: 'expensive-mistake',
      concession: 'concession',
      dedicated_fans: 'dedicated-fans',
      casualty_avoided: 'cas-avoided',
    });
  });
});
