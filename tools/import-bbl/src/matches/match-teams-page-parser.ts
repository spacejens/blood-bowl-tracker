import { Injectable } from '@nestjs/common';

import type { BblPage } from '../source/bbl-page.types';
import { NormalizeExtractedTextService } from '../source/normalize-extracted-text.service';

// e.g. `default.asp?p=tm&t=vor` off a match page's team link. Team codes can
// contain non-ASCII letters (e.g. "gås", "äng"), so match everything up to the
// next query param or fragment rather than an ASCII-only character class.
const TEAM_LINK = /[&?]p=tm&t=([^&#]+)/v;

/** The teams and display name of a single match, read off its detail page. */
export interface BblMatchDetails {
  bblId: string;
  homeTeamId: string;
  awayTeamId: string;
  name: string;
}

@Injectable()
export class MatchTeamsPageParser {
  constructor(private readonly normalizeText: NormalizeExtractedTextService) {}

  /**
   * Extract the home/away team ids and the display name from a match detail
   * page (`p=m&m=<id>`). `bblId` is the page's own `m` param. The two teams are
   * the `<a href="default.asp?p=tm&t=<id>">` links inside the first two
   * `<td width="180">` cells of `table.tblist`'s first `tr.trborder` row (home
   * first, away second). The name is the text after the comma inside the bold
   * header wrapping the competition link (`<b><a href="...p=ma...">Comp</a>,
   * <name></b>`). Returns undefined when the id is missing, fewer than two team
   * cells are present, either team link's id cannot be extracted, or the name
   * is missing — a defensive skip, not a thrown error.
   */
  extractMatchTeams(page: BblPage): BblMatchDetails | undefined {
    const bblId = page.params.m?.trim();
    if (!bblId) {
      return undefined;
    }
    const $ = page.load();
    const cells = $('table.tblist tr.trborder').first().find('td[width="180"]');
    if (cells.length < 2) {
      return undefined;
    }
    const homeTeamId = TEAM_LINK.exec(
      cells.eq(0).find('a').first().attr('href') ?? '',
    )?.[1];
    const awayTeamId = TEAM_LINK.exec(
      cells.eq(1).find('a').first().attr('href') ?? '',
    )?.[1];
    if (homeTeamId === undefined || awayTeamId === undefined) {
      return undefined;
    }

    // The name lives in the bold header that wraps the competition link:
    // `<b><a href="...p=ma...">Season 4</a>, 11 - 12</b>`. Scope to that bold
    // element so unrelated `p=ma` links elsewhere on the page are ignored, then
    // take the text after the competition link's own text and strip the comma.
    const header = $('b')
      .filter((_, el) => $(el).find('a[href*="p=ma"]').length > 0)
      .first();
    if (header.length === 0) {
      return undefined;
    }
    const compText = header.find('a[href*="p=ma"]').first().text();
    const name = this.normalizeText.normalize(
      header
        .text()
        .slice(compText.length)
        .replace(/^\s*,\s*/v, ''),
    );
    if (name.length === 0) {
      return undefined;
    }

    return { bblId, homeTeamId, awayTeamId, name };
  }
}
