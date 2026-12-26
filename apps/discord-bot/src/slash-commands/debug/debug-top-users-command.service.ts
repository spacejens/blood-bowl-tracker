import type { TopUserRow } from '@blood-bowl-tracker/discord-bot-usage';
import { InteractionEventsQueryService } from '@blood-bowl-tracker/discord-bot-usage';
import type { SlashCommandDefinition } from '@blood-bowl-tracker/discord-client';
import type { InteractionKind } from '@blood-bowl-tracker/domain-enums';
import { INTERACTION_KINDS } from '@blood-bowl-tracker/domain-enums';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type {
  ChatInputCommandInteraction,
  InteractionReplyOptions,
} from 'discord.js';
import { ApplicationCommandOptionType, MessageFlags } from 'discord.js';

import { MAX_DESCRIPTION_LENGTH } from '../../description-limits';
import { DEBUG_NO_USAGE_RECORDED_MESSAGE } from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import { SlashCommandRegistryService } from '../slash-command-registry.service';

/**
 * How many users one leaderboard lists. A fixed cap rather than an option,
 * matching `MAX_DEBUG_INTERACTIONS`: twenty short rows stay far inside
 * Discord's 4096-character embed description limit. There is no pagination.
 */
export const MAX_DEBUG_TOP_USERS = 20;

/** The embed's title; the ranked rows themselves are its description. */
const DEBUG_TOP_USERS_TITLE = 'Top bot users';

/**
 * The label Discord shows for each interaction-kind choice. A `Record` over
 * `InteractionKind`, so a kind added to `INTERACTION_KINDS` fails to compile
 * here until it has a label.
 */
const INTERACTION_KIND_LABELS: Record<InteractionKind, string> = {
  command: 'Command',
  button: 'Button click',
  select_menu: 'Select menu',
};

/**
 * The `/debugtopusers` slash command: the Discord users who triggered the
 * most recorded bot interactions, most active first, optionally narrowed to
 * one interaction kind and/or a recent window - so effort spent on the bot's
 * features and reliability can be weighed against real usage, and so the
 * most active users are known when planning changes that might affect them.
 *
 * `debug`-prefixed: the prefix is a visibility convention marking maintainer
 * tooling, independent of access control. Access control is the separate
 * `restrictedRole: 'debug'` setting below, which limits the command to
 * holders of the deployment's configured debug role whenever one is
 * configured.
 *
 * The reply is ephemeral, like its `/debuginteractions` sibling: which
 * specific users are most active is not public-channel content.
 *
 * Global, with no guild-scoping option, for the same reason
 * `/debuginteractions` has none: a maintainer wants overall usage across
 * every guild and DM the bot has handled.
 *
 * The rows are formatted here rather than in a dedicated formatter service:
 * unlike a `/debuginteractions` row there is no parameter resolution and no
 * multi-field layout to justify the separation.
 */
@Injectable()
export class DebugTopUsersCommandService implements OnModuleInit {
  constructor(
    private readonly events: InteractionEventsQueryService,
    private readonly registry: SlashCommandRegistryService,
    private readonly numbers: NumberFormatterService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.buildCommand());
  }

  buildCommand(): SlashCommandDefinition {
    return {
      name: 'debugtopusers',
      description: 'Debug: List the most active bot users',
      restrictedRole: 'debug',
      options: [
        {
          name: 'kind',
          description: 'Only interactions of this kind (optional)',
          type: ApplicationCommandOptionType.String,
          choices: INTERACTION_KINDS.map((kind) => ({
            name: INTERACTION_KIND_LABELS[kind],
            value: kind,
          })),
        },
        {
          name: 'days',
          description:
            'Only interactions from the last this many days (optional)',
          type: ApplicationCommandOptionType.Integer,
          minValue: 1,
        },
      ],
      execute: (interaction) => this.execute(interaction),
    };
  }

  async execute(
    interaction: ChatInputCommandInteraction,
  ): Promise<string | InteractionReplyOptions> {
    const kind = this.kindOption(interaction);
    const days = interaction.options.getInteger('days');
    const rows = await this.events.topUsers({
      ...(kind !== undefined && { kind }),
      ...(days !== null && { sinceDays: days }),
      limit: MAX_DEBUG_TOP_USERS,
    });
    if (rows.length === 0) {
      return {
        content: DEBUG_NO_USAGE_RECORDED_MESSAGE,
        flags: MessageFlags.Ephemeral,
      };
    }
    return {
      embeds: [
        {
          title: DEBUG_TOP_USERS_TITLE,
          description: this.enforceDescriptionLimit(this.describe(rows)),
        },
      ],
      flags: MessageFlags.Ephemeral,
    };
  }

  /** One ranked line per user, in the order the query returned them. */
  private describe(rows: TopUserRow[]): string {
    return rows
      .map(
        (row, index) =>
          `${index + 1}. ${row.username} — ${this.numbers.counted(row.interactionCount, 'interaction')}`,
      )
      .join('\n');
  }

  /**
   * The chosen kind, looked up in `INTERACTION_KINDS` rather than cast, so a
   * value Discord should never send still yields `undefined`, which the
   * query service reads as "every kind".
   */
  private kindOption(
    interaction: ChatInputCommandInteraction,
  ): InteractionKind | undefined {
    const value = interaction.options.getString('kind');
    return INTERACTION_KINDS.find((kind) => kind === value);
  }

  /**
   * Defense in depth for Discord's embed description limit, mirroring
   * `DebugInteractionsCommandService.enforceDescriptionLimit` verbatim in
   * shape. Twenty rows of a Discord username (capped at 32 characters) never
   * come close to the 4096-character limit in practice, unlike that sibling
   * command's unbounded error messages and parameter values - this is a
   * cheap safety net rather than a case expected to trigger.
   */
  private enforceDescriptionLimit(description: string): string {
    if (description.length <= MAX_DESCRIPTION_LENGTH) {
      return description;
    }
    return `${description.slice(0, MAX_DESCRIPTION_LENGTH - 1)}…`;
  }
}
