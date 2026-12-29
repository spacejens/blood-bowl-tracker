import type { MatchEvent } from '@blood-bowl-tracker/db';
import type { ActionType } from '@blood-bowl-tracker/domain-enums';
import {
  CASUALTY_CAUSED_TYPES,
  COMPLETION_TYPES,
  DEATH_SUFFERED_TYPES,
  INTERCEPTION_TYPES,
  MVP_AWARD_TYPES,
  TOUCHDOWN_TYPES,
} from '@blood-bowl-tracker/game-data';
import { Injectable } from '@nestjs/common';

/** One event of the match, as far as the rules read it. */
export type MatchFeatEvent = Pick<
  MatchEvent,
  | 'actionType'
  | 'actingPlayerId'
  | 'actingMatchTeamId'
  | 'consequenceType'
  | 'consequencePlayerId'
  | 'consequenceMatchTeamId'
  | 'sppValue'
>;

export interface MatchFeatPlayer {
  id: number;
  name: string;
  isStarPlayer: boolean;
  /** Career SPP going into the match; undefined when their total is unknown. */
  careerSppBefore: number | undefined;
}

export interface MatchFeatFacts {
  events: MatchFeatEvent[];
  /** Every player the events name, acting or affected. */
  players: MatchFeatPlayer[];
  /** Null for a draw. */
  winningMatchTeamId: number | null;
}

/** One rare thing a player did in one match, with what a reason needs to say. */
export type MatchFeat =
  | { kind: 'carried_the_win'; spp: number }
  | { kind: 'big_haul'; spp: number }
  | { kind: 'touchdowns'; count: number }
  | { kind: 'casualties'; count: number }
  | { kind: 'kills'; count: number }
  | { kind: 'all_rounder' }
  | { kind: 'interception_and_touchdown' }
  | { kind: 'died_a_hero'; spp: number }
  | { kind: 'veteran_slayer'; victimName: string; careerSpp: number }
  | { kind: 'star_slayer'; victimName: string };

export interface PlayerMatchFeats {
  playerId: number;
  /** In the order of the kinds above; never empty. */
  feats: MatchFeat[];
}

const MIN_CARRY_SPP = 6;
const MIN_HAUL_SPP = 12;
const MIN_TOUCHDOWNS = 4;
const MIN_CASUALTIES = 4;
const MIN_KILLS = 2;
const MIN_HERO_SPP = 5;
const MIN_VETERAN_SPP = 31;

/**
 * Which players did something rare in one match. SPP always leaves out the
 * MVP award, which is given after the match. Pure, so specs may pass it real.
 */
@Injectable()
export class MatchFeatRulesService {
  evaluate(facts: MatchFeatFacts): PlayerMatchFeats[] {
    return facts.players
      .filter((player) => !player.isStarPlayer)
      .map(({ id }) => ({ playerId: id, feats: this.featsOf(id, facts) }))
      .filter(({ feats }) => feats.length > 0);
  }

  private featsOf(playerId: number, facts: MatchFeatFacts): MatchFeat[] {
    const own = facts.events.filter((e) => e.actingPlayerId === playerId);
    const spp = this.spp(own);
    const touchdowns = this.count(own, TOUCHDOWN_TYPES);
    const casualties = this.count(own, CASUALTY_CAUSED_TYPES);
    const kills = own.filter((event) => this.isKill(event));
    const victimIds = new Set(
      kills.flatMap(({ consequencePlayerId: id }) => (id === null ? [] : [id])),
    );
    // A victim the source did not name cannot be told from another, so each
    // such kill counts as its own.
    const killCount =
      victimIds.size +
      kills.filter((event) => event.consequencePlayerId === null).length;
    const victims = facts.players.filter(({ id }) => victimIds.has(id));
    const died = facts.events.some(
      (event) => event.consequencePlayerId === playerId && this.isDeath(event),
    );

    const feats: MatchFeat[] = [];
    const carriedSpp = this.carriedSpp(own, facts);
    if (carriedSpp !== undefined) {
      feats.push({ kind: 'carried_the_win', spp: carriedSpp });
    }
    if (spp >= MIN_HAUL_SPP) {
      feats.push({ kind: 'big_haul', spp });
    }
    if (touchdowns >= MIN_TOUCHDOWNS) {
      feats.push({ kind: 'touchdowns', count: touchdowns });
    }
    if (casualties >= MIN_CASUALTIES) {
      feats.push({ kind: 'casualties', count: casualties });
    }
    if (killCount >= MIN_KILLS) {
      feats.push({ kind: 'kills', count: killCount });
    }
    if (
      touchdowns > 0 &&
      casualties > 0 &&
      this.count(own, COMPLETION_TYPES) > 0
    ) {
      feats.push({ kind: 'all_rounder' });
    }
    if (touchdowns > 0 && this.count(own, INTERCEPTION_TYPES) > 0) {
      feats.push({ kind: 'interception_and_touchdown' });
    }
    if (died && spp >= MIN_HERO_SPP) {
      feats.push({ kind: 'died_a_hero', spp });
    }
    for (const { name, careerSppBefore } of victims) {
      if (careerSppBefore !== undefined && careerSppBefore >= MIN_VETERAN_SPP) {
        feats.push({
          kind: 'veteran_slayer',
          victimName: name,
          careerSpp: careerSppBefore,
        });
      }
    }
    for (const { name, isStarPlayer } of victims) {
      if (isStarPlayer) {
        feats.push({ kind: 'star_slayer', victimName: name });
      }
    }
    return feats;
  }

  /**
   * The winning team's SPP, when `own` earned all of it and enough. SPP of
   * that team with no known player is not theirs, so it rules this out.
   */
  private carriedSpp(
    own: MatchFeatEvent[],
    { events, winningMatchTeamId }: MatchFeatFacts,
  ): number | undefined {
    if (winningMatchTeamId === null) {
      return undefined;
    }
    const forWinner = (event: MatchFeatEvent) =>
      event.actingMatchTeamId === winningMatchTeamId;
    const earned = this.spp(own.filter(forWinner));
    return earned >= MIN_CARRY_SPP &&
      earned === this.spp(events.filter(forWinner))
      ? earned
      : undefined;
  }

  /** An opponent really died: a prevented death has another consequence. */
  private isKill(event: MatchFeatEvent): boolean {
    return (
      this.isDeath(event) &&
      event.consequenceMatchTeamId !== null &&
      event.actingMatchTeamId !== null &&
      event.consequenceMatchTeamId !== event.actingMatchTeamId
    );
  }

  private isDeath({ consequenceType }: MatchFeatEvent): boolean {
    return (
      consequenceType !== null && DEATH_SUFFERED_TYPES.includes(consequenceType)
    );
  }

  private spp(events: MatchFeatEvent[]): number {
    return events
      .filter(
        ({ actionType }) =>
          actionType === null || !MVP_AWARD_TYPES.includes(actionType),
      )
      .reduce((sum, { sppValue }) => sum + (sppValue ?? 0), 0);
  }

  private count(
    events: MatchFeatEvent[],
    types: readonly ActionType[],
  ): number {
    return events.filter(
      ({ actionType }) => actionType !== null && types.includes(actionType),
    ).length;
  }
}
