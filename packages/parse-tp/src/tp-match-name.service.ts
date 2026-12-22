import { Injectable } from '@nestjs/common';

/** Options for {@link TpMatchNameService.matchName}. */
export interface TpMatchNameOptions {
  /** TP's name for the phase's rounds, e.g. `MATCHDAY`. */
  roundName: string;
  /** The match's 1-based round within its phase. */
  round: number;
}

/**
 * A TP match's display name, `<Title-cased round name> <round>`, e.g.
 * `Matchday 2`. One format for a match read from its own page and one read
 * from a fixture list, so a planned match keeps its name once it is played.
 * Constructor-free formatting, so specs may pass it as a real provider.
 */
@Injectable()
export class TpMatchNameService {
  matchName({ roundName, round }: TpMatchNameOptions): string {
    return `${roundName.charAt(0).toUpperCase()}${roundName
      .slice(1)
      .toLowerCase()} ${round}`;
  }
}
