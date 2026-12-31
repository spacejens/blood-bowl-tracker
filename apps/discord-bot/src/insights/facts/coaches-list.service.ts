import type { FactScope } from '@blood-bowl-tracker/game-data';
import { CoachesQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import { COACH_BUTTON_CUSTOM_ID_PREFIX } from '../../deepdive/button-custom-ids';
import { EntityComponentsService } from '../../entity-components.service';
import {
  COACHES_LIST_NO_DATA_MESSAGE,
  COACHES_LIST_TIMEOUT_MESSAGE,
} from '../../error-messages';
import { ListDescriptionService } from '../../shared/list-description.service';
import { NumberFormatterService } from '../../shared/number-formatter.service';

@Injectable()
export class CoachesListService {
  constructor(
    private readonly coachesQueries: CoachesQueriesService,
    private readonly databaseTimeout: DatabaseTimeoutService,
    private readonly entityComponents: EntityComponentsService,
    private readonly listDescription: ListDescriptionService,
    private readonly numbers: NumberFormatterService,
  ) {}

  async resolve(scope: FactScope): Promise<string | InteractionReplyOptions> {
    const rows = await this.databaseTimeout.run(
      this.coachesQueries.listCoachesWithTeamCount(scope),
      null,
    );
    if (rows === null) {
      return COACHES_LIST_TIMEOUT_MESSAGE;
    }
    if (rows.length === 0) {
      return {
        embeds: [
          { title: 'Coaches', description: COACHES_LIST_NO_DATA_MESSAGE },
        ],
      };
    }

    // Coach names are not unique, so the id keeps the order stable.
    const ordered = rows.toSorted(
      (a, b) => a.name.localeCompare(b.name) || a.id - b.id,
    );
    const lines = ordered.map(
      ({ name, teamCount }) =>
        `${name}: ${this.numbers.counted(teamCount, 'team')}`,
    );
    const { components, overflowNote } =
      await this.entityComponents.buildEntityComponents(
        ordered.map((coach) => ({
          customIdPrefix: COACH_BUTTON_CUSTOM_ID_PREFIX,
          entityId: String(coach.id),
          label: coach.name,
        })),
      );

    return {
      embeds: [
        {
          title: 'Coaches',
          description: this.listDescription.build(lines, overflowNote),
        },
      ],
      components,
    };
  }
}
