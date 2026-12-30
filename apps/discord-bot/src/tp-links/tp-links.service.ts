import { TP_EXTERNAL_SYSTEM_NAME } from '@blood-bowl-tracker/domain-enums';
import {
  CompetitionsQueriesService,
  MatchesQueriesService,
  TeamsQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import {
  TpMatchPathsService,
  TpRosterPathsService,
  TpTournamentPathsService,
} from '@blood-bowl-tracker/tp-paths';
import { Injectable, Logger } from '@nestjs/common';

import { DatabaseTimeoutService } from '../database-timeout.service';
import { DiscordBotConfigService } from '../discord-bot-config.service';

/**
 * The TP page URLs of competitions, team eras and matches, built only when
 * certain: a competition by its TP slug, a team era by its UUID TP roster ids
 * (TP does not open a roster page by a numeric id), a match by its UUID TP id
 * under its competition's slug. A competition with more than one distinct
 * slug, or a match with more than one UUID, is ambiguous and gets no link; a
 * team era gets one link per distinct UUID roster. Reads go through
 * `databaseTimeout.run`; a timeout or failure is logged and gives no link
 * rather than failing the message, so no method ever rejects.
 */
@Injectable()
export class TpLinksService {
  private readonly logger = new Logger(TpLinksService.name);

  constructor(
    private readonly teamsQueries: TeamsQueriesService,
    private readonly competitionsQueries: CompetitionsQueriesService,
    private readonly matchesQueries: MatchesQueriesService,
    private readonly databaseTimeout: DatabaseTimeoutService,
    private readonly config: DiscordBotConfigService,
    private readonly rosterPaths: TpRosterPathsService,
    private readonly tournamentPaths: TpTournamentPathsService,
    private readonly matchPaths: TpMatchPathsService,
    private readonly errorLog: ErrorLogService,
  ) {}

  competitionLink(competitionId: number): Promise<string | undefined> {
    return this.safely<string | undefined>(
      `competition ${competitionId}`,
      undefined,
      async () => {
        const slug = await this.competitionSlug(competitionId);
        return slug === undefined
          ? undefined
          : this.tournamentPaths.pageUrl(
              this.config.getTpFrontendBaseUrl(),
              slug,
            );
      },
    );
  }

  /** The page of a match, which must belong to the competition given. */
  matchLink(
    matchId: number,
    competitionId: number,
  ): Promise<string | undefined> {
    return this.safely<string | undefined>(
      `match ${matchId}`,
      undefined,
      async () => {
        const tpIds = await this.read(
          this.matchesQueries.listExternalIds(matchId, TP_EXTERNAL_SYSTEM_NAME),
        );
        if (tpIds.length === 0) {
          return undefined;
        }
        const slug = await this.competitionSlug(competitionId);
        if (slug === undefined) {
          return undefined;
        }
        const base = this.config.getTpFrontendBaseUrl();
        const urls = this.distinct(
          tpIds.map((tpId) => this.matchPaths.pageUrl(base, slug, tpId)),
        );
        if (urls.length > 1) {
          this.logger.warn(
            `Match ${matchId} has ${urls.length} different TP UUIDs; showing no TP link`,
          );
        }
        return urls.length === 1 ? urls[0] : undefined;
      },
    );
  }

  /**
   * Each team era's roster page URLs, one per distinct UUID roster id,
   * ordered by UUID; a team era without one is absent.
   */
  async teamEraLinks(
    teamEraIds: readonly number[],
  ): Promise<Map<number, string[]>> {
    if (teamEraIds.length === 0) {
      return new Map();
    }
    return this.safely(
      `team eras ${teamEraIds.join(', ')}`,
      new Map<number, string[]>(),
      async () => {
        const rows = await this.read(
          this.teamsQueries.listTeamEraExternalIds(
            teamEraIds,
            TP_EXTERNAL_SYSTEM_NAME,
          ),
        );
        const base = this.config.getTpFrontendBaseUrl();
        const urlsByTeamEra = new Map<number, string[]>();
        for (const { teamEraId, externalId } of rows) {
          const url = this.rosterPaths.pageUrl(base, externalId);
          if (url !== undefined) {
            urlsByTeamEra.set(teamEraId, [
              ...(urlsByTeamEra.get(teamEraId) ?? []),
              url,
            ]);
          }
        }
        const links = new Map<number, string[]>();
        for (const [teamEraId, urls] of urlsByTeamEra) {
          // Every URL is the same base and `roster/` path followed by the
          // UUID, so ordering the URLs orders them by UUID.
          links.set(
            teamEraId,
            this.distinct(urls).sort((a, b) => (a < b ? -1 : 1)),
          );
        }
        return links;
      },
    );
  }

  /** The competition's one TP slug; undefined, warned about, for several. */
  private async competitionSlug(
    competitionId: number,
  ): Promise<string | undefined> {
    const tpIds = await this.read(
      this.competitionsQueries.listExternalIds(
        competitionId,
        TP_EXTERNAL_SYSTEM_NAME,
      ),
    );
    const base = this.config.getTpFrontendBaseUrl();
    // Only a slug has a tournament page, so this leaves out the numeric id.
    const slugs = this.distinct(
      tpIds.filter(
        (tpId) => this.tournamentPaths.pageUrl(base, tpId) !== undefined,
      ),
    );
    if (slugs.length > 1) {
      this.logger.warn(
        `Competition ${competitionId} has ${slugs.length} different TP slugs; showing no TP link`,
      );
    }
    return slugs.length === 1 ? slugs[0] : undefined;
  }

  private distinct(values: readonly (string | undefined)[]): string[] {
    return [...new Set(values.filter((value) => value !== undefined))];
  }

  /** `work`'s result; throws when it takes too long, for `safely` to log. */
  private async read<T>(work: Promise<T[]>): Promise<T[]> {
    const rows = await this.databaseTimeout.run<T[] | null>(work, null);
    if (rows === null) {
      throw new Error('Timed out reading the database');
    }
    return rows;
  }

  /** `work`'s result, or `fallback` (logged) when it fails. */
  private async safely<T>(
    subject: string,
    fallback: T,
    work: () => Promise<T>,
  ): Promise<T> {
    try {
      return await work();
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to look up the TP links of ${subject}`,
        error,
      );
      return fallback;
    }
  }
}
