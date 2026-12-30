import type { NominationDetail } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import { userMention } from 'discord.js';

import {
  TP_LINK_SEPARATOR,
  TpLinkLineService,
} from '../tp-links/tp-link-line.service';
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
 * What each link a ballot could have counts for in a page's length, present or
 * not, so that a link coming or going does not move page breaks. Each is
 * somewhat more than its text and URL normally take; the match page's URL
 * contains the tournament's slug. Links that take more, such as those of a
 * team with several rosters, count in full, since the message limit is firm.
 */
const ROSTER_LINK_ALLOWANCE = 120;
const MATCH_LINK_ALLOWANCE = 160;

/** Text with the length it counts for, which its links' allowances add to. */
interface MeasuredText {
  text: string;
  length: number;
}

/**
 * Spreads a ballot's candidates over pages, in the order given. A page breaks
 * only between nominations, and a candidate continuing on the next page is
 * named again there, without the roster link.
 *
 * Pure formatting over the pure `NominationTextService` and
 * `TpLinkLineService`, so specs pass all three real.
 */
@Injectable()
export class NominationBallotLayoutService {
  constructor(
    private readonly text: NominationTextService,
    private readonly tpLinkLine: TpLinkLineService,
  ) {}

  /** No pages for no candidates. */
  pages(candidates: readonly BallotCandidate[]): string[] {
    const pages: string[] = [];
    let page: MeasuredText = { text: '', length: 0 };
    for (const candidate of candidates) {
      const heading = this.heading(candidate);
      for (const [index, nomination] of candidate.nominations.entries()) {
        const entry = this.entry(nomination);
        const block = index === 0 ? this.join(heading, '\n', entry) : entry;
        if (page.text === '') {
          page = block;
          continue;
        }
        const longer = this.join(page, index === 0 ? '\n\n' : '\n', block);
        if (longer.length <= MAX_BALLOT_PAGE_LENGTH) {
          page = longer;
          continue;
        }
        pages.push(page.text);
        page =
          index === 0
            ? block
            : this.join(this.continuedHeading(candidate), '\n', entry);
      }
    }
    return page.text === '' ? pages : [...pages, page.text];
  }

  private heading({
    playerName,
    context,
    rosterUrls,
  }: BallotCandidate): MeasuredText {
    const name = `### ${this.text.literalMarkdown(playerName)}`;
    const link = this.tpLinkLine.rosterInTp(rosterUrls);
    return context === undefined
      ? this.withLink(name, link && `\n${link}`, ROSTER_LINK_ALLOWANCE)
      : this.withLink(
          `${name}\n${this.text.literalMarkdown(context)}`,
          link && `${TP_LINK_SEPARATOR}${link}`,
          ROSTER_LINK_ALLOWANCE,
        );
  }

  private continuedHeading({ playerName }: BallotCandidate): MeasuredText {
    const text = `### ${this.text.literalMarkdown(playerName)} (continued)`;
    return { text, length: text.length };
  }

  private entry(nomination: BallotNomination): MeasuredText {
    const { matchId, matchName, matchPlayedAt, matchUrl } = nomination;
    const match =
      matchName === null || matchPlayedAt === null
        ? ''
        : ` for ${this.text.literalMarkdown(this.text.match(matchName, matchPlayedAt))}`;
    const link = this.tpLinkLine.matchInTp(matchUrl);
    return this.withLink(
      [
        `- ${this.text.markdownReason(nomination.reason)}`,
        `  Nominated by ${userMention(nomination.nominatorDiscordUserId)}${match}`,
      ].join('\n'),
      link && `${TP_LINK_SEPARATOR}${link}`,
      matchId === null ? 0 : MATCH_LINK_ALLOWANCE,
    );
  }

  /** `text` followed by `link`, separator included, if there is one. */
  private withLink(
    text: string,
    link: string | undefined,
    allowance: number,
  ): MeasuredText {
    const suffix = link ?? '';
    return {
      text: `${text}${suffix}`,
      length: text.length + Math.max(allowance, suffix.length),
    };
  }

  private join(
    first: MeasuredText,
    separator: string,
    second: MeasuredText,
  ): MeasuredText {
    return {
      text: `${first.text}${separator}${second.text}`,
      length: first.length + separator.length + second.length,
    };
  }
}
