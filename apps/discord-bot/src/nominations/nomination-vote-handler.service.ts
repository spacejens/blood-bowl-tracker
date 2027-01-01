import {
  DiscordClientService,
  MemberRoleAccessService,
} from '@blood-bowl-tracker/discord-client';
import type { CastVoteResult } from '@blood-bowl-tracker/game-data';
import {
  NominationVotesService,
  NominationVoteTallyService,
} from '@blood-bowl-tracker/game-data';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type {
  ButtonInteraction,
  InteractionReplyOptions,
  StringSelectMenuInteraction,
} from 'discord.js';
import { MessageFlags } from 'discord.js';

import { DATABASE_TIMEOUT_MS } from '../database-timeout.service';
import { PLAYER_BUTTON_CUSTOM_ID_PREFIX } from '../deepdive/button-custom-ids';
import { DiscordBotConfigService } from '../discord-bot-config.service';
import { EntityOptionDescriptionsService } from '../entity-option-descriptions.service';
import {
  VOTE_CLOSED_MESSAGE,
  VOTE_NO_CANDIDATES_MESSAGE,
  VOTE_NOT_ALLOWED_MESSAGE,
  VOTE_NOT_CANDIDATE_MESSAGE,
  VOTE_NOT_STARTED_MESSAGE,
} from '../error-messages';
import { ClockService } from '../shared/clock.service';
import { OptionIdService } from '../slash-commands/option-id.service';
import { NominationTextService } from './nomination-text.service';
import {
  VOTE_OPEN_CUSTOM_ID_PREFIX,
  VOTE_PAGE_CUSTOM_ID_PREFIX,
  VOTE_PICK_CUSTOM_ID_PREFIX,
} from './nomination-vote-custom-ids';
import type { VoteComponentId } from './nomination-vote-ids.service';
import { NominationVoteIdsService } from './nomination-vote-ids.service';
import { NominationVotePickerService } from './nomination-vote-picker.service';

type Reply = string | InteractionReplyOptions;

/** What the reply says for each reason a vote was not recorded. */
const REFUSAL_MESSAGES: Record<
  Exclude<CastVoteResult['outcome'], 'recorded'>,
  string
> = {
  not_started: VOTE_NOT_STARTED_MESSAGE,
  closed: VOTE_CLOSED_MESSAGE,
  not_candidate: VOTE_NOT_CANDIDATE_MESSAGE,
};

/**
 * Answers the ballot's Vote button with a private picker, and its menus by
 * recording the vote. The voter role, the deadline and who is a candidate are
 * checked on every click, since an open picker can be old. With no voter role
 * configured, everyone may vote.
 *
 * The handlers are registered as private, so a choice reaches neither the
 * channel nor the usage records. Each click is acknowledged before anything is
 * read, so a slow database cannot make a stored vote look failed.
 */
@Injectable()
export class NominationVoteHandlerService implements OnModuleInit {
  constructor(
    private readonly discordClient: DiscordClientService,
    private readonly config: DiscordBotConfigService,
    private readonly roles: MemberRoleAccessService,
    private readonly votes: NominationVotesService,
    private readonly tally: NominationVoteTallyService,
    private readonly optionDescriptions: EntityOptionDescriptionsService,
    private readonly picker: NominationVotePickerService,
    private readonly ids: NominationVoteIdsService,
    private readonly optionId: OptionIdService,
    private readonly text: NominationTextService,
    private readonly clock: ClockService,
  ) {}

  onModuleInit(): void {
    const options = { isPrivate: true, acknowledgesItself: true };
    this.discordClient.registerButtonHandler(
      VOTE_OPEN_CUSTOM_ID_PREFIX,
      (interaction) => this.open(interaction),
      options,
    );
    this.discordClient.registerButtonHandler(
      VOTE_PAGE_CUSTOM_ID_PREFIX,
      (interaction) => this.turnPage(interaction),
      options,
    );
    this.discordClient.registerSelectMenuHandler(
      VOTE_PICK_CUSTOM_ID_PREFIX,
      (interaction) => this.pick(interaction),
      options,
    );
  }

  open(interaction: ButtonInteraction): Promise<Reply> {
    return this.showPicker(
      interaction,
      this.ids.parse(interaction.customId, VOTE_OPEN_CUSTOM_ID_PREFIX),
    );
  }

  turnPage(interaction: ButtonInteraction): Promise<Reply> {
    return this.showPicker(
      interaction,
      this.ids.parse(interaction.customId, VOTE_PAGE_CUSTOM_ID_PREFIX),
    );
  }

  async pick(interaction: StringSelectMenuInteraction): Promise<Reply> {
    const refusal = await this.acknowledge(interaction);
    if (refusal !== undefined) {
      return refusal;
    }
    const id = this.ids.parse(interaction.customId, VOTE_PICK_CUSTOM_ID_PREFIX);
    if (id === undefined) {
      return REFUSAL_MESSAGES.closed;
    }
    const playerId = this.optionId.parse(interaction.values[0] ?? '');
    if (playerId === undefined) {
      return REFUSAL_MESSAGES.not_candidate;
    }
    const result = await this.votes.cast(
      { ...id.round, playerId, voterDiscordUserId: interaction.user.id },
      this.clock.now(),
    );
    return result.outcome === 'recorded'
      ? {
          content: `Your vote for **${this.text.literalMarkdown(result.playerName)}** is in. You can change it until ${this.text.deadline(result.endsAt)}.`,
          allowedMentions: { parse: [] },
        }
      : REFUSAL_MESSAGES[result.outcome];
  }

  private async showPicker(
    interaction: ButtonInteraction,
    id: VoteComponentId | undefined,
  ): Promise<Reply> {
    const refusal = await this.acknowledge(interaction);
    if (refusal !== undefined) {
      return refusal;
    }
    if (id === undefined) {
      return REFUSAL_MESSAGES.closed;
    }
    const { round, number: page = 1 } = id;
    const state = await this.votes.roundState(round, this.clock.now());
    if (state.state !== 'running') {
      return REFUSAL_MESSAGES[state.state];
    }
    const candidates = await this.tally.candidates(
      round.competitionId,
      round.round,
    );
    if (candidates.length === 0) {
      return VOTE_NO_CANDIDATES_MESSAGE;
    }
    const lines = (
      await this.optionDescriptions.linesFor(
        candidates.map(({ playerId }) => ({
          customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
          entityId: String(playerId),
        })),
        // The click is deferred, so there is no reply window to fit in.
        DATABASE_TIMEOUT_MS,
      )
    ).get(PLAYER_BUTTON_CUSTOM_ID_PREFIX);
    return this.picker.build({
      round,
      endsAt: state.endsAt,
      candidates: candidates.map((candidate) => ({
        ...candidate,
        description: lines?.get(String(candidate.playerId)),
      })),
      chosenPlayerId: await this.votes.currentVote(round, interaction.user.id),
      page,
    });
  }

  /** Acknowledges a click, and answers why its user has no vote, if so. */
  private async acknowledge(
    interaction: ButtonInteraction | StringSelectMenuInteraction,
  ): Promise<string | undefined> {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const roleId = this.config.getNominationVoterDiscordRoleId();
    return roleId === undefined ||
      this.roles.hasRole(interaction.member, roleId)
      ? undefined
      : VOTE_NOT_ALLOWED_MESSAGE;
  }
}
