import { Injectable } from '@nestjs/common';
import { ButtonStyle, ComponentType } from 'discord.js';

import {
  GIVE_UP_DISMISS_CUSTOM_ID_PREFIX,
  GIVE_UP_REPLAY_CUSTOM_ID_PREFIX,
} from './admin-custom-ids';

/** Discord allows at most 5 buttons per action row. */
const MAX_BUTTONS_PER_ROW = 5;

interface GiveUpButton {
  type: ComponentType.Button;
  style: ButtonStyle.Primary | ButtonStyle.Secondary;
  label: string;
  custom_id: string;
}

export interface GiveUpButtonRow {
  type: ComponentType.ActionRow;
  components: GiveUpButton[];
}

interface ButtonKind {
  label: string;
  prefix: string;
  style: ButtonStyle.Primary | ButtonStyle.Secondary;
}

const REPLAY: ButtonKind = {
  label: 'Replay',
  prefix: GIVE_UP_REPLAY_CUSTOM_ID_PREFIX,
  style: ButtonStyle.Primary,
};

const DISMISS: ButtonKind = {
  label: 'Dismiss',
  prefix: GIVE_UP_DISMISS_CUSTOM_ID_PREFIX,
  style: ButtonStyle.Secondary,
};

/**
 * The buttons under the `/givenupevents` embed: a Replay and a Dismiss
 * button per listed give-up, labelled with the row's number so "Replay 3"
 * and line 3 refer to the same give-up. All Replay buttons come first, then
 * all Dismiss buttons, five to a row; the command lists at most 10 give-ups,
 * which is four rows, inside Discord's 5-row limit.
 *
 * Pure assembly with no dependencies, so specs for its consumers pass it as a
 * real provider (see CLAUDE.md, "A pure, dependency-free formatting service
 * is the other [exception]").
 */
@Injectable()
export class GivenUpEventsButtonsService {
  build(giveUpIds: number[]): GiveUpButtonRow[] {
    return [...this.rows(giveUpIds, REPLAY), ...this.rows(giveUpIds, DISMISS)];
  }

  private rows(giveUpIds: number[], kind: ButtonKind): GiveUpButtonRow[] {
    const rows: GiveUpButtonRow[] = [];
    for (
      let start = 0;
      start < giveUpIds.length;
      start += MAX_BUTTONS_PER_ROW
    ) {
      rows.push({
        type: ComponentType.ActionRow,
        components: giveUpIds
          .slice(start, start + MAX_BUTTONS_PER_ROW)
          .map((giveUpId, offset) => ({
            type: ComponentType.Button as const,
            style: kind.style,
            label: `${kind.label} ${start + offset + 1}`,
            custom_id: `${kind.prefix}${giveUpId}`,
          })),
      });
    }
    return rows;
  }
}
