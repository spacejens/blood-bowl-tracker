import type { DbOrTx, MatchEvent } from '@blood-bowl-tracker/db';
import { GameEventPublisherService } from '@blood-bowl-tracker/game-events';
import { Injectable } from '@nestjs/common';

export interface RecordedDeath {
  /** The match event as written. */
  row: MatchEvent;
  /** The match event before this write; undefined when it was created. */
  previous: MatchEvent | undefined;
  /** The acting match team's team era, when the event names one. */
  killerTeamEraId: number | undefined;
}

/**
 * Publishes `player_killed` for a match event write that records a death the
 * database did not already hold, inside the writer's own transaction.
 */
@Injectable()
export class PlayerKilledEventsService {
  constructor(private readonly publisher: GameEventPublisherService) {}

  async publishIfNewDeath(death: RecordedDeath, tx?: DbOrTx): Promise<void> {
    const { row, previous, killerTeamEraId } = death;
    if (row.consequenceType !== 'death' || row.consequencePlayerId === null) {
      return;
    }
    if (previous !== undefined && !this.deathChanged(row, previous)) {
      return;
    }
    await this.publisher.publish(
      {
        type: 'player_killed',
        payload: {
          playerId: row.consequencePlayerId,
          matchId: row.matchId,
          ...(row.actingPlayerId === null
            ? {}
            : { killerPlayerId: row.actingPlayerId }),
          ...(killerTeamEraId === undefined ? {} : { killerTeamEraId }),
        },
      },
      tx,
    );
  }

  /** Re-importing an unchanged death is not a new fact. */
  private deathChanged(row: MatchEvent, previous: MatchEvent): boolean {
    return (
      previous.consequenceType !== row.consequenceType ||
      previous.consequencePlayerId !== row.consequencePlayerId ||
      previous.actingPlayerId !== row.actingPlayerId ||
      previous.actingMatchTeamId !== row.actingMatchTeamId
    );
  }
}
