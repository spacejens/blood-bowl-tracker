import type { FactScope } from '@blood-bowl-tracker/game-data';
import { TrophiesQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import { TROPHY_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import { EntityComponentsService } from '../../entity-components.service';
import {
  TROPHIES_LIST_NO_DATA_MESSAGE,
  TROPHIES_LIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { ListDescriptionService } from '../../shared/list-description.service';

interface TrophyEntry {
  id: number;
  name: string;
  sortOrder: number;
  competitionGroupId: number | null;
  competitionGroupName: string | null;
  leagueId: number | null;
  leagueName: string | null;
}

@Injectable()
export class TrophiesListService {
  constructor(
    private readonly trophiesQueries: TrophiesQueriesService,
    private readonly databaseTimeout: DatabaseTimeoutService,
    private readonly entityComponents: EntityComponentsService,
    private readonly listDescription: ListDescriptionService,
  ) {}

  async resolve(scope: FactScope): Promise<string | InteractionReplyOptions> {
    const rows = await this.databaseTimeout.run(
      this.trophiesQueries.listAllWithLeague(scope),
      null,
    );
    if (rows === null) {
      return TROPHIES_LIST_TIMEOUT_MESSAGE;
    }
    if (rows.length === 0) {
      return {
        embeds: [
          { title: 'Trophies', description: TROPHIES_LIST_NO_DATA_MESSAGE },
        ],
      };
    }

    // The trophies' curated sort order decides the order across the whole
    // catalog. Trophies sharing a sort order fall back to scope name, then
    // trophy name. A trophy carries exactly one of the two scope names, so
    // whichever is present is the scope key.
    const scopeName = (trophy: TrophyEntry): string =>
      trophy.competitionGroupName ?? trophy.leagueName ?? '';

    const ordered: TrophyEntry[] = rows
      .slice()
      .sort(
        (a, b) =>
          a.sortOrder - b.sortOrder ||
          scopeName(a).localeCompare(scopeName(b)) ||
          a.name.localeCompare(b.name),
      );

    const lines = ordered.map(
      (trophy) => `${trophy.name} (${scopeName(trophy)})`,
    );

    const { components, overflowNote } =
      await this.entityComponents.buildEntityComponents(
        ordered.map((trophy) => ({
          customIdPrefix: TROPHY_BUTTON_CUSTOM_ID_PREFIX,
          entityId: String(trophy.id),
          label: trophy.name,
        })),
      );

    return {
      embeds: [
        {
          title: 'Trophies',
          description: this.listDescription.build(lines, overflowNote),
        },
      ],
      components,
    };
  }
}
