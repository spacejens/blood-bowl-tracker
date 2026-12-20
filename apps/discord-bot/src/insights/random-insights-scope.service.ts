import {
  CompetitionsQueriesService,
  ErasQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { EraEndDateService } from '@blood-bowl-tracker/game-rules';
import { Injectable } from '@nestjs/common';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { ClockService } from '../shared/clock.service';
import type { ResolvedScope } from '../slash-commands/insights-command.service';
import { DefaultLeagueService } from './default-league.service';
import { RandomSourceService } from './random-source.service';

/**
 * The filter dimensions a scheduled insight can be scoped to. Match category
 * is deliberately excluded: with only a handful of categories, that filter
 * came up far too often to be a useful, varied signal.
 */
const FILTER_DIMENSIONS = ['era', 'competition'] as const;

/**
 * Chooses the scope for one scheduled random insight: no filter at all, or
 * exactly one era or competition.
 *
 * Era and competition scoping are additionally weighted towards ongoing eras
 * (started, and with a last day not yet past), because recent data is what
 * channel members care about most.
 *
 * When a default league is configured, every outcome stays inside it: the
 * unfiltered outcome is that league, and eras and competitions are drawn from
 * its eras only.
 */
@Injectable()
export class RandomInsightsScopeService {
  constructor(
    private readonly config: DiscordBotConfigService,
    private readonly random: RandomSourceService,
    private readonly erasQueries: ErasQueriesService,
    private readonly competitionsQueries: CompetitionsQueriesService,
    private readonly defaultLeague: DefaultLeagueService,
    private readonly clock: ClockService,
    private readonly eraEndDate: EraEndDateService,
  ) {}

  /**
   * Forces the two percent-probability config getters this service depends
   * on to be read (and thus validated) eagerly. Called from
   * `RandomInsightsSchedulerService.onApplicationBootstrap()` so a missing or
   * invalid value fails startup immediately, rather than lazily on the first
   * `pickScope()` call -- where it would be swallowed by that caller's
   * per-tick error handling instead of crashing the process.
   */
  validateConfig(): void {
    this.config.getRandomInsightsFilterProbability();
    this.config.getRandomInsightsFilterCurrentEraProbability();
  }

  async pickScope(): Promise<ResolvedScope> {
    const league = await this.defaultLeague.resolve();
    // What "no filter" means here: the default league when there is one.
    const unfiltered: ResolvedScope = league === undefined ? {} : { league };
    if (
      !this.random.rollPercent(this.config.getRandomInsightsFilterProbability())
    ) {
      return unfiltered;
    }

    const dimension = this.random.pick(FILTER_DIMENSIONS);
    const candidateEras = await this.pickCandidateEras(league?.id);
    if (candidateEras.length === 0) {
      return unfiltered;
    }
    if (dimension === 'era') {
      const era = this.random.pick(candidateEras);
      return {
        era: {
          id: era.id,
          name: era.name,
          startDate: era.startDate,
          endDate: era.endDate,
        },
      };
    }
    return this.pickCompetitionScope(
      candidateEras.map((era) => era.id),
      unfiltered,
    );
  }

  /**
   * The eras a scope may be drawn from: the default league's when there is
   * one, otherwise every league's; of those, only ongoing ones when the
   * current-era roll hits. When the roll hits but nothing is ongoing, all of
   * them are used rather than skipping filtering entirely. Each era's own
   * span comes along, since the scope carries it.
   */
  private async pickCandidateEras(
    leagueId: number | undefined,
  ): Promise<
    { id: number; name: string; startDate: string; endDate: string | null }[]
  > {
    const all = await this.erasQueries.listErasWithLeague(
      leagueId === undefined ? {} : { leagueId },
    );
    const preferCurrent = this.random.rollPercent(
      this.config.getRandomInsightsFilterCurrentEraProbability(),
    );
    const today = this.eraEndDate.isoDayOf(this.clock.now());
    const ongoing = all.filter((era) =>
      this.eraEndDate.containsDay(era, today),
    );
    return preferCurrent && ongoing.length > 0 ? ongoing : all;
  }

  /**
   * A competition belonging to one of the candidate eras. Falls back to an
   * unfiltered scope when there is none, since there is nothing to scope to.
   */
  private async pickCompetitionScope(
    eraIds: number[],
    unfiltered: ResolvedScope,
  ): Promise<ResolvedScope> {
    const ids = new Set(eraIds);
    const candidates = (
      await this.competitionsQueries.listAllWithEraId()
    ).filter((competition) => ids.has(competition.eraId));
    if (candidates.length === 0) {
      return unfiltered;
    }
    const competition = this.random.pick(candidates);
    return {
      competition: {
        id: competition.id,
        name: competition.name,
        startDate: competition.startDate,
        endDate: competition.endDate,
      },
    };
  }
}
