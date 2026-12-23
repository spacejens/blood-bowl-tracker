import type {
  KnownUnspentSpp,
  UnknownUnspentSpp,
} from '@blood-bowl-tracker/game-data';

/** What the stored `players.unspent_spp` did to the modelled range. */
export type StoredUnspentVerdict = 'settled' | 'outside_range' | 'none_stored';

/** A player's modelled unspent SPP, settled against the stored figure. */
export interface SettledUnspentSpp extends KnownUnspentSpp {
  /**
   * `settled` when the stored figure lies inside the modelled range and the
   * range was narrowed to it, `outside_range` when it lies outside and the
   * range was kept, `none_stored` when nothing is stored.
   */
  storedVerdict: StoredUnspentVerdict;
  /** The stored figure the verdict was reached against; null when none is stored. */
  storedUnspentSpp: number | null;
}

export type PlayerUnspentSppResult = SettledUnspentSpp | UnknownUnspentSpp;
