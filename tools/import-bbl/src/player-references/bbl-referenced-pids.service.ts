import type { ImportError } from '@blood-bowl-tracker/import';
import { Injectable } from '@nestjs/common';

import { BOUNTY_PAGE_TYPE } from '../bounties/bbl-bounties-import.service';
import type { BblBountyCard } from '../bounties/bounty-page-parser';
import { BountyPageParser } from '../bounties/bounty-page-parser';
import { BblMatchEventsReaderService } from '../match-events/bbl-match-events-reader.service';
import { BblCompetitionTrophyReaderService } from '../matches/bbl-competition-trophy-reader.service';
import type { BblPage } from '../source/bbl-page.types';
import { BblSourceReader } from '../source/bbl-source-reader';

/**
 * Every BBL player pid the match-events, bounties and trophy-awards steps
 * will look up, read from the same local source pages those steps read. A
 * bounty's killer is always a match-event participant, so the match events
 * already cover it.
 *
 * The match-events and trophy readers are memoized and record page-parse
 * errors only for their first caller. This step runs first, so those errors
 * land in `errors` here. Bounty pages are not memoized: the bounties step
 * parses them again and reports any that fail, so a failure is skipped
 * silently here to avoid reporting it twice.
 */
@Injectable()
export class BblReferencedPidsService {
  constructor(
    private readonly matchEventsReader: BblMatchEventsReaderService,
    private readonly trophyReader: BblCompetitionTrophyReaderService,
    private readonly sourceReader: BblSourceReader,
    private readonly bountyParser: BountyPageParser,
  ) {}

  async collect(errors: ImportError[]): Promise<Set<string>> {
    const pids = new Set<string>();
    const eventsByBblId =
      await this.matchEventsReader.getMatchEventsByBblId(errors);
    for (const events of eventsByBblId.values()) {
      for (const occurrence of [...events.actions, ...events.consequences]) {
        if (occurrence.pid !== undefined) {
          pids.add(occurrence.pid);
        }
      }
    }
    const rowsByCompetitionId =
      await this.trophyReader.getRowsByCompetitionId(errors);
    for (const rows of rowsByCompetitionId.values()) {
      for (const prize of rows.playerPrizes) {
        pids.add(prize.pid);
      }
    }
    for await (const page of this.sourceReader.pages(BOUNTY_PAGE_TYPE)) {
      for (const card of this.bountyCards(page)) {
        pids.add(card.pid);
      }
    }
    return pids;
  }

  private bountyCards(page: BblPage): BblBountyCard[] {
    try {
      return this.bountyParser.parseBountyPage(page);
    } catch {
      return [];
    }
  }
}
