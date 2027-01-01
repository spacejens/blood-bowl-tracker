import type { VoteCandidate, VotingRound } from '@blood-bowl-tracker/game-data';
import { Injectable } from '@nestjs/common';
import type {
  APIActionRowComponent,
  APIButtonComponent,
  APIStringSelectComponent,
  InteractionReplyOptions,
} from 'discord.js';
import { ButtonStyle, ComponentType, MessageFlags } from 'discord.js';

import {
  ComponentTextService,
  MAX_OPTION_TEXT_LENGTH,
} from '../component-text.service';
import { PLAYER_BUTTON_CUSTOM_ID_PREFIX } from '../deepdive/button-custom-ids';
import { EntityComponentsService } from '../entity-components.service';
import { NominationTextService } from './nomination-text.service';
import { NominationVoteIdsService } from './nomination-vote-ids.service';

/** Discord's limit on a select menu's options. */
const MENU_SIZE = 25;
/** Four menus, leaving the last of a message's five rows for the buttons. */
const MENUS_PER_PAGE = 4;
const PAGE_SIZE = MENU_SIZE * MENUS_PER_PAGE;

export interface PickerCandidate extends VoteCandidate {
  /** The option's second line; undefined when there is none. */
  description: string | undefined;
}

export interface VotePickerRequest {
  round: VotingRound;
  endsAt: Date;
  /** At least one. */
  candidates: readonly PickerCandidate[];
  /** Who the voter chose before, who may no longer be a candidate. */
  chosenPlayerId: number | undefined;
  /** Counts from 1. */
  page: number;
}

/**
 * The private reply a voter picks a player in: menus in the candidates' order,
 * with the current choice preselected.
 *
 * The options look like the player options of the drill-down dropdowns. Those
 * are built by `EntityComponentsService`, which also supplies the emoji here;
 * these menus are built apart because they preselect a choice and have pages.
 */
@Injectable()
export class NominationVotePickerService {
  constructor(
    private readonly ids: NominationVoteIdsService,
    private readonly text: NominationTextService,
    private readonly entityComponents: EntityComponentsService,
    private readonly componentText: ComponentTextService,
  ) {}

  build(request: VotePickerRequest): InteractionReplyOptions {
    const { candidates, endsAt } = request;
    const pages = Math.ceil(candidates.length / PAGE_SIZE);
    const page = Math.min(Math.max(request.page, 1), pages);
    const start = (page - 1) * PAGE_SIZE;
    const menus: APIActionRowComponent<APIStringSelectComponent>[] = [];
    for (
      let from = start;
      from < Math.min(start + PAGE_SIZE, candidates.length);
      from += MENU_SIZE
    ) {
      menus.push(this.menuRow(request, from));
    }
    return {
      content: [
        `Pick the Season MVP. Voting closes ${this.text.deadline(endsAt)}.`,
        this.currentChoice(request),
      ].join('\n'),
      components: [
        ...menus,
        ...(pages > 1 ? [this.pageRow(request.round, page, pages)] : []),
      ],
      allowedMentions: { parse: [] },
      flags: MessageFlags.Ephemeral,
    };
  }

  private currentChoice({
    candidates,
    chosenPlayerId,
  }: VotePickerRequest): string {
    if (chosenPlayerId === undefined) {
      return 'You have not voted yet.';
    }
    const chosen = candidates.find(
      (candidate) => candidate.playerId === chosenPlayerId,
    );
    return chosen === undefined
      ? 'The player you voted for is no longer a candidate, so vote again.'
      : `Your vote: **${this.text.literalMarkdown(chosen.playerName)}**. You can still change it.`;
  }

  private menuRow(
    { round, candidates, chosenPlayerId }: VotePickerRequest,
    from: number,
  ): APIActionRowComponent<APIStringSelectComponent> {
    const offered = candidates.slice(from, from + MENU_SIZE);
    const names = [offered.at(0), offered.at(-1)].flatMap((candidate) =>
      candidate === undefined ? [] : [candidate.playerName],
    );
    // Decided by the total: a lone menu on a later page still needs its range,
    // to say which of the candidates that page holds.
    const placeholder =
      candidates.length > MENU_SIZE
        ? this.componentText.fitText(names.join(' to '), MAX_OPTION_TEXT_LENGTH)
        : 'Choose a player';
    const emoji = {
      name: this.entityComponents.getEmojiForPrefix(
        PLAYER_BUTTON_CUSTOM_ID_PREFIX,
      ),
    };
    return {
      type: ComponentType.ActionRow,
      components: [
        {
          type: ComponentType.StringSelect,
          custom_id: this.ids.menu(round, from / MENU_SIZE + 1),
          placeholder,
          options: offered.map(({ playerId, playerName, description }) => ({
            label: this.componentText.fitText(
              this.componentText.resolveLabel(playerName),
              MAX_OPTION_TEXT_LENGTH,
            ),
            value: String(playerId),
            ...(description !== undefined && {
              description: this.componentText.fitText(
                description,
                MAX_OPTION_TEXT_LENGTH,
              ),
            }),
            emoji,
            default: playerId === chosenPlayerId,
          })),
        },
      ],
    };
  }

  /** The button past an end is disabled, and the two ids still differ. */
  private pageRow(
    round: VotingRound,
    page: number,
    pages: number,
  ): APIActionRowComponent<APIButtonComponent> {
    const button = (
      label: string,
      target: number,
      disabled: boolean,
    ): APIButtonComponent => ({
      type: ComponentType.Button,
      style: ButtonStyle.Secondary,
      label,
      custom_id: this.ids.page(round, target),
      disabled,
    });
    return {
      type: ComponentType.ActionRow,
      components: [
        button('Previous', page - 1, page === 1),
        button('Next', page + 1, page === pages),
      ],
    };
  }
}
