import type { NominationDetail } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import { userMention } from 'discord.js';

import { NominationTextService } from './nomination-text.service';

/** A nomination, as the ballot shows it. */
export interface BallotNomination extends NominationDetail {
  /** The match's page in TP; undefined for no link. */
  matchUrl: string | undefined;
}

/** A player to vote for, as the ballot shows them. */
export interface BallotCandidate {
  playerName: string;
  /** Position and team; undefined when unknown. */
  context: string | undefined;
  /** The player's roster pages in TP, in the order to show them. */
  rosterUrls: readonly string[];
  nominations: BallotNomination[];
}

/**
 * How long a page of candidates may be. A message holds 4000 characters of
 * text, and the ballot's heading and ending need the rest. A single block
 * longer than this still gets a page to itself, so it may be exceeded; the
 * message limit holds all the same.
 */
export const MAX_BALLOT_PAGE_LENGTH = 3000;

/**
 * Spreads a ballot's candidates over pages, in the order given. A page breaks
 * only between nominations, and a candidate continuing on the next page is
 * named again there.
 *
 * Pure formatting over the pure `NominationTextService`, so specs pass both
 * real.
 */
@Injectable()
export class NominationBallotLayoutService {
  constructor(private readonly text: NominationTextService) {}

  /** No pages for no candidates. */
  pages(candidates: readonly BallotCandidate[]): string[] {
    const pages: string[] = [];
    let page = '';
    for (const candidate of candidates) {
      const name = this.text.literalMarkdown(candidate.playerName);
      const heading = [
        `### ${name}`,
        ...(candidate.context === undefined
          ? []
          : [this.text.literalMarkdown(candidate.context)]),
      ].join('\n');
      for (const [index, nomination] of candidate.nominations.entries()) {
        const entry = this.entry(nomination);
        const block = index === 0 ? `${heading}\n${entry}` : entry;
        const separator = page === '' ? '' : index === 0 ? '\n\n' : '\n';
        const longer = `${page}${separator}${block}`;
        if (page === '' || longer.length <= MAX_BALLOT_PAGE_LENGTH) {
          page = longer;
          continue;
        }
        pages.push(page);
        page = index === 0 ? block : `### ${name} (continued)\n${entry}`;
      }
    }
    return page === '' ? pages : [...pages, page];
  }

  private entry(nomination: NominationDetail): string {
    const { matchName, matchPlayedAt } = nomination;
    const match =
      matchName === null || matchPlayedAt === null
        ? ''
        : ` for ${this.text.literalMarkdown(this.text.match(matchName, matchPlayedAt))}`;
    return [
      `- ${this.text.markdownReason(nomination.reason)}`,
      `  Nominated by ${userMention(nomination.nominatorDiscordUserId)}${match}`,
    ].join('\n');
  }
}
