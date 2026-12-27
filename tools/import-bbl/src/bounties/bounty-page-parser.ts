import { Injectable } from '@nestjs/common';
import type { Cheerio, CheerioAPI } from 'cheerio';

import type { BblPage } from '../source/bbl-page.types';
import { NormalizeExtractedTextService } from '../source/normalize-extracted-text.service';

/** A parsed DOM node, in the type cheerio itself uses. */
type AnyNode = ReturnType<CheerioAPI['root']>[number]['children'][number];

// e.g. `self.location.href='default.asp?p=pl&pid=4482';`
const PLAYER_LINK = /[?&]p=pl&pid=(\d+)/;
// e.g. `default.asp?p=tm&t=dri`. Team codes can contain non-ASCII letters,
// so everything up to the next param, fragment or quote is the code.
const TEAM_LINK = /[?&]p=tm&t=([^&#'"]+)/;
// e.g. `default.asp?p=m&m=1034`
const MATCH_LINK = /[?&]p=m&m=(\d+)/;
// A donation cell's text once its reason is removed: `70000 from Drive-by Kings`.
const DONATION_AMOUNT = /^(\d+) from\b/;
const WRAPPING_QUOTES = /^"(.*)"$/;
const TOTAL_LABEL = 'Bounty:';
const DONATIONS_HEADING = 'Recorded donations:';
const KILLED_MARKER = 'Was killed in the match:';

/** One recorded donation on a bounty card: one bounty. */
export interface BblBountyDonation {
  amount: number;
  teamCode: string;
  /** Absent when the card shows no reason. */
  reason?: string;
}

/** Where a paid card's bounty went. */
export interface BblBountyPaid {
  matchId: string;
  collectingTeamCode: string;
}

/** One player's card on a bounty page. */
export interface BblBountyCard {
  pid: string;
  total: number;
  donations: BblBountyDonation[];
  /** Present only on a paid card. */
  paid?: BblBountyPaid;
}

@Injectable()
export class BountyPageParser {
  constructor(private readonly normalizeText: NormalizeExtractedTextService) {}

  /**
   * Read every card on a bounty page: the active page (`p=bo`) or the paid
   * page (`p=bo&l=p`). A card is an `<a name="<pid>">` anchor followed by
   * its table. Throws when a card does not have the expected shape, so the
   * caller records the whole page as a page-parse error, like the other
   * BBL page parsers.
   */
  parseBountyPage(page: BblPage): BblBountyCard[] {
    const $ = page.load();
    const paidPage = page.params.l === 'p';
    return $('a[name]')
      .toArray()
      .map((anchor) => this.parseCard($, $(anchor).next('table'), paidPage));
  }

  private parseCard(
    $: CheerioAPI,
    card: Cheerio<AnyNode>,
    paidPage: boolean,
  ): BblBountyCard {
    if (card.length === 0) {
      throw new Error('a bounty anchor is not followed by its card table');
    }
    const pid = PLAYER_LINK.exec(
      card.find('td[onclick*="p=pl&pid="]').first().attr('onclick') ?? '',
    )?.[1];
    if (pid === undefined) {
      throw new Error('a bounty card has no player link');
    }

    // The total's cell; on a paid card it also says where it was claimed.
    // The thousands separator is a spacer image, so `<b>` reads as digits.
    const totalCell = card
      .find('td')
      .filter((_index, cell) => this.text($(cell)).startsWith(TOTAL_LABEL))
      .first();
    const total = totalCell.find('b').first().text().replace(/\s/g, '');
    if (!/^\d+$/.test(total)) {
      throw new Error(
        `the bounty card for player ${pid} has no readable total`,
      );
    }

    const donationsTable = card
      .find('div')
      .filter((_index, div) => this.text($(div)) === DONATIONS_HEADING)
      .first()
      .next('table');
    if (donationsTable.length === 0) {
      throw new Error(
        `the bounty card for player ${pid} has no donations table`,
      );
    }
    const donations = donationsTable
      .find('td')
      .toArray()
      .map((cell) => this.parseDonation($(cell), pid));

    const paid = this.parsePaid(totalCell, pid);
    if (paidPage && paid === undefined) {
      throw new Error(
        `the paid bounty card for player ${pid} does not say where it was claimed`,
      );
    }
    return {
      pid,
      total: Number(total),
      donations,
      ...(paid === undefined ? {} : { paid }),
    };
  }

  /**
   * One donation cell: `<amount> from <team link>`, then the reason in a
   * `<div>`, wrapped in double quotes, when the donor gave one.
   */
  private parseDonation(
    cell: Cheerio<AnyNode>,
    pid: string,
  ): BblBountyDonation {
    const withoutReason = cell.clone();
    withoutReason.children('div').remove();
    const amount = DONATION_AMOUNT.exec(this.text(withoutReason))?.[1];
    const teamCode = TEAM_LINK.exec(
      cell.find('a[href*="p=tm&t="]').first().attr('href') ?? '',
    )?.[1];
    if (amount === undefined || teamCode === undefined) {
      throw new Error(
        `a donation row on the bounty card for player ${pid} has no amount or no paying team`,
      );
    }
    const reasonDiv = cell.children('div').first();
    const reason =
      reasonDiv.length === 0
        ? ''
        : this.text(reasonDiv).replace(WRAPPING_QUOTES, '$1').trim();
    return {
      amount: Number(amount),
      teamCode,
      ...(reason === '' ? {} : { reason }),
    };
  }

  /** The claiming match and collecting team, when the card says it was paid. */
  private parsePaid(
    totalCell: Cheerio<AnyNode>,
    pid: string,
  ): BblBountyPaid | undefined {
    if (!this.text(totalCell).includes(KILLED_MARKER)) {
      return undefined;
    }
    const matchId = MATCH_LINK.exec(
      totalCell.find('a[href*="p=m&m="]').first().attr('href') ?? '',
    )?.[1];
    const collectingTeamCode = TEAM_LINK.exec(
      totalCell.find('a[href*="p=tm&t="]').first().attr('href') ?? '',
    )?.[1];
    if (matchId === undefined || collectingTeamCode === undefined) {
      throw new Error(
        `the paid bounty card for player ${pid} names no match or no collecting team`,
      );
    }
    return { matchId, collectingTeamCode };
  }

  private text(node: Cheerio<AnyNode>): string {
    return this.normalizeText.normalize(node.text());
  }
}
