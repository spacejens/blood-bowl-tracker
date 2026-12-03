import { Test } from '@nestjs/testing';
import { load } from 'cheerio';

import { SkillEntryService } from '../shared/skill-entry.service';
import type { BblPage } from '../source/bbl-page.types';
import { NormalizeExtractedTextService } from '../source/normalize-extracted-text.service';
import { PlayerPageParser } from './player-page-parser';
import { SustainedInjuriesParser } from './sustained-injuries.parser';

export function playerPage(html: string, pid = '5'): BblPage {
  return { type: 'pl', params: { pid }, load: () => load(html) };
}

/**
 * A player page's header block, the name under the portrait, with any status
 * icons inside its `<b>`. extractPlayer needs it to read the player's status.
 */
export function playerHeader(icons = '', name = 'Griff Oberwald'): string {
  return `<div style="color:#202020;font-size:11px;padding-bottom:1px"><b>${name}${icons}</b></div>`;
}

/**
 * A freshly compiled PlayerPageParser. NormalizeExtractedTextService is pure
 * and dependency-free, so it is passed real rather than mocked with a copy of
 * its algorithm; so are the pure SustainedInjuriesParser and SkillEntryService
 * the parser hands the cell text to.
 */
export async function makeParser(): Promise<PlayerPageParser> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      PlayerPageParser,
      SustainedInjuriesParser,
      SkillEntryService,
      NormalizeExtractedTextService,
    ],
  }).compile();
  return moduleRef.get(PlayerPageParser);
}
