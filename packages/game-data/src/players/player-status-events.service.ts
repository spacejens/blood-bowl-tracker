import type { DbOrTx } from '@blood-bowl-tracker/db';
import type { PlayerStatus } from '@blood-bowl-tracker/domain-enums';
import { GameEventPublisherService } from '@blood-bowl-tracker/game-events';
import { Injectable } from '@nestjs/common';

export interface PlayerStatusChange {
  playerId: number;
  from: PlayerStatus | null;
  to: PlayerStatus | null;
}

/**
 * Publishes `player_status_changed` for a write that actually changed a
 * player's status. Clearing a status to unknown is not an event: there is
 * nothing a subscriber could learn from it. Every writer of
 * `players.status` goes through here, inside its own transaction.
 */
@Injectable()
export class PlayerStatusEventsService {
  constructor(private readonly publisher: GameEventPublisherService) {}

  async publishIfChanged(
    change: PlayerStatusChange,
    tx?: DbOrTx,
  ): Promise<void> {
    const { playerId, from, to } = change;
    if (to === null || to === from) {
      return;
    }
    await this.publisher.publish(
      { type: 'player_status_changed', payload: { playerId, from, to } },
      tx,
    );
  }
}
