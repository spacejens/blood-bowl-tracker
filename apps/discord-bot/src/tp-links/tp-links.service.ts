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

/** What a lookup found. */
export interface TpLookup<T> {
  /** Without the links that could not be looked up. */
  links: T;
  /**
   * Whether a read failed or timed out, which is logged already, so that a
   * later lookup may find more. Having no link in TP is not a failure.
   */
  failed: boolean;
}

/**
 * The TP page URLs of competitions, team eras and matches, built only when
 * certain: a competition by its TP slug, a team era by its UUID TP roster ids
 * (TP does not open a roster page by a numeric id), a match by its UUID TP id
 * under its competition's slug. A competition with more than one distinct
 * slug, or a match with more than one UUID, is ambiguous and gets no link; a
 * team era gets one link per distinct UUID roster. Reads go through
 * `databaseTimeout.runOrThrow`; a timeout or failure is logged and gives no link
 * rather than failing the message, so no method ever rejects. The `lookUp`
 * methods tell such a failure from there being no link, for a caller that can
 * try again.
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

  async competitionLink(competitionId: number): Promise<string | undefined> {
    const { links } = await this.lookUp<string | undefined>(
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
    return links;
  }

  /** The page of a match, which must belong to the competition given. */
  async matchLink(
    matchId: number,
    competitionId: number,
  ): Promise<string | undefined> {
    const { links } = await this.lookUpMatchLinks([matchId], competitionId);
    return links.get(matchId);
  }

  /**
   * The pages of matches, which must all belong to the competition given; a
   * match without a link is absent. Reads one match at a time and the
   * competition's slug once. Stops at the first failed lookup, so that a slow
   * database costs one timeout however many matches there are.
   */
  async lookUpMatchLinks(
    matchIds: readonly number[],
    competitionId: number,
  ): Promise<TpLookup<Map<number, string>>> {
    const links = new Map<number, string>();
    // Read with the first match that has a TP id.
    let competition: { slug: string | undefined } | undefined;
    for (const matchId of matchIds) {
      const match = await this.lookUp<string | undefined>(
        `match ${matchId}`,
        undefined,
        async () => {
          const tpIds = await this.databaseTimeout.runOrThrow(
            this.matchesQueries.listExternalIds(
              matchId,
              TP_EXTERNAL_SYSTEM_NAME,
            ),
          );
          if (tpIds.length === 0) {
            return undefined;
          }
          competition ??= {
            slug: await this.competitionSlug(competitionId),
          };
          return competition.slug === undefined
            ? undefined
            : this.matchUrl(matchId, tpIds, competition.slug);
        },
      );
      if (match.failed) {
        return { links, failed: true };
      }
      if (match.links !== undefined) {
        links.set(matchId, match.links);
      }
    }
    return { links, failed: false };
  }

  /**
   * Each team era's roster page URLs, one per distinct UUID roster id,
   * ordered by UUID; a team era without one is absent.
   */
  async teamEraLinks(
    teamEraIds: readonly number[],
  ): Promise<Map<number, string[]>> {
    return (await this.lookUpTeamEraLinks(teamEraIds)).links;
  }

  /** Like {@link teamEraLinks}, also telling whether the lookup failed. */
  async lookUpTeamEraLinks(
    teamEraIds: readonly number[],
  ): Promise<TpLookup<Map<number, string[]>>> {
    if (teamEraIds.length === 0) {
      return { links: new Map(), failed: false };
    }
    return this.lookUp(
      `team eras ${teamEraIds.join(', ')}`,
      new Map<number, string[]>(),
      async () => {
        const rows = await this.databaseTimeout.runOrThrow(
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

  /** The match's page; a match with several UUIDs is warned about instead. */
  private matchUrl(
    matchId: number,
    tpIds: readonly string[],
    slug: string,
  ): string | undefined {
    const base = this.config.getTpFrontendBaseUrl();
    const [url, ...others] = this.distinct(
      tpIds.map((tpId) => this.matchPaths.pageUrl(base, slug, tpId)),
    );
    if (others.length > 0) {
      this.logger.warn(
        `Match ${matchId} has ${others.length + 1} different TP UUIDs; showing no TP link`,
      );
      return undefined;
    }
    return url;
  }

  /** The competition's one TP slug; undefined, warned about, for several. */
  private async competitionSlug(
    competitionId: number,
  ): Promise<string | undefined> {
    const tpIds = await this.databaseTimeout.runOrThrow(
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

  /** `work`'s result, or `fallback` (logged) when it fails. */
  private async lookUp<T>(
    subject: string,
    fallback: T,
    work: () => Promise<T>,
  ): Promise<TpLookup<T>> {
    try {
      return { links: await work(), failed: false };
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to look up the TP links of ${subject}`,
        error,
      );
      return { links: fallback, failed: true };
    }
  }
}
