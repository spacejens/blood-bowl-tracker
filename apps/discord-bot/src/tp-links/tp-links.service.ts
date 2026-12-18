import { TP_EXTERNAL_SYSTEM_NAME } from '@blood-bowl-tracker/domain-enums';
import type { TeamEraExternalIdRow } from '@blood-bowl-tracker/game-data-queries';
import {
  CompetitionsQueriesService,
  TeamsQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import {
  TpRosterPathsService,
  TpTournamentPathsService,
} from '@blood-bowl-tracker/tp-paths';
import { Injectable, Logger } from '@nestjs/common';

import { DatabaseTimeoutService } from '../database-timeout.service';
import { DiscordBotConfigService } from '../discord-bot-config.service';

/**
 * The TP page URLs of competitions and team eras, built only when certain:
 * a competition by its TP slug, a team era by its UUID TP roster ids (TP
 * does not open a roster page by a numeric id). A competition with more
 * than one distinct slug is ambiguous and gets no link; a team era gets
 * one link per distinct UUID roster. Reads go through
 * `databaseTimeout.run`; a timeout or failure gives no link rather than
 * failing the message, so neither method ever rejects.
 */
@Injectable()
export class TpLinksService {
  private readonly logger = new Logger(TpLinksService.name);

  constructor(
    private readonly teamsQueries: TeamsQueriesService,
    private readonly competitionsQueries: CompetitionsQueriesService,
    private readonly databaseTimeout: DatabaseTimeoutService,
    private readonly config: DiscordBotConfigService,
    private readonly rosterPaths: TpRosterPathsService,
    private readonly tournamentPaths: TpTournamentPathsService,
    private readonly errorLog: ErrorLogService,
  ) {}

  competitionLink(competitionId: number): Promise<string | undefined> {
    return this.safely<string | undefined>(
      `competition ${competitionId}`,
      undefined,
      async () => {
        const tpIds = await this.databaseTimeout.run<string[]>(
          this.competitionsQueries.listExternalIds(
            competitionId,
            TP_EXTERNAL_SYSTEM_NAME,
          ),
          [],
        );
        const base = this.config.getTpFrontendBaseUrl();
        const urls = this.distinctUrls(
          tpIds.map((tpId) => this.tournamentPaths.pageUrl(base, tpId)),
        );
        if (urls.length > 1) {
          this.logger.warn(
            `Competition ${competitionId} has ${urls.length} different TP slugs; showing no TP link`,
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
        const rows = await this.databaseTimeout.run<TeamEraExternalIdRow[]>(
          this.teamsQueries.listTeamEraExternalIds(
            teamEraIds,
            TP_EXTERNAL_SYSTEM_NAME,
          ),
          [],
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
            this.distinctUrls(urls).sort((a, b) => a.localeCompare(b)),
          );
        }
        return links;
      },
    );
  }

  private distinctUrls(urls: readonly (string | undefined)[]): string[] {
    return [...new Set(urls.filter((url) => url !== undefined))];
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
