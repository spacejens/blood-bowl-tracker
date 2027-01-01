import { Injectable } from '@nestjs/common';

import type { TpFeedHistoryFiring } from '../read-tp-feed-history/tp-feed-history-index.service';
import { FeedRosterLinkService } from './feed-roster-link.service';
import type {
  CandidateRow,
  DeathTimeRow,
  LastNamedTimeRow,
  TeamPlayerRow,
  TeamRosterRow,
} from './fill-plan.types';

export interface DepartureInput {
  candidates: readonly CandidateRow[];
  deathTimes: readonly DeathTimeRow[];
  lastNamedTimes: readonly LastNamedTimeRow[];
  /** The feed's "Fired" posts; empty without feed evidence. */
  fired: readonly TpFeedHistoryFiring[];
  /** The `tourplay.net` roster ids of the candidates' teams. */
  rosters: readonly TeamRosterRow[];
  /** Every non-star TP player of the candidates' teams, complete or not. */
  players: readonly TeamPlayerRow[];
}

/**
 * When each candidate left his team for good, where that is certain:
 *
 * - by dying, when his stored status is dead or unknown (any other status
 *   contradicts the death);
 * - by being fired, when his stored status is retired. A "Fired" post is his
 *   when its roster link names his team and he is the only stored TP player
 *   of that team with its name and position. The latest of his posts counts,
 *   and only when it was posted after every match that names him.
 *
 * An unreadable time of one of his posts leaves the latest one unknown, so
 * it gives him no time. Pure decision logic, with no I/O.
 */
@Injectable()
export class PlayerDepartureService {
  constructor(private readonly rosterLinks: FeedRosterLinkService) {}

  /** The departure times by player id; a player with none is left out. */
  find(input: DepartureInput): Map<number, Date> {
    const died = new Map(
      input.deathTimes.map((row) => [row.playerId, row.diedAt]),
    );
    const fired = this.firedTimes(input);
    const departures = new Map<number, Date>();
    for (const { playerId, status } of input.candidates) {
      let leftAt: Date | undefined;
      if (status === null || status === 'dead') {
        leftAt = died.get(playerId);
      } else if (status === 'retired') {
        leftAt = fired.get(playerId);
      }
      if (leftAt !== undefined) {
        departures.set(playerId, leftAt);
      }
    }
    return departures;
  }

  private firedTimes(input: DepartureInput): Map<number, Date> {
    const postedAt = new Map<number, number[]>();
    for (const firing of input.fired) {
      const playerId = this.onlyMatch(firing, input);
      if (playerId !== undefined) {
        postedAt.set(playerId, [
          ...(postedAt.get(playerId) ?? []),
          firing.timestamp.getTime(),
        ]);
      }
    }
    const times = new Map<number, Date>();
    for (const { playerId, lastNamedAt } of input.lastNamedTimes) {
      const posts = postedAt.get(playerId) ?? [];
      // Without posts this is -Infinity, and with an unreadable one NaN:
      // neither is later than his last match.
      const latest = Math.max(...posts);
      if (latest > lastNamedAt.getTime()) {
        times.set(playerId, new Date(latest));
      }
    }
    return times;
  }

  /** The one stored player the post can name; undefined for none or several. */
  private onlyMatch(
    firing: TpFeedHistoryFiring,
    input: DepartureInput,
  ): number | undefined {
    const rosterId = this.rosterLinks.rosterId(firing.rosterLink);
    if (rosterId === undefined) {
      return undefined;
    }
    const teamIds = new Set(
      input.rosters
        .filter((row) => row.rosterId === rosterId)
        .map((row) => row.teamId),
    );
    const named = input.players.filter(
      (row) =>
        teamIds.has(row.teamId) &&
        row.playerName === firing.playerName &&
        row.positionName === firing.position,
    );
    return named.length === 1 ? named.at(0)?.playerId : undefined;
  }
}
