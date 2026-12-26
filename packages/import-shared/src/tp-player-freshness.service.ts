import type { SppCareerCounts } from '@blood-bowl-tracker/api-contract';
import { Injectable } from '@nestjs/common';

/** What one copy of a TP player says of his SPP. */
export interface TpPlayerSppReading {
  /** The career total. */
  sppTotal: number;
  /**
   * The unspent figure reported beside that total, or `undefined` when the
   * copy has none.
   */
  unspentSpp: number | undefined;
}

/**
 * Which of several copies of one TP player is the freshest, for the bulk and
 * the live TP import. A copy shows the player as of its download, and a career
 * figure only ever grows, so a higher one is a later one.
 *
 * Pure, with no I/O and no dependencies.
 */
@Injectable()
export class TpPlayerFreshnessService {
  /**
   * Whether `candidate`, the later of the two copies read, replaces `known`.
   * The higher total wins. At equal totals the lower unspent figure wins:
   * unspent SPP can only rise when the total rises, so at the same total a
   * lower figure means an advancement was bought since. The candidate wins a
   * full tie, and a tie in which either copy has no unspent figure.
   */
  isFresher(
    candidate: TpPlayerSppReading,
    known: TpPlayerSppReading | undefined,
  ): boolean {
    if (known === undefined) {
      return true;
    }
    if (candidate.sppTotal !== known.sppTotal) {
      return candidate.sppTotal > known.sppTotal;
    }
    return (
      candidate.unspentSpp === undefined ||
      known.unspentSpp === undefined ||
      candidate.unspentSpp <= known.unspentSpp
    );
  }

  /** The highest value of each career counter, as a new object. */
  highestCareerCounts(a: SppCareerCounts, b: SppCareerCounts): SppCareerCounts {
    return {
      touchdown: Math.max(a.touchdown, b.touchdown),
      completion: Math.max(a.completion, b.completion),
      interception: Math.max(a.interception, b.interception),
      mvp_award: Math.max(a.mvp_award, b.mvp_award),
      casualty: Math.max(a.casualty, b.casualty),
    };
  }
}
