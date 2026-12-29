import type { DueNominationAnnouncement } from '@blood-bowl-tracker/game-data';
import { Injectable } from '@nestjs/common';
import type { RESTPostAPIChannelMessageJSONBody } from 'discord.js';
import { escapeMarkdown, time, TimestampStyles } from 'discord.js';

import { NominationTextService } from './nomination-text.service';

const HOW_TO_NOMINATE = 'Nominate a player with `/nominate`.';

/**
 * The nominations-channel messages saying that nominations are open or about
 * to close. Nobody is notified. Deadlines are Discord timestamps, which each
 * reader sees in their own time zone.
 *
 * Pure formatting whose only collaborator is pure too, so specs pass it real.
 */
@Injectable()
export class NominationAnnouncementMessageService {
  constructor(private readonly text: NominationTextService) {}

  /** The title the message has as a post in a forum channel. */
  title({ kind, competitionName }: DueNominationAnnouncement): string {
    return this.text.announcementTitle(
      kind === 'last_call' ? 'Last call' : 'Nominations open',
      competitionName,
    );
  }

  build(
    announcement: DueNominationAnnouncement,
  ): RESTPostAPIChannelMessageJSONBody {
    return {
      content: `${this.news(announcement)} ${HOW_TO_NOMINATE}`,
      allowed_mentions: { parse: [] },
    };
  }

  private news(announcement: DueNominationAnnouncement): string {
    const name = `**${escapeMarkdown(announcement.competitionName)}**`;
    switch (announcement.kind) {
      case 'opening':
        return `Nominations for ${name} are now open.`;
      case 'last_call':
        return `Last call for ${name} nominations: get your final ones in before voting starts ${this.deadline(announcement.graceEndsAt)}.`;
      case 'late_opening':
        return `Nominations for ${name} are now open, but not for long: voting starts ${this.deadline(announcement.graceEndsAt)}.`;
    }
  }

  private deadline(at: Date): string {
    return `${time(at, TimestampStyles.LongDateShortTime)} (${time(at, TimestampStyles.RelativeTime)})`;
  }
}
