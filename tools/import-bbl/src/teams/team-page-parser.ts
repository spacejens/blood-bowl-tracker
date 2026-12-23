import { Injectable } from '@nestjs/common';

import type { BblPage } from '../source/bbl-page.types';
import { NormalizeExtractedTextService } from '../source/normalize-extracted-text.service';

/**
 * A team extracted from BBL source data. `id` is the team's alphanumeric BBL
 * page id (the `t` param, e.g. `40g` or `äng`); `name` is its display name.
 */
export interface BblTeam {
  id: string;
  name: string;
}

@Injectable()
export class TeamPageParser {
  constructor(private readonly normalizeText: NormalizeExtractedTextService) {}

  /**
   * Extract the team from a team page (`p=tm`). The id is the page's own `t`
   * param; the name is the page's `<h1>` heading text (trimmed). Returns
   * undefined when the id is missing or the heading is absent/empty. (Retired
   * teams show an additional "Retired!" marker on the same page; that is not
   * tracked yet.)
   */
  extractTeam(page: BblPage): BblTeam | undefined {
    const id = page.params.t?.trim();
    if (!id) {
      return undefined;
    }
    const $ = page.load();
    const name = this.normalizeText.normalize($('h1').first().text());
    if (!name) {
      return undefined;
    }
    return { id, name };
  }
}
