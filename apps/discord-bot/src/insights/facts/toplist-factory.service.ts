import type { FactScope } from '@blood-bowl-tracker/game-data';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import type { EntityLink } from '../leaderboard.service';
import { LeaderboardService } from '../leaderboard.service';

/** A row shape every scoped toplist count returns. */
export interface CountedRow {
  name: string;
  count: number;
}

/**
 * The service methods a toplist factory can bind to: those taking an optional
 * era and competition and resolving to named counts. The team toplists with
 * narrower scopes (the match counts, competitions played, eras active,
 * players) stay hand-written.
 */
export type ScopedCountMethods<TService> = {
  [K in keyof TService]: TService[K] extends (
    scope: FactScope,
    limit: number,
  ) => Promise<CountedRow[]>
    ? K
    : never;
}[keyof TService];

export type ToplistResolver<TService> = (
  service: TService,
  scope: FactScope,
) => Promise<string | InteractionReplyOptions>;

/** Options for {@link ToplistFactoryService.makeResolvers}. */
export interface MakeResolversOptions<
  TMethod extends string,
  TRow extends CountedRow,
> {
  /** The service methods to build a resolver for, one toplist each. */
  methods: readonly TMethod[];
  timeoutMessage: string;
  noDataMessage: string;
  entityLink?: EntityLink<TRow>;
  /**
   * Enriches every fetched row before ranking — e.g. attaching each team's
   * race/coach context. Runs inside `fetchRows`, so it is covered by the
   * toplist's database timeout, and it sees the full fetch window rather than
   * only the rows that survive tie truncation. Receives the resolver's own
   * `scope` too, because which context a row shows can depend on it: an
   * era-scoped toplist already names the era in its headline, so its rows
   * leave the era out.
   */
  decorateRows?: (rows: TRow[], scope: FactScope) => Promise<TRow[]>;
  /** Overrides the default `"<rank>. <name> — <count>"` line rendering. */
  formatRow?: (row: TRow & { rank: number }) => string;
}

/**
 * Builds the thin `/insights` toplist resolvers from a list of method names.
 * Each resolver is the same three lines — run the named count under the
 * shared timeout/no-data handling — so the list is the only part worth reading.
 */
@Injectable()
export class ToplistFactoryService {
  constructor(private readonly leaderboard: LeaderboardService) {}

  makeResolvers<
    TMethod extends string,
    TService extends Record<
      TMethod,
      (scope: FactScope, limit: number) => Promise<TRow[]>
    >,
    TRow extends CountedRow = CountedRow,
  >(
    options: MakeResolversOptions<TMethod, TRow>,
  ): Record<TMethod, ToplistResolver<TService>> {
    const {
      methods,
      timeoutMessage,
      noDataMessage,
      entityLink,
      decorateRows,
      formatRow,
    } = options;
    const resolvers = {} as Record<TMethod, ToplistResolver<TService>>;
    for (const method of methods) {
      resolvers[method] = (service, scope) => {
        return this.leaderboard.resolveToplist({
          fetchRows: async (limit) => {
            const rows = await service[method](scope, limit);
            return decorateRows === undefined
              ? rows
              : decorateRows(rows, scope);
          },
          timeoutMessage,
          noDataMessage,
          ...(entityLink !== undefined && { entityLink }),
          ...(formatRow !== undefined && { formatRow }),
        });
      };
    }
    return resolvers;
  }
}
