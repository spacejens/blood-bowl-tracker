import type { TpMatch, TpTeamIds } from '@blood-bowl-tracker/parse-tp';
import { TpIdShapeService } from '@blood-bowl-tracker/parse-tp';
import { Injectable } from '@nestjs/common';

import type { RosterEntry } from '../source/roster-collection.service';

/** Everything that names a team's ids, for {@link TpTeamKeysService}. */
export interface TpTeamKeySources {
  rosters: readonly RosterEntry[];
  matches: Iterable<
    Pick<
      TpMatch,
      | 'homeTeamTpId'
      | 'homeTeamLegacyTpId'
      | 'awayTeamTpId'
      | 'awayTeamLegacyTpId'
    >
  >;
}

/**
 * One team key per team for the whole run. A UUID roster's old numeric id is
 * read from its image file name, and copies of one roster (or the match
 * sides naming it) do not all carry such a name, so each team's key comes
 * from the old ids every roster copy and match side names together, never
 * from one copy alone. Pure, with no I/O.
 */
@Injectable()
export class TpTeamKeysService {
  constructor(private readonly ids: TpIdShapeService) {}

  /** Each UUID's old numeric id (TpIdShapeService's `legacyIdsByUuid`). */
  legacyIdsByUuid({ rosters, matches }: TpTeamKeySources): Map<string, string> {
    const teams: TpTeamIds[] = rosters.map(({ roster }) => roster);
    for (const match of matches) {
      teams.push(
        { id: match.homeTeamTpId, legacyId: match.homeTeamLegacyTpId },
        { id: match.awayTeamTpId, legacyId: match.awayTeamLegacyTpId },
      );
    }
    return this.ids.legacyIdsByUuid(teams);
  }
}
