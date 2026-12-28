import type { NominationDetail } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import { userMention } from 'discord.js';

import { MAX_DESCRIPTION_LENGTH } from '../../description-limits';
import { NominationTextService } from '../../nominations/nomination-text.service';

/** A nomination with its player's context, such as ` (Blitzer, Reavers)`. */
export type ListedNomination = NominationDetail & { contextSuffix: string };

const SEPARATOR = '\n\n';

/** At most this many nominations on a page, however short they are. */
const MAX_PER_PAGE = 10;

/**
 * Lays nominations out over pages, in the order given, each page short
 * enough for an embed's description. One nomination is always far shorter
 * than that, since a reason has at most 500 characters and escaping at most
 * doubles them.
 *
 * Pure formatting over the pure `NominationTextService`, so specs pass both
 * real.
 */
@Injectable()
export class NominationListPagesService {
  constructor(private readonly text: NominationTextService) {}

  /** No pages for no nominations. */
  buildPages(nominations: readonly ListedNomination[]): string[] {
    const pages: string[] = [];
    let current: string[] = [];
    let length = 0;
    for (const nomination of nominations) {
      const entry = this.entry(nomination);
      const added = SEPARATOR.length + entry.length;
      if (
        current.length === MAX_PER_PAGE ||
        length + added > MAX_DESCRIPTION_LENGTH
      ) {
        pages.push(current.join(SEPARATOR));
        current = [];
        length = 0;
      }
      current.push(entry);
      length += added;
    }
    if (current.length > 0) {
      pages.push(current.join(SEPARATOR));
    }
    return pages;
  }

  private entry(nomination: ListedNomination): string {
    const { matchName, matchPlayedAt } = nomination;
    return [
      `${nomination.playerName}${nomination.contextSuffix}`,
      `Reason: ${this.text.markdownReason(nomination.reason)}`,
      ...(matchName === null || matchPlayedAt === null
        ? []
        : [`Match: ${this.text.match(matchName, matchPlayedAt)}`]),
      `Nominated by: ${userMention(nomination.nominatorDiscordUserId)}`,
    ].join('\n');
  }
}
