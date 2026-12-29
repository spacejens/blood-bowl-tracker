import type { DueNominationAnnouncement } from '@blood-bowl-tracker/game-data';
import { Injectable } from '@nestjs/common';
import type { RESTPostAPIChannelMessageJSONBody } from 'discord.js';
import { ComponentType, MessageFlags } from 'discord.js';

import { NominationTextService } from './nomination-text.service';

type ResultAnnouncement = Extract<
  DueNominationAnnouncement,
  { kind: 'result' }
>;
type NominationNews = Exclude<DueNominationAnnouncement, ResultAnnouncement>;

const HOW_TO_NOMINATE = 'Nominate a player with `/nominate`.';
/** Discord's limit on the text of a Components V2 message. */
const MAX_RESULT_LENGTH = 4000;
/** Room for the line counting the candidates left out. */
const MORE_LINE_LENGTH = 30;
/** Longer lists of winners are given as a number. */
const MAX_WINNERS_LENGTH = 1000;
/** Gold, like the ballot. */
const RESULT_ACCENT_COLOR = 0xf1c40f;

/**
 * The nominations-channel messages saying that nominations are open or about
 * to close, and who won the vote. Nobody is notified. Deadlines are Discord timestamps, which each
 * reader sees in their own time zone.
 *
 * Pure formatting whose only collaborator is pure too, so specs pass it real.
 */
@Injectable()
export class NominationAnnouncementMessageService {
  constructor(private readonly text: NominationTextService) {}

  /** The title the message has as a post in a forum channel. */
  title({ kind, competitionName }: DueNominationAnnouncement): string {
    return this.text.announcementTitle(this.heading(kind), competitionName);
  }

  build(
    announcement: DueNominationAnnouncement,
  ): RESTPostAPIChannelMessageJSONBody {
    if (announcement.kind === 'result') {
      return {
        flags: MessageFlags.IsComponentsV2,
        allowed_mentions: { parse: [] },
        components: [
          {
            type: ComponentType.Container,
            accent_color: RESULT_ACCENT_COLOR,
            components: [
              {
                type: ComponentType.TextDisplay,
                content: this.result(announcement),
              },
            ],
          },
        ],
      };
    }
    return {
      content: `${this.news(announcement)} ${HOW_TO_NOMINATE}`,
      allowed_mentions: { parse: [] },
    };
  }

  private heading(kind: DueNominationAnnouncement['kind']): string {
    switch (kind) {
      case 'last_call':
        return 'Last call';
      case 'result':
        return 'Season MVP';
      case 'opening':
      case 'late_opening':
        return 'Nominations open';
    }
  }

  private news(announcement: NominationNews): string {
    const name = `**${this.text.literalMarkdown(announcement.competitionName)}**`;
    switch (announcement.kind) {
      case 'opening':
        return `Nominations for ${name} are now open.`;
      case 'last_call':
        return `Last call for ${name} nominations: get your final ones in before voting starts ${this.text.deadline(announcement.graceEndsAt)}.`;
      case 'late_opening':
        return `Nominations for ${name} are now open, but not for long: voting starts ${this.text.deadline(announcement.graceEndsAt)}.`;
    }
  }

  /** The winners, then every candidate's votes as far as one message goes. */
  private result({
    competitionName,
    afterRevote,
    winners,
    candidates,
  }: ResultAnnouncement): string {
    const verb = winners.length === 1 ? 'wins the vote' : 'share the award';
    let content = [
      `## 🏆 Season MVP of ${this.text.literalMarkdown(competitionName)}`,
      `${this.winnerNames(winners)} ${verb}${afterRevote ? ' after a re-vote' : ''}!`,
      '',
    ].join('\n');
    // Sorting is stable, so equal counts keep the candidates' order by name.
    const ranked = candidates.toSorted((a, b) => b.votes - a.votes);
    for (const [index, { playerName, votes }] of ranked.entries()) {
      const line = `\n- ${this.text.literalMarkdown(playerName)}: ${votes} ${votes === 1 ? 'vote' : 'votes'}`;
      if (content.length + line.length > MAX_RESULT_LENGTH - MORE_LINE_LENGTH) {
        return `${content}\n- and ${ranked.length - index} more`;
      }
      content += line;
    }
    return content;
  }

  private winnerNames(winners: readonly string[]): string {
    const names = new Intl.ListFormat('en').format(
      winners.map((name) => `**${this.text.literalMarkdown(name)}**`),
    );
    return names.length <= MAX_WINNERS_LENGTH
      ? names
      : `${winners.length} players`;
  }
}
