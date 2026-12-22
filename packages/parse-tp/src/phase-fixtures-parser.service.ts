import type { TpBracketMatch } from '@blood-bowl-tracker/api-contract';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { TpIdShapeService } from './tp-id-shape.service';
import { TpRawIdSchema } from './tp-raw-id.schema';

/**
 * One match as a TP phase fixture list shows it: what classifying a match's
 * bracket stage, dating its competition and storing it before it is played
 * need. It is a bracket match without its phase's order (the caller knows
 * which phase it fetched) plus its date. A fixture with a `winner` is
 * played: its `playedDate` is `scoreResume.startInstant` when set, else TP's
 * `scheduledDate`, and stays undefined when TP has neither. One without a
 * winner is unplayed, and has `scheduledDate` only when TP has a time set for
 * it.
 */
export interface TpFixture extends Omit<TpBracketMatch, 'phaseOrder'> {
  playedDate: Date | undefined;
  scheduledDate: Date | undefined;
}

/** One response of TP's `tournament/<slug>/phases?...` endpoint. */
export interface TpPhaseFixtures {
  /** The round this response lists when no round was requested. */
  currentRound: number | undefined;
  /** Every round the phase has; each other round is fetched by its number. */
  roundNumbers: number[];
  /** Whether the response had a `rounds` list; an empty one counts. */
  roundsListed: boolean;
  /**
   * Whether the response had a `matches` list; an empty one counts. Without
   * one, no fixtures does not mean TP lists none.
   */
  matchesListed: boolean;
  fixtures: TpFixture[];
}

const RosterRefSchema = z.object({ id: TpRawIdSchema }).nullish();

const TpPhaseFixturesSchema = z.object({
  currentRound: z.number().nullish(),
  rounds: z.array(z.object({ roundNumber: z.number() })).nullish(),
  matches: z
    .array(
      z.object({
        matchId: TpRawIdSchema,
        round: z.number(),
        scheduledDate: z.string().nullish(),
        scoreResume: z
          .object({
            startInstant: z.string().nullish(),
            winner: z.enum(['Local', 'Visitor', 'Draw']).nullish(),
          })
          .nullish(),
        rosterLocal: RosterRefSchema,
        rosterVisitor: RosterRefSchema,
      }),
    )
    .nullish(),
});

@Injectable()
export class PhaseFixturesParserService {
  constructor(private readonly ids: TpIdShapeService) {}

  /**
   * Validate and extract a phase fixture list. A fixture missing either
   * roster (a bye) is not a match and is dropped. `winner` maps
   * `scoreResume.winner` (`Local`/`Visitor`/`Draw` to `home`/`away`/`draw`),
   * or `undefined` when absent. Extra fields are allowed and dropped. Throws
   * an Error whose message names the failing field on any shape mismatch, or
   * when a date string cannot be parsed.
   */
  parse(content: unknown): TpPhaseFixtures {
    const result = TpPhaseFixturesSchema.safeParse(content);
    if (!result.success) {
      throw new Error(
        `Invalid TP phase fixtures JSON: ${result.error.issues
          .map(
            (issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`,
          )
          .join('; ')}`,
      );
    }
    const { currentRound, rounds, matches } = result.data;
    const fixtures: TpFixture[] = [];
    for (const entry of matches ?? []) {
      if (!entry.rosterLocal || !entry.rosterVisitor) {
        continue;
      }
      const winner = this.winnerOf(entry.scoreResume?.winner ?? undefined);
      const scheduled = entry.scheduledDate ?? undefined;
      fixtures.push({
        id: this.ids.normalize(entry.matchId),
        round: entry.round,
        homeTeamTpId: this.ids.normalize(entry.rosterLocal.id),
        awayTeamTpId: this.ids.normalize(entry.rosterVisitor.id),
        playedDate:
          winner === undefined
            ? undefined
            : this.dateOf(entry.scoreResume?.startInstant ?? scheduled),
        scheduledDate:
          winner === undefined ? this.dateOf(scheduled) : undefined,
        winner,
      });
    }
    return {
      currentRound: currentRound ?? undefined,
      roundNumbers: (rounds ?? []).map((round) => round.roundNumber),
      roundsListed: Array.isArray(rounds),
      matchesListed: Array.isArray(matches),
      fixtures,
    };
  }

  private dateOf(source: string | undefined): Date | undefined {
    if (source === undefined) {
      return undefined;
    }
    const date = new Date(source);
    if (Number.isNaN(date.getTime())) {
      throw new Error(
        `Invalid TP phase fixtures JSON: date "${source}" is not a valid date.`,
      );
    }
    return date;
  }

  private winnerOf(
    winner: 'Local' | 'Visitor' | 'Draw' | undefined,
  ): TpFixture['winner'] {
    if (winner === 'Local') {
      return 'home';
    }
    if (winner === 'Visitor') {
      return 'away';
    }
    return winner === 'Draw' ? 'draw' : undefined;
  }
}
