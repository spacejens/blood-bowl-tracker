import type {
  TpFeedAdvancement,
  TpFeedMessageInput,
} from '@blood-bowl-tracker/parse-tp-feed';
import {
  TpFeedAdvancementParserService,
  TpFeedClassifierService,
  TpFeedParserService,
} from '@blood-bowl-tracker/parse-tp-feed';
import { Injectable } from '@nestjs/common';

import { SnowflakeOrderService } from './snowflake-order.service';
import type { TpFeedMessage } from './tp-feed-message.schema';

/** The bot's processed reaction is ✔️; matched on its base character. */
const PROCESSED_REACTION_PREFIX = '✔';

/** One advancement report in `reports.json`. */
export interface TpFeedHistoryReport {
  readonly messageId: string;
  readonly link: string;
  readonly timestamp: Date;
  readonly teamName: string;
  readonly playerNumber: string;
  readonly playerName: string;
  readonly position: string;
  /**
   * Whether the bot had reacted with its check mark. A hint only: a missing
   * reaction can also mean downtime, a failed import or scraping off.
   */
  readonly botReacted: boolean;
  readonly rosterLink: string;
  readonly selection: TpFeedAdvancement['selection'];
  readonly category: TpFeedAdvancement['category'];
  readonly gain: TpFeedAdvancement['gain'];
  readonly sppCost: TpFeedAdvancement['sppCost'];
  readonly valueText: string;
  readonly rawValue: string;
}

/** Team name → `#number name (position)` → reports, oldest first. */
export type TpFeedHistoryReports = Record<
  string,
  Record<string, TpFeedHistoryReport[]>
>;

/** One "Fired" notification in `reports.json`: a player who left his team for good. */
export interface TpFeedHistoryFiring {
  readonly messageId: string;
  readonly link: string;
  /** When it was posted. */
  readonly timestamp: Date;
  readonly teamName: string;
  readonly playerNumber: string;
  readonly playerName: string;
  readonly position: string;
  readonly rosterLink: string;
}

/** What `reports.json` holds. */
export interface TpFeedHistoryEvidence {
  readonly reports: TpFeedHistoryReports;
  /** Oldest first. */
  readonly fired: TpFeedHistoryFiring[];
}

/** One saved message in `unparsed.json`. */
export interface TpFeedHistoryUnparsed {
  readonly reason: string;
  readonly messageId: string;
  readonly link: string;
}

export interface TpFeedHistoryIndex extends TpFeedHistoryEvidence {
  readonly unparsed: TpFeedHistoryUnparsed[];
}

export interface TpFeedHistoryIndexInput {
  readonly messages: readonly TpFeedMessage[];
  readonly guildId: string;
  readonly channelId: string;
}

/**
 * Re-parses every saved advancement and "Fired" message into the searchable
 * index files. Never trusts the bot's reaction: every message is parsed here,
 * and the reaction is recorded only as a hint.
 */
@Injectable()
export class TpFeedHistoryIndexService {
  constructor(
    private readonly advancementParser: TpFeedAdvancementParserService,
    private readonly feedParser: TpFeedParserService,
    private readonly classifier: TpFeedClassifierService,
    private readonly snowflakes: SnowflakeOrderService,
  ) {}

  /**
   * Whether parse-tp-feed classifies the message as an advancement report or
   * a fired player, the same decision the bot's live feed makes. A
   * temporarily retired player stays on the team, so he is not evidence.
   */
  isEvidence(message: TpFeedMessage): boolean {
    const kind = this.classifier.classify(this.toFeedInput(message));
    return kind === 'new-skill-or-characteristic' || kind === 'fired';
  }

  build(input: TpFeedHistoryIndexInput): TpFeedHistoryIndex {
    // Maps, not object literals, so a team or player named like an
    // Object.prototype key cannot collide with one.
    const teams = new Map<string, Map<string, TpFeedHistoryReport[]>>();
    const unparsed: TpFeedHistoryUnparsed[] = [];
    const fired: TpFeedHistoryFiring[] = [];
    const ordered = [...input.messages].sort((a, b) =>
      this.snowflakes.compare(a.id, b.id),
    );
    for (const message of ordered) {
      const embed = message.embeds.at(0);
      if (embed === undefined) continue;
      const kind = this.classifier.classify(this.toFeedInput(message));
      const link = `https://discord.com/channels/${input.guildId}/${input.channelId}/${message.id}`;
      if (kind === 'fired') {
        const firing = this.toFiring(message, link);
        if (firing === undefined) {
          const reason = 'fired notification did not match the expected shape';
          unparsed.push({ reason, messageId: message.id, link });
        } else {
          fired.push(firing);
        }
        continue;
      }
      if (kind !== 'new-skill-or-characteristic') continue;
      const result = this.advancementParser.parse(embed);
      if (!result.ok) {
        const reason = `${result.failedField} did not match the expected shape`;
        unparsed.push({ reason, messageId: message.id, link });
        continue;
      }
      const found = result.advancement;
      if (found.gain === undefined) {
        const reason = `advancement not understood: ${found.valueText}`;
        unparsed.push({ reason, messageId: message.id, link });
        continue;
      }
      const players =
        teams.get(found.teamName) ?? new Map<string, TpFeedHistoryReport[]>();
      teams.set(found.teamName, players);
      const playerKey = `#${found.playerNumber} ${found.playerName} (${found.position})`;
      const reports = players.get(playerKey) ?? [];
      players.set(playerKey, reports);
      reports.push(this.toReport(message, found, link));
    }
    return {
      reports: Object.fromEntries(
        [...teams].map(([team, players]) => [
          team,
          Object.fromEntries(players),
        ]),
      ),
      fired,
      unparsed,
    };
  }

  /** Undefined when the notification did not parse. */
  private toFiring(
    message: TpFeedMessage,
    link: string,
  ): TpFeedHistoryFiring | undefined {
    const result = this.feedParser.parse(this.toFeedInput(message));
    if (result.status !== 'event' || result.event.kind !== 'fired') {
      return undefined;
    }
    const { teamName, playerNumber, playerName, position } = result.event;
    return {
      messageId: message.id,
      link,
      timestamp: new Date(message.timestamp),
      teamName,
      playerNumber,
      playerName,
      position,
      rosterLink: result.event.link,
    };
  }

  private toReport(
    message: TpFeedMessage,
    found: TpFeedAdvancement,
    link: string,
  ): TpFeedHistoryReport {
    return {
      messageId: message.id,
      link,
      timestamp: new Date(message.timestamp),
      teamName: found.teamName,
      playerNumber: found.playerNumber,
      playerName: found.playerName,
      position: found.position,
      botReacted: this.botReacted(message),
      rosterLink: found.rosterLink,
      selection: found.selection,
      category: found.category,
      gain: found.gain,
      sppCost: found.sppCost,
      valueText: found.valueText,
      rawValue: found.rawValue,
    };
  }

  /** The parts of a raw REST message the TP feed classifier reads. */
  private toFeedInput(message: TpFeedMessage): TpFeedMessageInput {
    return {
      id: message.id,
      fromWebhook: message.webhook_id !== undefined,
      embed: message.embeds.at(0),
    };
  }

  private botReacted(message: TpFeedMessage): boolean {
    return (message.reactions ?? []).some(
      (reaction) =>
        reaction.me &&
        (reaction.emoji.name ?? '').startsWith(PROCESSED_REACTION_PREFIX),
    );
  }
}
