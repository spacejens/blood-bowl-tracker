import type { ImportError } from '@blood-bowl-tracker/import';
import {
  ImportResultService,
  NameExternalIdService,
} from '@blood-bowl-tracker/import';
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
  /** Where an ambiguous alias is reported. */
  errors: ImportError[];
}

/** The team names and coach ids every roster copy of one id shows. */
interface CopyIdentity {
  /** As written, for the message. */
  names: Set<string>;
  /** As team Name ids, for comparing the way teams are matched by name. */
  nameKeys: Set<string>;
  coaches: Set<string>;
}

/**
 * One team key per team for the whole run. A UUID roster's old numeric id is
 * read from its image file name, and copies of one roster (or the match
 * sides naming it) do not all carry such a name, so each team's key comes
 * from the old ids every roster copy and match side names together, never
 * from one copy alone. An alias that may join two different teams is
 * reported, not changed. Pure, with no I/O.
 */
@Injectable()
export class TpTeamKeysService {
  constructor(
    private readonly ids: TpIdShapeService,
    private readonly importResults: ImportResultService,
    private readonly nameExternalId: NameExternalIdService,
  ) {}

  /**
   * Each UUID's old numeric id (TpIdShapeService's `legacyIdsByUuid`). One
   * error is reported per old id that more than one UUID maps to, and per
   * UUID whose old id is also a numeric roster copy in the run sharing
   * neither a team name (ignoring case) nor a coach with the UUID's copies
   * (a team merely renamed, or with a new coach, is the same team). Either
   * way, the teams are still imported as one.
   */
  legacyIdsByUuid({
    rosters,
    matches,
    errors,
  }: TpTeamKeySources): Map<string, string> {
    const teams: TpTeamIds[] = rosters.map(({ roster }) => roster);
    for (const match of matches) {
      teams.push(
        this.teamIds(match.homeTeamTpId, match.homeTeamLegacyTpId),
        this.teamIds(match.awayTeamTpId, match.awayTeamLegacyTpId),
      );
    }
    const byUuid = this.ids.legacyIdsByUuid(teams);
    this.reportSharedOldIds(byUuid, errors);
    this.reportNameClashes({ byUuid, rosters, errors });
    return byUuid;
  }

  private teamIds(id: string, legacyId: string | undefined): TpTeamIds {
    return { id, ...(legacyId !== undefined && { legacyId }) };
  }

  private reportSharedOldIds(
    byUuid: ReadonlyMap<string, string>,
    errors: ImportError[],
  ): void {
    const uuidsByOldId = new Map<string, string[]>();
    for (const [uuid, oldId] of byUuid) {
      uuidsByOldId.set(oldId, [...(uuidsByOldId.get(oldId) ?? []), uuid]);
    }
    for (const [oldId, uuids] of uuidsByOldId) {
      if (uuids.length < 2) {
        continue;
      }
      const tpIds = [...uuids].sort();
      errors.push(
        this.importResults.error({
          item: { legacyTpId: oldId, tpIds },
          message: `TP teams ${tpIds.join(' and ')} both name old TP id ${oldId}, so they are imported as one team`,
        }),
      );
    }
  }

  private reportNameClashes({
    byUuid,
    rosters,
    errors,
  }: {
    byUuid: ReadonlyMap<string, string>;
    rosters: readonly RosterEntry[];
    errors: ImportError[];
  }): void {
    const copiesById = new Map<string, CopyIdentity>();
    for (const { roster } of rosters) {
      const known = copiesById.get(roster.id) ?? {
        names: new Set<string>(),
        nameKeys: new Set<string>(),
        coaches: new Set<string>(),
      };
      known.names.add(roster.teamName);
      known.nameKeys.add(this.nameExternalId.forTeam(roster.teamName));
      known.coaches.add(roster.coachTpId);
      copiesById.set(roster.id, known);
    }
    for (const [uuid, oldId] of byUuid) {
      const uuidCopies = copiesById.get(uuid);
      const oldCopies = copiesById.get(oldId);
      if (uuidCopies === undefined || oldCopies === undefined) {
        continue;
      }
      if (
        !uuidCopies.nameKeys.isDisjointFrom(oldCopies.nameKeys) ||
        !uuidCopies.coaches.isDisjointFrom(oldCopies.coaches)
      ) {
        continue;
      }
      errors.push(
        this.importResults.error({
          item: { tpId: uuid, legacyTpId: oldId },
          message: `TP team ${uuid} names old TP id ${oldId}, but their roster copies share neither a team name nor a coach (${uuid}: ${this.quoted(uuidCopies.names)}; ${oldId}: ${this.quoted(oldCopies.names)}), so they are imported as one team`,
        }),
      );
    }
  }

  private quoted(names: ReadonlySet<string>): string {
    return [...names]
      .sort()
      .map((name) => `"${name}"`)
      .join(', ');
  }
}
