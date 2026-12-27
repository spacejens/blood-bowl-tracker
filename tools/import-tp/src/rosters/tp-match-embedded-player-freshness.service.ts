import type { TpMatchEmbeddedPlayer } from '@blood-bowl-tracker/api-contract';
import type { TpPlayerSppReading } from '@blood-bowl-tracker/import';
import { TpPlayerFreshnessService } from '@blood-bowl-tracker/import';
import { Injectable } from '@nestjs/common';

/**
 * What is kept of one player's match-embedded entries: the freshest entry
 * overall (player state, name, position) and, separately, the freshest entry
 * that carries an unspent figure, so the figure stays paired with its own
 * entry's career total.
 */
export interface FreshestMatchEntries {
  latest: TpMatchEmbeddedPlayer;
  withUnspent?: TpMatchEmbeddedPlayer;
}

@Injectable()
export class TpMatchEmbeddedPlayerFreshnessService {
  constructor(private readonly freshness: TpPlayerFreshnessService) {}

  /**
   * Folds one more match-embedded entry into the per-player map, by
   * `TpPlayerFreshnessService`'s rule.
   */
  accumulate(
    freshest: Map<number, FreshestMatchEntries>,
    candidate: TpMatchEmbeddedPlayer,
  ): void {
    const known = freshest.get(candidate.id);
    const withUnspent =
      candidate.starPlayerPoints === undefined
        ? known?.withUnspent
        : this.fresher(known?.withUnspent, candidate);
    freshest.set(candidate.id, {
      latest: this.fresher(known?.latest, candidate),
      ...(withUnspent === undefined ? {} : { withUnspent }),
    });
  }

  /**
   * The entries to hand on per player: the freshest unspent-carrying entry
   * first (when it is not also the freshest overall), then the freshest
   * entry, which wins for everything but the unspent figure.
   */
  entries(
    freshest: Map<number, FreshestMatchEntries>,
  ): TpMatchEmbeddedPlayer[] {
    return freshest
      .values()
      .flatMap(({ latest, withUnspent }) =>
        withUnspent === undefined || withUnspent === latest
          ? [latest]
          : [withUnspent, latest],
      )
      .toArray();
  }

  private fresher(
    known: TpMatchEmbeddedPlayer | undefined,
    candidate: TpMatchEmbeddedPlayer,
  ): TpMatchEmbeddedPlayer {
    return known === undefined ||
      this.freshness.isFresher(this.reading(candidate), this.reading(known))
      ? candidate
      : known;
  }

  private reading(entry: TpMatchEmbeddedPlayer): TpPlayerSppReading {
    return {
      sppTotal: entry.totalStarPlayerPoints,
      unspentSpp: entry.starPlayerPoints,
    };
  }
}
