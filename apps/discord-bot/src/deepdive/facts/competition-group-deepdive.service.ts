import {
  CompetitionGroupsQueriesService,
  CompetitionsQueriesService,
  TrophiesQueriesService,
} from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import type { EntityComponentEntry } from '../../entity-components.service';
import { EntityComponentsService } from '../../entity-components.service';
import {
  DEEPDIVE_COMPETITION_GROUP_COMPETITIONS_TIMEOUT_MESSAGE,
  DEEPDIVE_COMPETITION_GROUP_NO_COMPETITIONS_MESSAGE,
  DEEPDIVE_COMPETITION_GROUP_NO_TROPHIES_MESSAGE,
  DEEPDIVE_COMPETITION_GROUP_NOT_FOUND_MESSAGE,
  DEEPDIVE_COMPETITION_GROUP_TIMEOUT_MESSAGE,
  DEEPDIVE_COMPETITION_GROUP_TROPHIES_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { DateRangeFormatterService } from '../../shared/date-range-formatter.service';
import { EraSectionGrouperService } from '../../shared/era-section-grouper.service';
import {
  COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
  COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX,
  TROPHY_BUTTON_CUSTOM_ID_PREFIX,
} from '../button-custom-ids';

interface CompetitionGroupHeader {
  id: number;
  name: string;
  leagueId: number;
  leagueName: string;
}

interface GroupTrophy {
  id: number;
  name: string;
  sortOrder: number;
}

interface GroupCompetition {
  id: number;
  name: string;
  eraId: number;
  eraName: string;
  eraStartDate: string;
  eraEndDate: string | null;
  startDate: string | null;
  endDate: string | null;
}

/**
 * Composes one recurring competition group's header, the trophies it awards
 * including those its league awards across every group, and every instance of
 * it that has been run, oldest first. Shared by `/deepdive competition-group:<id>`
 * and the competition group deepdive buttons. Each DB call is wrapped in
 * `databaseTimeout.run` with a `null` sentinel so a timeout is distinguishable
 * from a genuine "not found" (`undefined`). Competition entries come before
 * trophy entries in the drill-down pool because listing the instances is this
 * deepdive's primary job, and `buildEntityComponents` has no internal
 * prioritisation — first entries win the components budget. Instances are
 * grouped into per-era sections, each headed with its era named and dated
 * (`<era> (<start> – <end>) competitions:`), oldest era first, so a
 * long-running group reads as one block per era instead of one flat list
 * repeating the era on every row.
 */
@Injectable()
export class CompetitionGroupDeepdiveService {
  constructor(
    private readonly competitionGroupsQueries: CompetitionGroupsQueriesService,
    private readonly trophiesQueries: TrophiesQueriesService,
    private readonly competitionsQueries: CompetitionsQueriesService,
    private readonly databaseTimeout: DatabaseTimeoutService,
    private readonly entityComponents: EntityComponentsService,
    private readonly dateRangeFormatter: DateRangeFormatterService,
    private readonly eraSectionGrouper: EraSectionGrouperService,
  ) {}

  async resolve(
    competitionGroupId: number,
  ): Promise<string | InteractionReplyOptions> {
    const group: CompetitionGroupHeader | undefined | null =
      await this.databaseTimeout.run(
        this.competitionGroupsQueries.findByIdWithLeague(competitionGroupId),
        null,
      );
    if (group === null) {
      return DEEPDIVE_COMPETITION_GROUP_TIMEOUT_MESSAGE;
    }
    if (group === undefined) {
      return DEEPDIVE_COMPETITION_GROUP_NOT_FOUND_MESSAGE;
    }

    const groupTrophies: GroupTrophy[] | null = await this.databaseTimeout.run(
      Promise.all([
        this.trophiesQueries.listByCompetitionGroup(competitionGroupId),
        // A league-scoped trophy can be awarded in any competition in the
        // league, so it belongs on every one of that league's groups too.
        this.trophiesQueries.listByLeague(group.leagueId),
      ]).then(([own, leagueWide]) =>
        // Both lists arrive in sort order, but merging them needs one more
        // sort by the same keys: curated sort order, then name.
        [...own, ...leagueWide].sort(
          (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
        ),
      ),
      null,
    );
    if (groupTrophies === null) {
      return DEEPDIVE_COMPETITION_GROUP_TROPHIES_TIMEOUT_MESSAGE;
    }

    const comps: GroupCompetition[] | null = await this.databaseTimeout.run(
      this.competitionsQueries.listByCompetitionGroupChronological(
        competitionGroupId,
      ),
      null,
    );
    if (comps === null) {
      return DEEPDIVE_COMPETITION_GROUP_COMPETITIONS_TIMEOUT_MESSAGE;
    }

    const trophyLines =
      groupTrophies.length > 0
        ? groupTrophies.map((trophy) => trophy.name)
        : [DEEPDIVE_COMPETITION_GROUP_NO_TROPHIES_MESSAGE];
    const competitionLines =
      comps.length > 0
        ? this.eraSectionGrouper
            .group(comps)
            .flatMap((section, index) => [
              ...(index === 0 ? [] : ['']),
              `${section.eraHeading} competitions:`,
              ...section.rows.map(
                (comp) =>
                  `${comp.name}: ${this.dateRangeFormatter.format(comp.startDate, comp.endDate)}`,
              ),
            ])
        : [DEEPDIVE_COMPETITION_GROUP_NO_COMPETITIONS_MESSAGE];

    const entries: EntityComponentEntry[] = [
      ...comps.map((comp): EntityComponentEntry => ({
        customIdPrefix: COMPETITION_BUTTON_CUSTOM_ID_PREFIX,
        entityId: String(comp.id),
        label: comp.name,
      })),
      ...groupTrophies.map((trophy): EntityComponentEntry => ({
        customIdPrefix: TROPHY_BUTTON_CUSTOM_ID_PREFIX,
        entityId: String(trophy.id),
        label: trophy.name,
      })),
    ];
    const { components, overflowNote } =
      await this.entityComponents.buildEntityComponents(entries);

    const description = [
      `League: ${group.leagueName}`,
      '',
      'Trophies:',
      ...trophyLines,
      '',
      ...competitionLines,
      ...(overflowNote === undefined ? [] : [overflowNote]),
    ].join('\n');

    return {
      embeds: [
        {
          title: `${this.entityComponents.getEmojiForPrefix(COMPETITION_GROUP_BUTTON_CUSTOM_ID_PREFIX)} ${group.name}`,
          description,
        },
      ],
      ...(components.length > 0 ? { components } : {}),
    };
  }
}
